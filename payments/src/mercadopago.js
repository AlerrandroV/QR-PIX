// Cliente do Mercado Pago (OAuth, pagamento PIX, consulta e assinatura de webhook).
//
// ⚠️ ESCRITO SEM ACESSO À DOCUMENTAÇÃO OFICIAL (o ambiente de desenvolvimento a bloqueia).
// Endpoints, campos e o formato da assinatura abaixo seguem o que se conhece da API e
// DEVEM ser conferidos na documentação e no sandbox antes de produção (docs/PAGAMENTOS.md,
// seção "Checklist de verificação"). O desenho limita o dano de um erro aqui:
//   • o webhook só é aceito com assinatura válida (falha fechada), e
//   • mesmo assim um pedido só vira "pago" depois de reconsultar o pagamento na API,
//     com o token do vendedor, e conferir referência, valor e moeda.
import { hmacVerifyHex } from './crypto.js';
import { HttpError, redact } from './util.js';

export const MP = {
  api: 'https://api.mercadopago.com',
  authorize: 'https://auth.mercadopago.com.br/authorization',
};

export function authorizationUrl({ clientId, redirectUri, state }) {
  const u = new URL(MP.authorize);
  u.search = new URLSearchParams({ client_id: clientId, response_type: 'code', platform_id: 'mp', state, redirect_uri: redirectUri }).toString();
  return u.href;
}

async function call(fetchFn, url, init, label) {
  let res;
  try { res = await fetchFn(url, init); } catch (e) { throw new HttpError(502, 'provider_unreachable', `${label}: sem resposta`); }
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { /* resposta não JSON */ }
  if (!res.ok) {
    console.warn(`[mp] ${label} → HTTP ${res.status}`, redact(text).slice(0, 300));
    throw new HttpError(res.status === 401 || res.status === 403 ? 409 : 502, res.status === 401 || res.status === 403 ? 'provider_unauthorized' : 'provider_error', `${label} falhou`);
  }
  return data;
}

const json = { 'Content-Type': 'application/json', Accept: 'application/json' };
const form = { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' }; // só /oauth/token

export async function exchangeCode({ fetch: f, clientId, clientSecret, code, redirectUri }) {
  const d = await call(f, `${MP.api}/oauth/token`, {
    method: 'POST', headers: form,
    body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, grant_type: 'authorization_code', code, redirect_uri: redirectUri }).toString(),
  }, 'oauth/token');
  return normalizeToken(d);
}

export async function refreshAccessToken({ fetch: f, clientId, clientSecret, refreshToken }) {
  const d = await call(f, `${MP.api}/oauth/token`, {
    method: 'POST', headers: form,
    body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, grant_type: 'refresh_token', refresh_token: refreshToken }).toString(),
  }, 'oauth/refresh');
  return normalizeToken(d);
}

