import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handle } from '../src/index.js';
import { housekeeping } from '../src/orders.js';
import { signState } from '../src/crypto.js';
import { ipv6Prefix } from '../src/ratelimit.js';
import { makeWorld, req, idToken, webhookRequest, T0 } from './helpers.js';

const call = (w, r) => handle(r, w.ctx);
const body = async (res) => res.json();
const auth = async (w, uid) => ({ Authorization: `Bearer ${await idToken(w.keys, uid, w.t)}` });

// Conecta a vendedora pelo fluxo OAuth completo
async function connect(w, uid = 'vend1') {
  const start = await call(w, req('/v1/connections/mercadopago/start', { method: 'POST', headers: await auth(w, uid) }));
  assert.equal(start.status, 200);
  const state = new URL((await body(start)).url).searchParams.get('state');
  const cb = await call(w, req(`/v1/connections/mercadopago/callback?code=AUTHCODE&state=${encodeURIComponent(state)}`));
  assert.equal(cb.status, 302);
  const location = cb.headers.get('Location');
  return { state, location, done: await finish(w, uid, { code: 'AUTHCODE', state }) };
}
async function finish(w, uid, payload) {
  return call(w, req('/v1/connections/mercadopago/finish', { method: 'POST', body: payload, headers: uid ? await auth(w, uid) : {} }));
}
const checkout = (w, payload = {}, ip) => call(w, req('/v1/checkout', { method: 'POST', body: { store: 'doces.maria', productId: 'p1', email: 'cliente@exemplo.com', ...payload }, ip }));
const pay = (w, id, status = 'approved', over = {}) => { Object.assign(w.mp.payments.get(String(id)), { status }, over); return call(w, webhookRequest(w, id)); };

test('OAuth: conecta, guarda os tokens CRIPTOGRAFADOS e redireciona de volta ao app', async () => {
  const w = await makeWorld();
  const { location, done, state } = await connect(w);
  const back = new URL(location);
  assert.equal(back.origin + back.pathname + back.search, 'https://qrpix.site/profile.html?payments=confirm');
  assert.deepEqual(Object.fromEntries(new URLSearchParams(back.hash.slice(1))), { code: 'AUTHCODE', state });   // no #: não vai a servidores
  assert.equal(done.status, 200);
  const row = w.db.raw.prepare('SELECT * FROM seller_connections').get();
  assert.equal(row.uid, 'vend1');
  assert.match(row.access_token_enc, /^v1\./);
  assert.ok(!row.access_token_enc.includes('APP_USR') && !String(row.refresh_token_enc).includes('TG-'));
  const status = await body(await call(w, req('/v1/connections', { headers: await auth(w, 'vend1') })));
  assert.deepEqual(status.mercadopago.connected, true);
  assert.ok(!JSON.stringify(status).includes('access'), 'a API nunca devolve tokens');
});

test('OAuth: sem login não inicia; state repetido, adulterado, de outro segredo ou sem code falham', async () => {
  const w = await makeWorld();
  assert.equal((await call(w, req('/v1/connections/mercadopago/start', { method: 'POST' }))).status, 401);
  const { state } = await connect(w);
  // repetição do mesmo retorno (replay)
  assert.equal((await finish(w, 'vend1', { code: 'X', state })).status, 400);
  // estado forjado com o uid de outra pessoa
  const forged = await signState('segredo-errado', { uid: 'vitima', nonce: 'n', exp: w.t + 60_000 });
  assert.equal((await finish(w, 'vitima', { code: 'X', state: forged })).status, 400);
  for (const q of [`code=X&state=${encodeURIComponent(forged)}`, `state=${encodeURIComponent(state)}`, 'code=X', '']) {
    const res = await call(w, req('/v1/connections/mercadopago/callback?' + q));
    assert.equal(res.headers.get('Location'), 'https://qrpix.site/profile.html?payments=error');
  }
  for (const code of [undefined, null, '', { a: 1 }]) assert.equal((await finish(w, 'vend1', { code, state })).status, 400);
  assert.equal(w.db.raw.prepare("SELECT COUNT(*) c FROM seller_connections WHERE uid = 'vitima'").get().c, 0);
});

