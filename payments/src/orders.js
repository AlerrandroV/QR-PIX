// Regras de negócio: checkout, pedidos e confirmação de pagamento.
import { first, all, run } from './db.js';
import { getStoreDoc, getProductDoc } from './catalog.js';
import { getAccessToken } from './connections.js';
import { createPixPayment, getPayment, mapStatus, amountToCents, verifyWebhookSignature } from './mercadopago.js';
import { enforceLimit } from './ratelimit.js';
import { HttpError, randomId, workerOrigin } from './util.js';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const DAY = 86_400_000;
const num = (v, d) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : d);

export function publicOrder(o) {
  return {
    id: o.id, status: o.status, amountCents: o.amount_cents, currency: o.currency,
    productName: o.product_name, productId: o.product_id, store: o.store, expiresAt: o.expires_at, paidAt: o.paid_at || null,
    qrCode: o.status === 'pending' ? o.qr_code : null,
  };
}

// ---------- Checkout (cliente, sem login) ----------
export async function createCheckout(ctx, input, ipKeyStr) {
  const { env, now, fetch } = ctx;
  const store = String(input?.store || '').toLowerCase();
  const productId = String(input?.productId || '');
  const email = String(input?.email || '').trim().toLowerCase();
  if (!/^[a-z0-9_.]{3,20}$/.test(store)) throw new HttpError(400, 'invalid_store');
  if (!/^[A-Za-z0-9]{1,40}$/.test(productId)) throw new HttpError(400, 'invalid_product');
  if (!EMAIL_RE.test(email) || email.length > 120) throw new HttpError(400, 'invalid_email');

  await enforceLimit(ctx, ipKeyStr, 8, 10 * 60_000);          // por IP: 8 a cada 10 min
  await enforceLimit(ctx, `store:${store}`, 60, 3_600_000);   // por loja: 60 por hora

  // Tudo que define o valor vem do servidor (Firestore), nunca do cliente.
  const storeDoc = await getStoreDoc(ctx, store);
  if (!storeDoc) throw new HttpError(404, 'store_not_found');
  if (storeDoc.acceptsOnline !== true) throw new HttpError(409, 'payments_disabled');
  const sellerUid = storeDoc.ownerUid;
  if (typeof sellerUid !== 'string' || !sellerUid) throw new HttpError(409, 'payments_disabled');

  const product = await getProductDoc(ctx, store, productId);
  if (!product || product.ownerUid !== sellerUid || product.available === false || !product.name) throw new HttpError(404, 'product_unavailable');
  const cents = product.priceCents;
  const min = num(env.MIN_AMOUNT_CENTS, 100);
  if (!Number.isInteger(cents) || cents < min || cents > 100_000_000) throw new HttpError(409, 'invalid_price');

  const accessToken = await getAccessToken(ctx, sellerUid);

  const t = now();
  const orderId = randomId(16);
  const expiresAt = t + num(env.ORDER_TTL_MINUTES, 30) * 60_000;
  const name = String(product.name).slice(0, 60);
  // O pedido nasce ANTES da cobrança: se algo falhar, não sobra pagamento sem pedido.
  await run(ctx.env.DB,
    `INSERT INTO orders (id, seller_uid, store, product_id, product_name, amount_cents, currency, provider, status, payer_email, created_at, expires_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, 'BRL', 'mercadopago', 'pending', ?, ?, ?, ?)`,
    orderId, sellerUid, store, productId, name, cents, email, t, expiresAt, t);

  let payment;
  try {
    payment = await createPixPayment({
      fetch, accessToken, idempotencyKey: orderId, amountCents: cents,
      description: `${name} — ${store}`, payerEmail: email, externalReference: orderId,
      notificationUrl: `${workerOrigin(env)}/v1/webhooks/mercadopago`, expiresAtMs: expiresAt + 2 * 60_000,
    });
  } catch (e) {
    await run(ctx.env.DB, "UPDATE orders SET status = 'cancelled', updated_at = ? WHERE id = ?", now(), orderId);
    throw e;
  }
  await run(ctx.env.DB, 'UPDATE orders SET provider_payment_id = ?, qr_code = ?, updated_at = ? WHERE id = ?', payment.id, payment.qrCode, now(), orderId);

  return publicOrder({ id: orderId, status: 'pending', amount_cents: cents, currency: 'BRL', product_name: name, product_id: productId, store, expires_at: expiresAt, paid_at: null, qr_code: payment.qrCode });
}

// ---------- Consulta do cliente (o id é o segredo) ----------
export async function getOrderPublic(ctx, id) {
  if (!/^[0-9a-f]{32}$/.test(String(id))) throw new HttpError(404, 'order_not_found');
  let o = await first(ctx.env.DB, 'SELECT * FROM orders WHERE id = ?', id);
  if (!o) throw new HttpError(404, 'order_not_found');
  if (o.status === 'pending' && o.expires_at < ctx.now()) {
    await run(ctx.env.DB, "UPDATE orders SET status = 'expired', updated_at = ? WHERE id = ? AND status = 'pending'", ctx.now(), id);
    o = await first(ctx.env.DB, 'SELECT * FROM orders WHERE id = ?', id);
  }
  return publicOrder(o);
}

