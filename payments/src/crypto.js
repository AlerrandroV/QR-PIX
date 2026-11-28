// Criptografia dos segredos dos vendedores e assinatura de estados (WebCrypto).
import { enc, dec, b64, unb64, b64url, unb64url, hex, unhex } from './util.js';

async function aesKey(secretB64) {
  const raw = unb64(secretB64);
  if (raw.length !== 32) throw new Error('ENCRYPTION_KEY deve ter 32 bytes em base64');
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

// AES-256-GCM. `aad` amarra o texto cifrado à linha (uid+provedor): trocar linhas no banco não funciona.
export async function encryptSecret(secretB64, plaintext, aad = '') {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(aad) }, await aesKey(secretB64), enc.encode(plaintext));
  return `v1.${b64(iv)}.${b64(ct)}`;
}

export async function decryptSecret(secretB64, token, aad = '') {
  const [v, iv, ct] = String(token).split('.');
  if (v !== 'v1' || !iv || !ct) throw new Error('formato inválido');
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv), additionalData: enc.encode(aad) }, await aesKey(secretB64), unb64(ct));
  return dec.decode(pt);
}

async function hmacKey(secret, usages) {
  return crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, usages);
}

export async function hmacSha256Hex(secret, message) {
  return hex(await crypto.subtle.sign('HMAC', await hmacKey(secret, ['sign']), enc.encode(message)));
}

// Comparação em tempo constante (subtle.verify)
export async function hmacVerifyHex(secret, message, signatureHex) {
  if (!/^[0-9a-f]{64}$/i.test(signatureHex || '')) return false;
  return crypto.subtle.verify('HMAC', await hmacKey(secret, ['verify']), unhex(signatureHex.toLowerCase()), enc.encode(message));
}

// "Estado" assinado do OAuth: impede que alguém complete o fluxo de outra pessoa (CSRF).
export async function signState(secret, payload) {
  const body = b64url(enc.encode(JSON.stringify(payload)));
  return `${body}.${await hmacSha256Hex(secret, body)}`;
}

export async function verifyState(secret, token, now = Date.now()) {
  const [body, sig] = String(token || '').split('.');
  if (!body || !sig || !(await hmacVerifyHex(secret, body, sig))) return null;
  try {
    const payload = JSON.parse(dec.decode(unb64url(body)));
    return payload && payload.exp > now ? payload : null;
  } catch { return null; }
}