test('OAuth: se o Mercado Pago recusa o código, nada é guardado', async () => {
  const w = await makeWorld(); w.mp.oauthFail = true;
  assert.equal((await connect(w)).done.status, 502);
  assert.equal(w.db.raw.prepare('SELECT COUNT(*) c FROM seller_connections').get().c, 0);
});

test('checkout: cria o pedido e o PIX com o preço do SERVIDOR e a referência do pedido', async () => {
  const w = await makeWorld(); await connect(w);
  const res = await checkout(w, { amountCents: 1, price: 0.01, amount: 1 });       // o cliente tenta mandar preço
  assert.equal(res.status, 201);
  const o = await body(res);
  assert.equal(o.amountCents, 4500);
  assert.equal(o.status, 'pending');
  assert.match(o.qrCode, /^00020126/);
  assert.match(o.id, /^[0-9a-f]{32}$/);
  assert.equal(o.productId, 'p1');
  const mpCall = w.mp.calls.find((c) => c.path === '/v1/payments');
  assert.equal(mpCall.body.transaction_amount, 45);
  assert.equal(mpCall.body.external_reference, o.id);
  assert.equal(mpCall.body.payment_method_id, 'pix');
  assert.equal(mpCall.body.notification_url, 'https://pay.test/v1/webhooks/mercadopago');
  assert.equal(mpCall.headers['X-Idempotency-Key'], o.id);
  assert.match(mpCall.headers.Authorization, /^Bearer APP_USR-access-1/);   // usa o token DA VENDEDORA
  assert.match(mpCall.body.date_of_expiration, /-03:00$/);
  // O Mercado Pago recusa validade menor que 30 minutos: precisa de folga sobre o prazo do pedido.
  assert.ok(Date.parse(mpCall.body.date_of_expiration) - o.expiresAt >= 60_000);
  const row = w.db.raw.prepare('SELECT * FROM orders WHERE id = ?').get(o.id);
  assert.equal(row.seller_uid, 'vend1'); assert.equal(row.amount_cents, 4500); assert.equal(row.payer_email, 'cliente@exemplo.com');
});

test('checkout: recusa entradas inválidas e situações sem condição de cobrar', async () => {
  const w = await makeWorld(); await connect(w);
  const code = async (p, ip) => { const r = await checkout(w, p, ip); return [r.status, (await body(r)).error]; };
  assert.deepEqual(await code({ email: 'nao-e-email' }), [400, 'invalid_email']);
  assert.deepEqual(await code({ email: 'a'.repeat(130) + '@x.com' }), [400, 'invalid_email']);
  assert.deepEqual(await code({ store: 'A/B' }), [400, 'invalid_store']);
  assert.deepEqual(await code({ productId: '../x' }), [400, 'invalid_product']);
  assert.deepEqual(await code({ store: 'naoexiste' }), [404, 'store_not_found']);
  assert.deepEqual(await code({ productId: 'zzz' }), [404, 'product_unavailable']);
  assert.deepEqual(await code({ productId: 'p2' }), [404, 'product_unavailable']);            // esgotado
  w.docs.get('stores/doces.maria').acceptsOnline = false;
  assert.deepEqual(await code({}), [409, 'payments_disabled']);
  w.docs.get('stores/doces.maria').acceptsOnline = true;
  w.docs.get('stores/doces.maria/products/p1').priceCents = 50;                                  // abaixo do mínimo
  assert.deepEqual(await code({}), [409, 'invalid_price']);
  w.docs.get('stores/doces.maria/products/p1').priceCents = 45.5;
  assert.deepEqual(await code({}), [409, 'invalid_price']);
  assert.equal(w.mp.calls.filter((c) => c.path === '/v1/payments').length, 0, 'nenhuma cobrança foi criada');
  assert.equal(w.db.raw.prepare('SELECT COUNT(*) c FROM orders').get().c, 0, 'nenhum pedido foi criado');
});

test('checkout: vendedora sem conta conectada (ou desconectada) devolve 409', async () => {
  const w = await makeWorld();
  assert.equal((await body(await checkout(w))).error, 'seller_not_connected');
  await connect(w);
  assert.equal((await checkout(w)).status, 201);
  await call(w, req('/v1/connections/mercadopago', { method: 'DELETE', headers: await auth(w, 'vend1') }));
  assert.equal(w.db.raw.prepare('SELECT COUNT(*) c FROM seller_connections').get().c, 0, 'tokens apagados');
  assert.equal((await body(await checkout(w, {}, '198.51.100.9'))).error, 'seller_not_connected');
});