// ---------- Pedidos do vendedor (com login; só os dele) ----------
export async function listOrders(ctx, uid) {
  const rows = await all(ctx.env.DB, 'SELECT * FROM orders WHERE seller_uid = ? ORDER BY created_at DESC LIMIT 100', uid);
  return rows.map((o) => ({
    id: o.id, status: o.status, store: o.store, productId: o.product_id, productName: o.product_name,
    amountCents: o.amount_cents, payerEmail: o.payer_email || null, createdAt: o.created_at, paidAt: o.paid_at || null,
  }));
}

// ---------- Webhook do Mercado Pago ----------
// Regra de ouro: o corpo do webhook NÃO é confiável. Ele só diz "olhe o pagamento X".
// A verdade vem de uma consulta à API do Mercado Pago com o token do vendedor.
export async function handleMercadoPagoWebhook(ctx, request, rawBody) {
  const { env, now, fetch } = ctx;
  const ok = await verifyWebhookSignature({ secret: env.MP_WEBHOOK_SECRET, url: request.url, headers: request.headers, now: now() });
  if (!ok) throw new HttpError(401, 'invalid_signature');

  let body = {};
  try { body = rawBody ? JSON.parse(rawBody) : {}; } catch { /* corpo vazio/inesperado */ }
  const url = new URL(request.url);
  const type = body.type || url.searchParams.get('type') || url.searchParams.get('topic');
  // Só o id da URL entra na assinatura; o do corpo não é assinado e precisa ser igual
  const paymentId = url.searchParams.get('data.id') || '';
  if (body?.data?.id != null && String(body.data.id) !== paymentId) throw new HttpError(400, 'id_mismatch');
  if (type !== 'payment' || !paymentId) return { handled: false, reason: 'ignored' };

  const order = await first(env.DB, "SELECT * FROM orders WHERE provider = 'mercadopago' AND provider_payment_id = ?", paymentId);
  // 404 faz o Mercado Pago tentar de novo (o webhook pode chegar antes de gravarmos o id do pagamento)
  if (!order) throw new HttpError(404, 'unknown_payment');

  const accessToken = await getAccessToken(ctx, order.seller_uid);
  const payment = await getPayment({ fetch, accessToken, id: paymentId });

  // Conferências: se algo não bate, NÃO marca como pago.
  if (payment.external_reference !== order.id || amountToCents(payment.transaction_amount) !== order.amount_cents || payment.currency_id !== 'BRL') {
    console.warn('[security] pagamento não confere com o pedido', order.id);
    return { handled: false, reason: 'mismatch' };
  }

  const next = mapStatus(payment.status);
  const t = now();
  let changed = 0;
  if (next === 'paid') {
    changed = await run(env.DB, "UPDATE orders SET status = 'paid', paid_at = ?, updated_at = ? WHERE id = ? AND status IN ('pending','expired')", t, t, order.id);
  } else if (next === 'refunded') {
    changed = await run(env.DB, "UPDATE orders SET status = 'refunded', updated_at = ? WHERE id = ? AND status = 'paid'", t, order.id);
  } else if (next === 'cancelled' || next === 'expired') {
    changed = await run(env.DB, `UPDATE orders SET status = ?, updated_at = ? WHERE id = ? AND status = 'pending'`, next, t, order.id);
  }
  await run(env.DB, 'INSERT OR IGNORE INTO webhook_events (provider, event_id, received_at) VALUES (?, ?, ?)',
    'mercadopago', `${paymentId}:${request.headers.get('x-request-id') || t}`, t);
  return { handled: true, status: next, changed: changed > 0 };
}

// ---------- Exclusão de conta (LGPD, art. 18, VI) ----------
// Apaga TUDO do vendedor neste servidor: autorização do Mercado Pago, pedidos (com e-mails de clientes) e estados.
export async function deleteSellerData(ctx, uid) {
  const db = ctx.env.DB;
  return {
    connections: await run(db, 'DELETE FROM seller_connections WHERE uid = ?', uid),
    orders: await run(db, 'DELETE FROM orders WHERE seller_uid = ?', uid),
    states: await run(db, 'DELETE FROM oauth_states WHERE uid = ?', uid),
  };
}

// ---------- Rotina diária ----------
export async function housekeeping(ctx) {
  const t = ctx.now();
  const db = ctx.env.DB;
  return {
    expired: await run(db, "UPDATE orders SET status = 'expired', updated_at = ? WHERE status = 'pending' AND expires_at < ?", t, t),
    // minimização: e-mail do pagador e código PIX somem após 180 dias
    pii: await run(db, 'UPDATE orders SET payer_email = NULL, qr_code = NULL WHERE created_at < ? AND (payer_email IS NOT NULL OR qr_code IS NOT NULL)', t - 180 * DAY),
    states: await run(db, 'DELETE FROM oauth_states WHERE expires_at < ?', t - DAY),
    events: await run(db, 'DELETE FROM webhook_events WHERE received_at < ?', t - 90 * DAY),
    limits: await run(db, 'DELETE FROM rate_limits WHERE window_start < ?', t - DAY),
  };
}
