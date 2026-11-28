// Utilidades pequenas e sem dependências (rodam no Cloudflare Workers e no Node 22).
export const enc = new TextEncoder();
export const dec = new TextDecoder();

export function b64(buf) {
  const bytes = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
export const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
export const b64url = (buf) => b64(buf).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const unb64url = (s) => unb64(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4));
export const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
export const unhex = (h) => Uint8Array.from(h.match(/../g) || [], (x) => parseInt(x, 16));

export function randomId(bytes = 16) {
  return hex(crypto.getRandomValues(new Uint8Array(bytes)));
}

// URL pública do Worker, normalizada: tolera falta de "https://" e barra no final
export function workerOrigin(env) {
  const o = String(env.WORKER_ORIGIN || '').trim().replace(/\/+$/, '');
  return /^https?:\/\//i.test(o) ? o : `https://${o}`;
}

export class HttpError extends Error {
  constructor(status, code, message) {
    super(message || code);
    this.status = status;
    this.code = code;
  }
}

export function json(data, status = 200, extra = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...extra,
    },
  });
}

// Remove o que não pode vazar para logs
export function redact(value) {
  return String(value ?? '').replace(/(APP_USR|TEST)-[A-Za-z0-9_-]{8,}/g, '$1-***');
}