test('checkout: se o Mercado Pago falha, o pedido é cancelado e o erro não vaza detalhes', async () => {
  const w = await makeWorld(); await connect(w);
  const orig = w.mp.handle;
  w.mp.handle = async (u, i) => (new URL(u).pathname === '/v1/payments' ? new Response('{"message":"APP_USR-vazamento-12345678 falhou"}', { status: 500 }) : orig(u, i));
  const res = await checkout(w);
  const data = await body(res);
  assert.equal(res.status, 502);
  assert.deepEqual(Object.keys(data), ['error']);
  assert.ok(!JSON.stringify(data).includes('vazamento'));
  assert.equal(w.db.raw.prepare('SELECT status FROM orders').get().status, 'cancelled');
});

test('checkout: limite por IP (9º pedido em 10 minutos → 429), outro IP segue livre', async () => {
  const w = await makeWorld(); await connect(w);
  for (let i = 0; i < 8; i++) assert.equal((await checkout(w, {}, '203.0.113.50')).status, 201, 'pedido ' + (i + 1));
  assert.equal((await checkout(w, {}, '203.0.113.50')).status, 429);
  assert.equal((await checkout(w, {}, '203.0.113.51')).status, 201);
  const keys = w.db.raw.prepare('SELECT k FROM rate_limits').all().map((r) => r.k).join(' ');
  assert.ok(!keys.includes('203.0.113'), 'o IP não é guardado em claro');
});

test('webhook: pagamento aprovado e conferido marca o pedido como pago; repetir não duplica', async () => {
  const w = await makeWorld(); await connect(w);
  const o = await body(await checkout(w));
  const pid = w.db.raw.prepare('SELECT provider_payment_id p FROM orders').get().p;
  assert.equal((await body(await call(w, req(`/v1/orders/${o.id}`)))).status, 'pending');

  w.t += 60_000;
  const r1 = await body(await pay(w, pid));
  assert.deepEqual([r1.handled, r1.status, r1.changed], [true, 'paid', true]);
  const paidAt = w.db.raw.prepare('SELECT paid_at FROM orders').get().paid_at;
  assert.equal(paidAt, w.t);

  w.t += 30_000;
  const r2 = await body(await call(w, webhookRequest(w, pid)));
  assert.equal(r2.changed, false, 'segunda entrega não muda nada');
  assert.equal(w.db.raw.prepare('SELECT paid_at FROM orders').get().paid_at, paidAt);

  const pub = await body(await call(w, req(`/v1/orders/${o.id}`)));
  assert.equal(pub.status, 'paid'); assert.equal(pub.qrCode, null, 'QR some depois de pago');
  assert.ok(!('payerEmail' in pub) && !JSON.stringify(pub).includes('cliente@'), 'a consulta pública não expõe e-mail');
  assert.ok(w.mp.calls.some((c) => c.method === 'GET' && c.path === `/v1/payments/${pid}`), 'o servidor reconsultou o pagamento');
});

test('webhook: assinatura inválida, corpo adulterado ou chave errada → 401 e o pedido NÃO é pago', async () => {
  const w = await makeWorld(); await connect(w);
  await checkout(w);
  const pid = w.db.raw.prepare('SELECT provider_payment_id p FROM orders').get().p;
  w.mp.payments.get(pid).status = 'approved';
  for (const r of [webhookRequest(w, pid, { secret: 'chave-do-atacante' }), webhookRequest(w, pid, { tamper: true }), webhookRequest(w, pid, { ts: w.t - 3_600_000 }),
    new Request('https://pay.test/v1/webhooks/mercadopago?data.id=' + pid + '&type=payment', { method: 'POST', body: '{}' })]) {
    assert.equal((await call(w, r)).status, 401);
  }
  assert.equal(w.db.raw.prepare('SELECT status FROM orders').get().status, 'pending');
  assert.equal(w.mp.calls.filter((c) => c.path.startsWith('/v1/payments/')).length, 0, 'sem assinatura válida nem consulta o provedor');
});

