// QR PIX Pagamentos — Cloudflare Worker.
// Rotas e proteção. A lógica fica em connections.js e orders.js.
import { verifyFirebaseIdToken } from './firebase-auth.js';
import { startConnection, completeConnection, returnToApp, getConnectionStatus, disconnect } from './connections.js';
import { createCheckout, getOrderPublic, listOrders, handleMercadoPagoWebhook, housekeeping, deleteSellerData } from './orders.js';
import { enforceLimit, ipKey } from './ratelimit.js';
import { HttpError, json, redact, unb64 } from './util.js';

// Configuração obrigatória. Só os NOMES aparecem em /health (eles já são públicos no código).
const BASE_CONFIG = ['STATE_SECRET', 'ENCRYPTION_KEY', 'FIREBASE_PROJECT_ID', 'APP_ORIGIN', 'WORKER_ORIGIN'];
const MP_CONFIG = ['MP_CLIENT_ID', 'MP_CLIENT_SECRET', 'MP_WEBHOOK_SECRET'];

export function missingConfig(env, names) {
  return names.filter((n) => {
    const v = env[n];
    if (typeof v !== 'string' || !v.trim()) return true;
    if (n === 'ENCRYPTION_KEY') { try { return unb64(v.trim()).length !== 32; } catch { return true; } }
    return false;
  });
}

function requireConfig(env, names) {
  const missing = missingConfig(env, names);
  if (missing.length) {
    console.error('[config] faltando ou inválido:', missing.join(', '));
    throw new HttpError(503, 'server_not_configured');
  }
}

function cors(env, request) {
  const origin = request.headers.get('Origin') || '';
  const allowed = origin === env.APP_ORIGIN || (env.ALLOW_LOCALHOST === '1' && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin));
  return allowed
    ? { 'Access-Control-Allow-Origin': origin, Vary: 'Origin', 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS', 'Access-Control-Max-Age': '600' }
    : { Vary: 'Origin' };
}

async function requireSeller(ctx, request) {
  const m = /^Bearer (.+)$/.exec(request.headers.get('Authorization') || '');
  if (!m) throw new HttpError(401, 'unauthorized');
  try {
    return (await verifyFirebaseIdToken(m[1], { projectId: ctx.env.FIREBASE_PROJECT_ID, fetch: ctx.fetch, now: ctx.now() })).uid;
  } catch { throw new HttpError(401, 'unauthorized'); }
}

async function readText(request, max = 4096) {
  const text = await request.text();
  if (text.length > max) throw new HttpError(413, 'body_too_large');
  return text;
}
async function readJson(request) {
  try { return JSON.parse((await readText(request)) || '{}'); } catch (e) { if (e instanceof HttpError) throw e; throw new HttpError(400, 'invalid_json'); }
}

export async function route(request, ctx) {
  const url = new URL(request.url);
  const { pathname } = url;
  const m = request.method;
  const { env } = ctx;

  if (m === 'GET' && pathname === '/health') {
    const missing = missingConfig(env, [...BASE_CONFIG, ...MP_CONFIG]);
    return json({ ok: missing.length === 0, missing });
  }
  // Rotas do Mercado Pago precisam também das credenciais dele; as demais, só da base.
  const needsMp = pathname.startsWith('/v1/connections/mercadopago') || pathname === '/v1/checkout' || pathname.startsWith('/v1/webhooks/');
  requireConfig(env, needsMp ? [...BASE_CONFIG, ...MP_CONFIG] : BASE_CONFIG);

  // --- vendedor (login Firebase) ---
  if (m === 'POST' && (pathname === '/v1/connections/mercadopago/start' || pathname === '/v1/connections/mercadopago/finish')) {
    const uid = await requireSeller(ctx, request);
    // Contas anônimas são grátis: o limite é por IP, para ninguém encher o banco
    await enforceLimit(ctx, `oauth:${await ipKey(ctx, request)}`, 20, 10 * 60_000);
    return json(pathname.endsWith('/start') ? await startConnection(ctx, uid) : await completeConnection(ctx, uid, await readJson(request)).then(() => ({ ok: true })));
  }
  if (m === 'GET' && pathname === '/v1/connections') return json(await getConnectionStatus(ctx, await requireSeller(ctx, request)));
  if (m === 'DELETE' && pathname === '/v1/connections/mercadopago') { await disconnect(ctx, await requireSeller(ctx, request)); return json({ ok: true }); }
  if (m === 'GET' && pathname === '/v1/orders') return json({ orders: await listOrders(ctx, await requireSeller(ctx, request)) });
  if (m === 'DELETE' && pathname === '/v1/account') return json({ ok: true, deleted: await deleteSellerData(ctx, await requireSeller(ctx, request)) });

  // --- retorno do OAuth: só repassa ao app, que conclui com login em /finish ---
  if (m === 'GET' && pathname === '/v1/connections/mercadopago/callback') {
    const location = await returnToApp(ctx, { code: url.searchParams.get('code'), state: url.searchParams.get('state') });
    return new Response(null, { status: 302, headers: { Location: location, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' } });
  }

  // --- cliente (sem login) ---
  if (m === 'POST' && pathname === '/v1/checkout') return json(await createCheckout(ctx, await readJson(request), await ipKey(ctx, request)), 201);
  const order = /^\/v1\/orders\/([^/]+)$/.exec(pathname);
  if (m === 'GET' && order) return json(await getOrderPublic(ctx, order[1]));

  // --- webhook (assinatura) ---
  if (m === 'POST' && pathname === '/v1/webhooks/mercadopago') return json(await handleMercadoPagoWebhook(ctx, request, await readText(request, 16_384)));

  throw new HttpError(404, 'not_found');
}

export async function handle(request, ctx) {
  const headers = cors(ctx.env, request);
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  try {
    const res = await route(request, ctx);
    for (const [k, v] of Object.entries(headers)) res.headers.set(k, v);
    return res;
  } catch (e) {
    if (e instanceof HttpError) return json({ error: e.code }, e.status, headers);
    console.error('[erro]', redact(e && e.stack || e));
    return json({ error: 'internal' }, 500, headers);
  }
}

export default {
  fetch: (request, env) => handle(request, { env, fetch: (...a) => fetch(...a), now: () => Date.now() }),
  scheduled: (event, env, execCtx) => execCtx.waitUntil(housekeeping({ env, fetch, now: () => Date.now() })),
};
