import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { verifyWebhookSignature, brtIso, centsToAmount, amountToCents, mapStatus, authorizationUrl } from '../src/mercadopago.js';
import { T0 } from './helpers.js';

const SECRET = 'segredo-do-webhook';
function signed({ id = '123456', requestId = 'abc-1', ts = T0, secret = SECRET, omitRequestId = false } = {}) {
  const manifest = `id:${String(id).toLowerCase()};${omitRequestId ? '' : `request-id:${requestId};`}ts:${ts};`;
  const v1 = createHmac('sha256', secret).update(manifest).digest('hex');
  const headers = new Headers({ 'x-signature': `ts=${ts},v1=${v1}` });
  if (!omitRequestId) headers.set('x-request-id', requestId);
  return { url: `https://pay.test/v1/webhooks/mercadopago?data.id=${id}&type=payment`, headers };
}
const check = (r, extra = {}) => verifyWebhookSignature({ secret: SECRET, now: T0, ...r, ...extra });

test('webhook: assinatura correta é aceita (ts em ms e em segundos)', async () => {
  assert.equal(await check(signed()), true);
  assert.equal(await check(signed({ ts: Math.floor(T0 / 1000) })), true);
});

test('webhook: chave errada, id adulterado, v1 adulterado e cabeçalhos ausentes são recusados', async () => {
  assert.equal(await check(signed({ secret: 'outro' })), false);
  const s = signed();
  assert.equal(await check({ ...s, url: s.url.replace('123456', '999999') }), false);
  const h = new Headers(s.headers); h.set('x-signature', h.get('x-signature').replace(/v1=./, 'v1=0'));
  assert.equal(await check({ ...s, headers: h }), false);
  assert.equal(await check({ url: s.url, headers: new Headers() }), false);
  assert.equal(await check({ ...s, headers: new Headers({ 'x-signature': 'sem-formato' }) }), false);
  assert.equal(await verifyWebhookSignature({ secret: '', now: T0, ...s }), false);
});

test('webhook: assinatura antiga demais (replay) é recusada', async () => {
  assert.equal(await check(signed({ ts: T0 - 20 * 60_000 })), false);
  assert.equal(await check(signed({ ts: T0 + 20 * 60_000 })), false);
});

test('webhook: partes ausentes saem do manifesto; data.id alfanumérico vai em minúsculas', async () => {
  assert.equal(await check(signed({ omitRequestId: true })), true);
  assert.equal(await check(signed({ id: 'ABC123' })), true);
});

test('conversões: centavos ↔ reais sem erro de ponto flutuante', () => {
  assert.equal(centsToAmount(4500), 45);
  assert.equal(centsToAmount(1999), 19.99);
  assert.equal(centsToAmount(1), 0.01);
  for (const c of [1, 99, 100, 1999, 4500, 12345, 999999]) assert.equal(amountToCents(centsToAmount(c)), c);
  assert.equal(amountToCents('45.00'), 4500);
});

test('data de expiração no fuso de Brasília', () => {
  assert.equal(brtIso(Date.UTC(2026, 0, 1, 15, 0, 0)), '2026-01-01T12:00:00.000-03:00');
});

test('status do Mercado Pago → pedido', () => {
  assert.equal(mapStatus('approved'), 'paid');
  assert.equal(mapStatus('pending'), null);
  assert.equal(mapStatus('in_process'), null);
  assert.equal(mapStatus('rejected'), 'cancelled');
  assert.equal(mapStatus('refunded'), 'refunded');
  assert.equal(mapStatus('charged_back'), 'refunded');
  assert.equal(mapStatus('qualquer-coisa'), null);
});

test('URL de autorização carrega client_id, redirect e state', () => {
  const u = new URL(authorizationUrl({ clientId: '111', redirectUri: 'https://pay.test/cb', state: 'st' }));
  assert.equal(u.origin + u.pathname, 'https://auth.mercadopago.com.br/authorization');
  assert.equal(u.searchParams.get('client_id'), '111');
  assert.equal(u.searchParams.get('redirect_uri'), 'https://pay.test/cb');
  assert.equal(u.searchParams.get('state'), 'st');
});