test('webhook: valor ou referência diferentes do pedido NÃO viram pagamento', async () => {
  const w = await makeWorld(); await connect(w);
  await checkout(w);
  const pid = w.db.raw.prepare('SELECT provider_payment_id p FROM orders').get().p;
  assert.equal((await body(await pay(w, pid, 'approved', { transaction_amount: 1 }))).reason, 'mismatch');
  assert.equal((await body(await pay(w, pid, 'approved', { transaction_amount: 45, external_reference: 'outro-pedido' }))).reason, 'mismatch');
  assert.equal((await body(await pay(w, pid, 'approved', { external_reference: w.db.raw.prepare('SELECT id FROM orders').get().id, currency_id: 'USD' }))).reason, 'mismatch');
  assert.equal(w.db.raw.prepare('SELECT status FROM orders').get().status, 'pending');
});

test('webhook: pagamento desconhecido → 404 (o provedor tenta de novo); tipos ignorados → 200', async () => {
  const w = await makeWorld(); await connect(w);
  assert.equal((await call(w, webhookRequest(w, '555555555'))).status, 404);
  const other = await body(await call(w, webhookRequest(w, '123', { type: 'merchant_order' })));
  assert.equal(other.handled, false);
});

test('webhook: pendente não muda; cancelado cancela; reembolso depois de pago vira "refunded"', async () => {
  const w = await makeWorld(); await connect(w);
  await checkout(w); await checkout(w, {}, '203.0.113.99');
  const [a, b] = w.db.raw.prepare('SELECT provider_payment_id p FROM orders ORDER BY created_at, rowid').all().map((r) => r.p);
  assert.equal((await body(await pay(w, a, 'in_process'))).status, null);
  assert.equal(w.db.raw.prepare('SELECT status FROM orders WHERE provider_payment_id = ?').get(a).status, 'pending');
  await pay(w, a, 'approved');
  await pay(w, a, 'refunded');
  assert.equal(w.db.raw.prepare('SELECT status FROM orders WHERE provider_payment_id = ?').get(a).status, 'refunded');
  await pay(w, b, 'cancelled');
  assert.equal(w.db.raw.prepare('SELECT status FROM orders WHERE provider_payment_id = ?').get(b).status, 'cancelled');
  // reembolso não "volta" um pedido que nunca foi pago
  await checkout(w, {}, '203.0.113.98');
  const c = w.db.raw.prepare('SELECT provider_payment_id p FROM orders ORDER BY created_at DESC, rowid DESC').get().p;
  await pay(w, c, 'refunded');
  assert.equal(w.db.raw.prepare('SELECT status FROM orders WHERE provider_payment_id = ?').get(c).status, 'pending');
});

test('expiração: pedido vencido aparece como expirado, mas um pagamento aprovado tardio ainda conta', async () => {
  const w = await makeWorld(); await connect(w);
  const o = await body(await checkout(w));
  const pid = w.db.raw.prepare('SELECT provider_payment_id p FROM orders').get().p;
  w.t += 31 * 60_000;
  assert.equal((await body(await call(w, req(`/v1/orders/${o.id}`)))).status, 'expired');
  assert.equal((await body(await pay(w, pid))).status, 'paid');
  assert.equal((await body(await call(w, req(`/v1/orders/${o.id}`)))).status, 'paid');
});

test('isolamento: cada vendedor vê só os próprios pedidos; sem login não vê nada', async () => {
  const w = await makeWorld(); await connect(w, 'vend1');
  w.docs.set('stores/bolos.joao', { name: 'Bolos', username: 'bolos.joao', ownerUid: 'vend2', acceptsOnline: true });
  w.docs.set('stores/bolos.joao/products/b1', { id: 'b1', ownerUid: 'vend2', name: 'Bolo', priceCents: 2000, available: true });
  await connect(w, 'vend2');
  await checkout(w);
  await checkout(w, { store: 'bolos.joao', productId: 'b1' }, '203.0.113.77');
  const list = async (uid) => (await body(await call(w, req('/v1/orders', { headers: await auth(w, uid) })))).orders;
  const a = await list('vend1'); const b = await list('vend2');
  assert.deepEqual([a.length, a[0].store, b.length, b[0].store], [1, 'doces.maria', 1, 'bolos.joao']);
  assert.equal(a[0].payerEmail, 'cliente@exemplo.com');
  assert.equal((await call(w, req('/v1/orders'))).status, 401);
  assert.equal((await call(w, req('/v1/orders', { headers: { Authorization: 'Bearer lixo' } }))).status, 401);
  // o pedido de uma loja é cobrado com o token DA SUA vendedora
  const mpTokens = w.mp.calls.filter((c) => c.path === '/v1/payments').map((c) => c.headers.Authorization);
  assert.notEqual(mpTokens[0], mpTokens[1]);
});

