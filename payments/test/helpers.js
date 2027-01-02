// Ambiente de teste: D1 (SQLite real), Firestore, Mercado Pago e chaves do Firebase simulados.
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { createHmac, randomBytes } from 'node:crypto';
import { b64, b64url, enc } from '../src/util.js';
import { FIREBASE_JWKS_URL, _resetJwksCache } from '../src/firebase-auth.js';

export const PROJECT = 'test-proj';
export const T0 = 1_760_000_000_000;

export function makeDb() {
  const d = new DatabaseSync(':memory:');
  d.exec(readFileSync(new URL('../migrations/0001_init.sql', import.meta.url), 'utf8'));
  return {
    raw: d,
    prepare(sql) {
      const st = d.prepare(sql);
      let args = [];
      const o = {
        bind(...a) { args = a; return o; },
        async first() { return st.get(...args) ?? null; },
        async all() { return { results: st.all(...args) }; },
        async run() { const r = st.run(...args); return { success: true, meta: { changes: Number(r.changes) } }; },
      };
      return o;
    },
  };
}

export async function makeKeys(kid = 'k1') {
  const pair = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
  const jwk = { ...(await crypto.subtle.exportKey('jwk', pair.publicKey)), kid, alg: 'RS256', use: 'sig' };
  return { pair, jwk, kid };
}

export async function signJwt(keys, payload, header = {}) {
  const h = b64url(enc.encode(JSON.stringify({ alg: 'RS256', kid: keys.kid, typ: 'JWT', ...header })));
  const p = b64url(enc.encode(JSON.stringify(payload)));
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', keys.pair.privateKey, enc.encode(`${h}.${p}`));
  return `${h}.${p}.${b64url(sig)}`;
}

export const idToken = (keys, uid, now, over = {}) => signJwt(keys, {
  aud: PROJECT, iss: `https://securetoken.google.com/${PROJECT}`, sub: uid,
  iat: Math.floor(now / 1000) - 10, exp: Math.floor(now / 1000) + 3600, ...over,
});

// ---- Firestore (REST) ----
const fsVal = (v) => (typeof v === 'string' ? { stringValue: v } : typeof v === 'boolean' ? { booleanValue: v } : Number.isInteger(v) ? { integerValue: String(v) } : v === null ? { nullValue: null } : { doubleValue: v });
const fsDoc = (o) => ({ fields: Object.fromEntries(Object.entries(o).map(([k, v]) => [k, fsVal(v)])) });

// ---- Mercado Pago simulado ----
export function makeMp() {
  const mp = { payments: new Map(), seq: 0, calls: [], oauthFail: false, refreshFail: false, tokenCounter: 0 };
  mp.handle = async (url, init = {}) => {
    const u = new URL(url);
    const method = init.method || 'GET';
    // O /oauth/token do Mercado Pago recebe formulário; o resto da API recebe JSON.
    const isForm = new Headers(init.headers).get('content-type') === 'application/x-www-form-urlencoded';
    if (method === 'POST' && isForm !== (u.pathname === '/oauth/token')) return new Response('{"message":"unsupported content type"}', { status: 415 });
    const body = !init.body ? null : isForm ? Object.fromEntries(new URLSearchParams(init.body)) : JSON.parse(init.body);
    mp.calls.push({ method, path: u.pathname, headers: init.headers || {}, body });
    const reply = (data, status = 200) => new Response(JSON.stringify(data), { status });
    if (u.pathname === '/oauth/token' && method === 'POST') {
      if (body.grant_type === 'refresh_token' && mp.refreshFail) return reply({ message: 'invalid' }, 400);
      if (body.grant_type === 'authorization_code' && mp.oauthFail) return reply({ message: 'invalid' }, 400);
      mp.tokenCounter += 1;
      return reply({ access_token: `APP_USR-access-${mp.tokenCounter}-xxxxxxxx`, refresh_token: `TG-refresh-${mp.tokenCounter}-xxxxxxxx`, user_id: 777, expires_in: 15552000 });
    }
    if (u.pathname === '/users/me') return mp.meFail ? reply({ message: 'x' }, 403) : reply({ id: 777, nickname: 'DOCESDAMARIA', email: 'maria.doces@exemplo.com', identification: { number: '123' } });
    if (u.pathname === '/v1/payments' && method === 'POST') {
      const id = String(1_000_000_000 + ++mp.seq);
      const p = { id: Number(id), status: 'pending', transaction_amount: body.transaction_amount, currency_id: 'BRL', external_reference: body.external_reference, auth: init.headers.Authorization };
      mp.payments.set(id, p);
      return reply({ ...p, point_of_interaction: { transaction_data: { qr_code: `00020126...PIX-${id}` } } }, 201);
    }
    const g = /^\/v1\/payments\/(\d+)$/.exec(u.pathname);
    if (g && method === 'GET') { const p = mp.payments.get(g[1]); return p ? reply(p) : reply({ message: 'not found' }, 404); }
    return reply({ message: 'rota desconhecida no simulador' }, 404);
  };
  return mp;
}