// Nome e e-mail (mascarado) da conta, para o vendedor conferir QUAL conta foi ligada.
// É só informativo e a rota não está na documentação de OAuth: se falhar ou demorar, devolve null.
export async function getAccountLabel({ fetch: f, accessToken }) {
  try {
    const res = await f(`${MP.api}/users/me`, { headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' }, signal: AbortSignal.timeout(4000) });
    if (!res.ok) return null;
    const d = await res.json();
    const text = (v) => (typeof v === 'string' ? v.trim().slice(0, 80) : '');
    return { name: text(d.nickname) || text(d.first_name) || null, email: maskEmail(text(d.email)) };
  } catch { return null; }
}

export function maskEmail(email) {
  const m = /^([^\s@]+)@([^\s@]+)$/.exec(email || '');
  return m ? `${m[1].slice(0, m[1].length > 4 ? 3 : 1)}***@${m[2]}` : null;
}

function normalizeToken(d) {
  if (!d || !d.access_token) throw new HttpError(502, 'provider_error', 'token ausente');
  return {
    accessToken: d.access_token,
    refreshToken: d.refresh_token || null,
    userId: String(d.user_id ?? ''),
    expiresInSec: Number(d.expires_in) || 0,
  };
}

// date_of_expiration no fuso de Brasília (UTC-3, sem horário de verão desde 2019)
export function brtIso(ms) {
  const d = new Date(ms - 3 * 3_600_000);
  return d.toISOString().replace('Z', '').replace(/\.\d+$/, '.000') + '-03:00';
}

export const centsToAmount = (cents) => Number((cents / 100).toFixed(2));
export const amountToCents = (amount) => Math.round(Number(amount) * 100);

export async function createPixPayment({ fetch: f, accessToken, idempotencyKey, amountCents, description, payerEmail, externalReference, notificationUrl, expiresAtMs }) {
  const d = await call(f, `${MP.api}/v1/payments`, {
    method: 'POST',
    headers: { ...json, Authorization: `Bearer ${accessToken}`, 'X-Idempotency-Key': idempotencyKey },
    body: JSON.stringify({
      transaction_amount: centsToAmount(amountCents),
      description: String(description).slice(0, 200),
      payment_method_id: 'pix',
      payer: { email: payerEmail },
      external_reference: externalReference,
      notification_url: notificationUrl,
      date_of_expiration: brtIso(expiresAtMs),
    }),
  }, 'payments/create');
  const qr = d?.point_of_interaction?.transaction_data?.qr_code;
  if (!d?.id || !qr) throw new HttpError(502, 'provider_error', 'resposta sem QR PIX');
  return { id: String(d.id), status: d.status, qrCode: qr };
}

export async function getPayment({ fetch: f, accessToken, id }) {
  if (!/^\d{3,20}$/.test(String(id))) throw new HttpError(400, 'invalid_payment_id');
  return call(f, `${MP.api}/v1/payments/${id}`, { headers: { ...json, Authorization: `Bearer ${accessToken}` } }, 'payments/get');
}

// Status do Mercado Pago → status do pedido (null = não muda)
export function mapStatus(mpStatus) {
  switch (mpStatus) {
    case 'approved': return 'paid';
    case 'cancelled': case 'rejected': return 'cancelled';
    case 'expired': return 'expired';
    case 'refunded': case 'charged_back': return 'refunded';
    default: return null; // pending, in_process, authorized…
  }
}

/**
 * Valida o cabeçalho x-signature ("ts=…,v1=…") do webhook.
 * Manifesto: `id:<data.id>;request-id:<x-request-id>;ts:<ts>;` (partes ausentes são omitidas;
 * data.id em minúsculas se alfanumérico). HMAC-SHA256 com a chave secreta do webhook.
 */
export async function verifyWebhookSignature({ secret, url, headers, now = Date.now(), toleranceMs = 15 * 60_000 }) {
  const sig = headers.get('x-signature');
  if (!secret || !sig) return false;
  const parts = Object.fromEntries(sig.split(',').map((p) => p.trim().split('=').map((x) => x.trim())).filter((p) => p.length === 2));
  if (!parts.ts || !parts.v1) return false;

  // ts pode vir em segundos ou milissegundos
  const tsNum = Number(parts.ts);
  if (!Number.isFinite(tsNum)) return false;
  const tsMs = tsNum > 1e12 ? tsNum : tsNum * 1000;
  if (Math.abs(now - tsMs) > toleranceMs) return false;

  let dataId = new URL(url).searchParams.get('data.id');
  if (dataId && /^[A-Za-z0-9]+$/.test(dataId)) dataId = dataId.toLowerCase();
  const requestId = headers.get('x-request-id');
  let manifest = '';
  if (dataId) manifest += `id:${dataId};`;
  if (requestId) manifest += `request-id:${requestId};`;
  manifest += `ts:${parts.ts};`;
  return hmacVerifyHex(secret, manifest, parts.v1);
}