test('token do Mercado Pago perto de vencer é renovado; renovação que falha pede reconexão', async () => {
  const w = await makeWorld(); await connect(w);
  w.t += 179 * 86_400_000 + 23 * 3_600_000;           // falta 1h para vencer → ainda válido, não renova
  assert.equal((await checkout(w, {}, '10.0.0.1')).status, 201);
  assert.equal(w.mp.calls.filter((c) => c.body?.grant_type === 'refresh_token').length, 0);
  w.t += 56 * 60_000;                                 // agora faltam 4 min (< 5) → renova
  assert.equal((await checkout(w, {}, '10.0.0.2')).status, 201);
  assert.equal(w.mp.calls.filter((c) => c.body?.grant_type === 'refresh_token').length, 1, 'renovou uma vez');
  assert.match(w.mp.calls.filter((c) => c.path === '/v1/payments').at(-1).headers.Authorization, /access-2/);
  w.t += 181 * 86_400_000; w.mp.refreshFail = true;
  const res = await checkout(w, {}, '10.0.0.3');
  assert.deepEqual([res.status, (await body(res)).error], [409, 'seller_reconnect_required']);
});

test('rotina diária: expira pendentes, apaga e-mail/PIX com 180+ dias e limpa estados antigos', async () => {
  const w = await makeWorld(); await connect(w);
  const o = await body(await checkout(w));
  w.t += 31 * 60_000;
  let r = await housekeeping(w.ctx);
  assert.equal(r.expired, 1);
  assert.equal(w.db.raw.prepare('SELECT status FROM orders').get().status, 'expired');
  assert.ok(w.db.raw.prepare('SELECT payer_email FROM orders').get().payer_email, 'ainda guarda antes de 180 dias');
  w.t += 181 * 86_400_000;
  r = await housekeeping(w.ctx);
  const row = w.db.raw.prepare('SELECT payer_email, qr_code, amount_cents FROM orders WHERE id = ?').get(o.id);
  assert.deepEqual([row.payer_email, row.qr_code, row.amount_cents], [null, null, 4500]);
  assert.equal(w.db.raw.prepare('SELECT COUNT(*) c FROM oauth_states').get().c, 0);
  assert.equal(w.db.raw.prepare('SELECT COUNT(*) c FROM rate_limits').get().c, 0);
});

test('excluir conta: apaga conexão, pedidos e e-mails do vendedor, sem tocar nos de outro', async () => {
  const w = await makeWorld(); await connect(w, 'vend1');
  w.docs.set('stores/bolos.joao', { name: 'Bolos', username: 'bolos.joao', ownerUid: 'vend2', acceptsOnline: true });
  w.docs.set('stores/bolos.joao/products/b1', { id: 'b1', ownerUid: 'vend2', name: 'Bolo', priceCents: 2000, available: true });
  await connect(w, 'vend2');
  await checkout(w); await checkout(w, { store: 'bolos.joao', productId: 'b1' }, '203.0.113.77');
  assert.equal((await call(w, req('/v1/account', { method: 'DELETE' }))).status, 401);
  const res = await call(w, req('/v1/account', { method: 'DELETE', headers: await auth(w, 'vend1') }));
  assert.deepEqual((await body(res)).deleted, { connections: 1, orders: 1, states: 1 });
  const left = (t, c) => w.db.raw.prepare(`SELECT COUNT(*) n FROM ${t} WHERE ${c} = 'vend1'`).get().n;
  assert.deepEqual([left('seller_connections', 'uid'), left('orders', 'seller_uid'), left('oauth_states', 'uid')], [0, 0, 0]);
  assert.equal(w.db.raw.prepare("SELECT COUNT(*) n FROM orders WHERE seller_uid = 'vend2'").get().n, 1);
  assert.equal(w.db.raw.prepare("SELECT COUNT(*) n FROM seller_connections WHERE uid = 'vend2'").get().n, 1);
});