export async function makeWorld(opts = {}) {
  _resetJwksCache();
  const keys = await makeKeys();
  const db = makeDb();
  const mp = makeMp();
  const docs = new Map();
  const world = { t: T0, keys, db, mp, docs, calls: { firestore: 0 }, jwksFetches: 0 };
  const env = {
    DB: db, FIREBASE_PROJECT_ID: PROJECT, APP_ORIGIN: 'https://qrpix.site', WORKER_ORIGIN: 'https://pay.test',
    MP_CLIENT_ID: '111', MP_CLIENT_SECRET: 'client-secret-xyz', MP_WEBHOOK_SECRET: 'webhook-secret-abc',
    ENCRYPTION_KEY: b64(randomBytes(32)), STATE_SECRET: 'state-secret-123', ORDER_TTL_MINUTES: '30', MIN_AMOUNT_CENTS: '100',
    ...opts.env,
  };
  const fetchFn = async (url, init) => {
    const s = String(url);
    if (s === FIREBASE_JWKS_URL) { world.jwksFetches += 1; return new Response(JSON.stringify({ keys: [keys.jwk] })); }
    if (s.startsWith('https://api.mercadopago.com')) return mp.handle(s, init);
    const fs = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents/`;
    if (s.startsWith(fs)) {
      world.calls.firestore += 1;
      const d = docs.get(decodeURIComponent(s.slice(fs.length)));
      return d ? new Response(JSON.stringify(fsDoc(d))) : new Response('{}', { status: 404 });
    }
    return new Response('rota inesperada: ' + s, { status: 500 });
  };
  world.ctx = { env, fetch: fetchFn, now: () => world.t };
  world.env = env;
  // dados: loja da vendedora "vend1" com 2 produtos
  docs.set('stores/doces.maria', { name: 'Doces da Maria', username: 'doces.maria', ownerUid: 'vend1', acceptsOnline: true });
  docs.set('stores/doces.maria/products/p1', { id: 'p1', ownerUid: 'vend1', name: 'Bolo de cenoura', priceCents: 4500, available: true });
  docs.set('stores/doces.maria/products/p2', { id: 'p2', ownerUid: 'vend1', name: 'Torta esgotada', priceCents: 3800, available: false });
  return world;
}

export const req = (path, { method = 'GET', body, headers = {}, ip = '203.0.113.7' } = {}) =>
  new Request('https://pay.test' + path, { method, headers: { 'CF-Connecting-IP': ip, ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });

// Assinatura do webhook calculada com node:crypto (independente do WebCrypto do código)
export function webhookRequest(world, paymentId, { secret = world.env.MP_WEBHOOK_SECRET, ts = world.t, requestId = 'req-' + paymentId, tamper = false, type = 'payment' } = {}) {
  const manifest = `id:${paymentId};request-id:${requestId};ts:${ts};`;
  const v1 = createHmac('sha256', secret).update(manifest).digest('hex');
  const dataId = tamper ? '999' : paymentId;
  return new Request(`https://pay.test/v1/webhooks/mercadopago?data.id=${dataId}&type=${type}`, {
    method: 'POST', headers: { 'x-signature': `ts=${ts},v1=${v1}`, 'x-request-id': requestId, 'Content-Type': 'application/json' },
    body: JSON.stringify({ type, data: { id: String(paymentId) } }),
  });
}
