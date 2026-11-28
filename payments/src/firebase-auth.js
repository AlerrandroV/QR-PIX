// Valida o ID token do Firebase Authentication (JWT RS256) no servidor.
// O app envia: Authorization: Bearer <idToken>. Nada aqui confia em dados do cliente.
import { enc, dec, unb64url } from './util.js';

// Chaves públicas (formato JWK) usadas pelo Firebase para assinar ID tokens.
export const FIREBASE_JWKS_URL = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';

let jwksCache = { keys: null, at: 0 };

async function getKeys(fetchFn, now) {
  if (jwksCache.keys && now - jwksCache.at < 3_600_000) return jwksCache.keys;
  const res = await fetchFn(FIREBASE_JWKS_URL);
  if (!res.ok) throw new Error('jwks indisponível');
  const { keys } = await res.json();
  jwksCache = { keys, at: now };
  return keys;
}
export const _resetJwksCache = () => { jwksCache = { keys: null, at: 0 }; };

/** Retorna { uid } ou lança Error. */
export async function verifyFirebaseIdToken(token, { projectId, fetch: fetchFn = fetch, now = Date.now() }) {
  const parts = String(token || '').split('.');
  if (parts.length !== 3) throw new Error('token malformado');
  const [h, p, s] = parts;
  let header, payload;
  try {
    header = JSON.parse(dec.decode(unb64url(h)));
    payload = JSON.parse(dec.decode(unb64url(p)));
  } catch { throw new Error('token malformado'); }
  if (header.alg !== 'RS256' || !header.kid) throw new Error('algoritmo inválido');

  let keys = await getKeys(fetchFn, now);
  let jwk = keys.find((k) => k.kid === header.kid);
  if (!jwk) { jwksCache = { keys: null, at: 0 }; keys = await getKeys(fetchFn, now); jwk = keys.find((k) => k.kid === header.kid); }
  if (!jwk) throw new Error('chave desconhecida');

  const key = await crypto.subtle.importKey('jwk', { kty: jwk.kty, n: jwk.n, e: jwk.e, alg: 'RS256', ext: true }, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const valid = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, unb64url(s), enc.encode(`${h}.${p}`));
  if (!valid) throw new Error('assinatura inválida');

  const sec = Math.floor(now / 1000);
  if (payload.aud !== projectId) throw new Error('audiência inválida');
  if (payload.iss !== `https://securetoken.google.com/${projectId}`) throw new Error('emissor inválido');
  if (!payload.sub || typeof payload.sub !== 'string') throw new Error('sem sub');
  if (!(payload.exp > sec)) throw new Error('token expirado');
  if (payload.iat > sec + 300) throw new Error('iat no futuro');
  return { uid: payload.sub };
}