test('WORKER_ORIGIN sem "https://" ou com barra final é corrigido nas URLs enviadas ao Mercado Pago', async () => {
  for (const origin of ['pay.test', 'https://pay.test/', '  https://pay.test//  ']) {
    const w = await makeWorld({ env: { WORKER_ORIGIN: origin } });
    const start = await call(w, req('/v1/connections/mercadopago/start', { method: 'POST', headers: await auth(w, 'vend1') }));
    assert.equal(new URL((await body(start)).url).searchParams.get('redirect_uri'), 'https://pay.test/v1/connections/mercadopago/callback');
    await connect(w);
    await checkout(w);
    assert.equal(w.mp.calls.find((c) => c.path === '/v1/payments').body.notification_url, 'https://pay.test/v1/webhooks/mercadopago');
  }
});

test('configuração faltando: /health lista os nomes (sem valores) e as rotas respondem 503 claro', async () => {
  const w = await makeWorld({ env: { STATE_SECRET: undefined, MP_WEBHOOK_SECRET: '', ENCRYPTION_KEY: 'curta' } });
  const h = await body(await call(w, req('/health')));
  assert.deepEqual(h, { ok: false, missing: ['STATE_SECRET', 'ENCRYPTION_KEY', 'MP_WEBHOOK_SECRET'] });
  assert.ok(!JSON.stringify(h).includes('client-secret'), 'nunca mostra valores');
  const orig = console.error; console.error = () => {};
  const r = await call(w, req('/v1/checkout', { method: 'POST', body: {} }));
  const r2 = await call(w, webhookRequest(w, '123'));
  console.error = orig;
  assert.deepEqual([r.status, (await body(r)).error], [503, 'server_not_configured']);
  assert.equal(r2.status, 503);
  const ok = await makeWorld();
  assert.deepEqual(await body(await call(ok, req('/health'))), { ok: true, missing: [] });
});

test('CORS: só o site do app pode chamar pelo navegador; preflight responde 204', async () => {
  const w = await makeWorld();
  const ok = await call(w, req('/health', { headers: { Origin: 'https://qrpix.site' } }));
  assert.equal(ok.headers.get('Access-Control-Allow-Origin'), 'https://qrpix.site');
  const evil = await call(w, req('/health', { headers: { Origin: 'https://evil.example' } }));
  assert.equal(evil.headers.get('Access-Control-Allow-Origin'), null);
  const pre = await call(w, req('/v1/checkout', { method: 'OPTIONS', headers: { Origin: 'https://qrpix.site' } }));
  assert.equal(pre.status, 204);
  const local = await call(w, req('/health', { headers: { Origin: 'http://localhost:8080' } }));
  assert.equal(local.headers.get('Access-Control-Allow-Origin'), null, 'localhost só com ALLOW_LOCALHOST=1');
  const w2 = await makeWorld({ env: { ALLOW_LOCALHOST: '1' } });
  assert.equal((await call(w2, req('/health', { headers: { Origin: 'http://localhost:8080' } }))).headers.get('Access-Control-Allow-Origin'), 'http://localhost:8080');
});

test('rotas: desconhecida 404, corpo grande 413, JSON inválido 400, id de pedido fora do formato 404; respostas sem cache', async () => {
  const w = await makeWorld();
  assert.equal((await call(w, req('/nada'))).status, 404);
  assert.equal((await call(w, new Request('https://pay.test/v1/checkout', { method: 'POST', body: 'x'.repeat(5000) }))).status, 413);
  assert.equal((await call(w, new Request('https://pay.test/v1/checkout', { method: 'POST', body: '{nao-json' }))).status, 400);
  for (const id of ['abc', '../../etc', 'G'.repeat(32), '0'.repeat(31)]) assert.equal((await call(w, req('/v1/orders/' + encodeURIComponent(id)))).status, 404);
  assert.equal((await call(w, req('/v1/orders/' + '0'.repeat(32)))).status, 404);
  const h = await call(w, req('/health'));
  assert.equal(h.headers.get('Cache-Control'), 'no-store');
});

