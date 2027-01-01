import { all } from './db.js';
import { HttpError } from './util.js';
import { hmacSha256Hex } from './crypto.js';

// Limite por janela fixa. Falha com 429 ao passar do limite.
export async function enforceLimit(ctx, key, limit, windowMs) {
  const win = Math.floor(ctx.now() / windowMs);
  const rows = await all(ctx.env.DB,
    'INSERT INTO rate_limits (k, window_start, count) VALUES (?, ?, 1) ON CONFLICT (k) DO UPDATE SET count = count + 1 RETURNING count',
    `${key}:${win}`, win * windowMs);
  if ((rows[0]?.count ?? 1) > limit) throw new HttpError(429, 'rate_limited');
}

// Uma conexão IPv6 recebe um bloco /64 inteiro: conta o bloco, senão bastaria trocar de endereço
export function ipv6Prefix(ip) {
  const [head, tail] = ip.toLowerCase().split('::');
  const h = head ? head.split(':') : [];
  const t = tail ? tail.split(':') : [];
  const full = tail === undefined ? h : [...h, ...Array(Math.max(0, 8 - h.length - t.length)).fill('0'), ...t];
  return full.slice(0, 4).map((x) => x.replace(/^0+(?=.)/, '')).join(':');
}

// O IP nunca é guardado em claro: só um HMAC dele
export async function ipKey(ctx, request) {
  const raw = request.headers.get('CF-Connecting-IP') || 'unknown';
  const ip = raw.includes(':') ? ipv6Prefix(raw) : raw;
  return `ip:${(await hmacSha256Hex(ctx.env.STATE_SECRET, ip)).slice(0, 24)}`;
}
