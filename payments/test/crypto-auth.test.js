import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { b64, b64url, enc } from '../src/util.js';
import { encryptSecret, decryptSecret, signState, verifyState, hmacVerifyHex, hmacSha256Hex } from '../src/crypto.js';
import { verifyFirebaseIdToken, _resetJwksCache } from '../src/firebase-auth.js';
import { makeKeys, signJwt, idToken, PROJECT, T0 } from './helpers.js';

const KEY = b64(randomBytes(32));

test('criptografia: ida e volta, e o texto cifrado não revela o segredo', async () => {
  const ct = await encryptSecret(KEY, 'APP_USR-segredo', 'uid1:mercadopago');
  assert.ok(!ct.includes('APP_USR'));
  assert.equal(await decryptSecret(KEY, ct, 'uid1:mercadopago'), 'APP_USR-segredo');
});

test('criptografia: AAD errado (linha trocada no banco), chave errada e adulteração falham', async () => {
  const ct = await encryptSecret(KEY, 'segredo', 'uid1:mercadopago');
  await assert.rejects(decryptSecret(KEY, ct, 'uid2:mercadopago'));
  await assert.rejects(decryptSecret(b64(randomBytes(32)), ct, 'uid1:mercadopago'));
  const [v, iv, body] = ct.split('.');
  const flipped = body.slice(0, 4) + (body[4] === 'A' ? 'B' : 'A') + body.slice(5);
  await assert.rejects(decryptSecret(KEY, [v, iv, flipped].join('.'), 'uid1:mercadopago'));
  await assert.rejects(encryptSecret('curta', 'x'));
});

test('estado do OAuth: válido, adulterado e expirado', async () => {
  const tok = await signState('s3', { uid: 'u', nonce: 'n', exp: T0 + 1000 });
  assert.deepEqual(await verifyState('s3', tok, T0), { uid: 'u', nonce: 'n', exp: T0 + 1000 });
  assert.equal(await verifyState('outro-segredo', tok, T0), null);
  assert.equal(await verifyState('s3', tok, T0 + 2000), null);
  const [body, sig] = tok.split('.');
  const forged = b64url(enc.encode(JSON.stringify({ uid: 'atacante', nonce: 'n', exp: T0 + 1000 })));
  assert.equal(await verifyState('s3', `${forged}.${sig}`, T0), null);
  assert.equal(await verifyState('s3', 'lixo', T0), null);
});

test('hmac: assinatura inválida ou fora do formato é recusada', async () => {
  const sig = await hmacSha256Hex('k', 'msg');
  assert.equal(await hmacVerifyHex('k', 'msg', sig), true);
  assert.equal(await hmacVerifyHex('k', 'msg2', sig), false);
  assert.equal(await hmacVerifyHex('k', 'msg', 'zz'), false);
  assert.equal(await hmacVerifyHex('k', 'msg', ''), false);
});

async function ctxFor(keys) {
  _resetJwksCache();
  let fetches = 0;
  const { FIREBASE_JWKS_URL } = await import('../src/firebase-auth.js');
  const fetch = async (u) => { fetches += 1; assert.equal(u, FIREBASE_JWKS_URL); return new Response(JSON.stringify({ keys: [keys.jwk] })); };
  return { projectId: PROJECT, fetch, now: T0, get fetches() { return fetches; } };
}

test('login Firebase: token válido devolve o uid', async () => {
  const keys = await makeKeys();
  const c = await ctxFor(keys);
  assert.deepEqual(await verifyFirebaseIdToken(await idToken(keys, 'abc123', T0), c), { uid: 'abc123' });
});

test('login Firebase: recusa expirado, audiência, emissor, sub vazio, iat no futuro e malformado', async () => {
  const keys = await makeKeys();
  const c = await ctxFor(keys);
  const bad = async (over) => assert.rejects(verifyFirebaseIdToken(await idToken(keys, 'u', T0, over), c));
  await bad({ exp: Math.floor(T0 / 1000) - 1 });
  await bad({ aud: 'outro-projeto' });
  await bad({ iss: 'https://securetoken.google.com/outro' });
  await bad({ sub: '' });
  await bad({ iat: Math.floor(T0 / 1000) + 3600 });
  await assert.rejects(verifyFirebaseIdToken('a.b', c));
  await assert.rejects(verifyFirebaseIdToken('', c));
});

test('login Firebase: assinatura de outra chave, alg diferente e kid desconhecido são recusados', async () => {
  const keys = await makeKeys('k1');
  const impostor = await makeKeys('k1');                    // mesmo kid, chave diferente
  const c = await ctxFor(keys);
  await assert.rejects(verifyFirebaseIdToken(await idToken(impostor, 'u', T0), c), /assinatura/);
  await assert.rejects(verifyFirebaseIdToken(await signJwt(keys, { sub: 'u' }, { alg: 'none' }), c), /algoritmo/);
  const other = await makeKeys('kX');
  await assert.rejects(verifyFirebaseIdToken(await idToken(other, 'u', T0), c), /desconhecida/);
});

test('login Firebase: as chaves públicas são reaproveitadas (cache)', async () => {
  const keys = await makeKeys();
  const c = await ctxFor(keys);
  await verifyFirebaseIdToken(await idToken(keys, 'a', T0), c);
  await verifyFirebaseIdToken(await idToken(keys, 'b', T0), c);
  assert.equal(c.fetches, 1);
});