test('ataque: link de autorização enviado a outra pessoa não liga a conta dela à loja do atacante', async () => {
  const w = await makeWorld();
  const start = await call(w, req('/v1/connections/mercadopago/start', { method: 'POST', headers: await auth(w, 'atacante') }));
  const state = new URL((await body(start)).url).searchParams.get('state');
  // a vítima autoriza no Mercado Pago: o retorno sozinho não grava nada
  await call(w, req(`/v1/connections/mercadopago/callback?code=DA_VITIMA&state=${encodeURIComponent(state)}`));
  const count = () => w.db.raw.prepare('SELECT COUNT(*) c FROM seller_connections').get().c;
  assert.equal(count(), 0);
  assert.equal((await finish(w, 'vitima', { code: 'DA_VITIMA', state })).status, 403);
  assert.equal((await finish(w, null, { code: 'DA_VITIMA', state })).status, 401);
  assert.equal(count(), 0);
  assert.equal(w.mp.calls.length, 0, 'o código da vítima nem chega a ser trocado');
});

test('ataque: produto deixado por outro dono no mesmo @ não pode ser vendido', async () => {
  const w = await makeWorld(); await connect(w);
  w.docs.set('stores/doces.maria/products/golpe', { id: 'golpe', ownerUid: 'antigo', name: 'Golpe', priceCents: 9900, available: true });
  assert.equal((await checkout(w, { productId: 'golpe' })).status, 404);
});

test('ataque: assinatura válida de um pagamento não serve para outro id no corpo', async () => {
  const w = await makeWorld(); await connect(w);
  await checkout(w);
  const r = webhookRequest(w, '555');
  const pid = [...w.mp.payments.keys()][0];
  w.mp.payments.get(pid).status = 'approved';
  const res = await call(w, new Request(r.url, { method: 'POST', headers: r.headers, body: JSON.stringify({ type: 'payment', data: { id: pid } }) }));
  assert.equal(res.status, 400);
  assert.equal(w.db.raw.prepare('SELECT status FROM orders').get().status, 'pending');
});

test('ataque: encher o banco com contas grátis esbarra no limite por IP, e trocar de IPv6 no mesmo bloco não ajuda', async () => {
  const w = await makeWorld();
  const start = async (i) => (await call(w, req('/v1/connections/mercadopago/start', { method: 'POST', headers: await auth(w, 'anon' + i), ip: `2001:db8:1:2::${i.toString(16)}` }))).status;
  for (let i = 1; i <= 20; i++) assert.equal(await start(i), 200);
  assert.equal(await start(21), 429);
  assert.equal((await call(w, req('/v1/connections/mercadopago/start', { method: 'POST', headers: await auth(w, 'outro'), ip: '2001:db8:1:3::1' }))).status, 200);
  assert.equal(ipv6Prefix('2001:db8:1:2::1'), ipv6Prefix('2001:0DB8:0001:0002:aaaa:bbbb:cccc:dddd'));
  assert.equal(ipv6Prefix('::1'), '0:0:0:0');
});

test('conta ligada: o vendedor vê qual é (e-mail mascarado, sem documento); se a consulta falhar, fica o número', async () => {
  const w = await makeWorld();
  const conta = { id: '777', name: 'DOCESDAMARIA', email: 'mar***@exemplo.com' };
  assert.deepEqual(await body((await connect(w)).done), { ok: true, account: conta });
  const status = async (uid) => (await body(await call(w, req('/v1/connections', { headers: await auth(w, uid) })))).mercadopago;
  assert.deepEqual((await status('vend1')).account, conta);
  assert.deepEqual(await status('outro'), { connected: false });
  w.mp.meFail = true;
  const s = await status('vend1');
  assert.equal(s.connected, true);
  assert.deepEqual(s.account, { id: '777', name: null, email: null });
  assert.equal((await connect(w)).done.status, 200, 'a conexão não depende dessa consulta');
});
