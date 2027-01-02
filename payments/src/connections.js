// Conexão do vendedor com o Mercado Pago (OAuth) e uso seguro do token.
import { first, run } from './db.js';
import { signState, verifyState, encryptSecret, decryptSecret } from './crypto.js';
import { authorizationUrl, exchangeCode, refreshAccessToken, getAccountLabel } from './mercadopago.js';
import { HttpError, randomId, workerOrigin } from './util.js';

const PROVIDER = 'mercadopago';
const aad = (uid) => `${uid}:${PROVIDER}`;
export const callbackUrl = (env) => `${workerOrigin(env)}/v1/connections/mercadopago/callback`;

export async function startConnection(ctx, uid) {
  const { env, now } = ctx;
  const nonce = randomId(16);
  const exp = now() + 10 * 60_000;
  await run(env.DB, 'INSERT INTO oauth_states (nonce, uid, expires_at) VALUES (?, ?, ?)', nonce, uid, exp);
  const state = await signState(env.STATE_SECRET, { uid, nonce, exp });
  return { url: authorizationUrl({ clientId: env.MP_CLIENT_ID, redirectUri: callbackUrl(env), state }) };
}

// Volta do Mercado Pago: não conecta nada, só devolve code e state ao app. Vão no fragmento (#),
// que o navegador não envia a servidores nem em Referer.
export async function returnToApp(ctx, { code, state }) {
  const ok = !!code && !!(await verifyState(ctx.env.STATE_SECRET, state, ctx.now()));
  const base = `${ctx.env.APP_ORIGIN}/profile.html?payments=`;
  return ok ? `${base}confirm#${new URLSearchParams({ code, state })}` : `${base}error`;
}

// Conclui a conexão COM LOGIN: a conta que termina tem de ser a que começou. Sem isso, um link de
// autorização enviado a outra pessoa ligaria o Mercado Pago dela à loja de quem mandou o link.
export async function completeConnection(ctx, uid, { code, state }) {
  const { env, now, fetch } = ctx;
  const st = await verifyState(env.STATE_SECRET, state, now());
  if (!st || typeof code !== 'string' || !code) throw new HttpError(400, 'invalid_state');
  if (st.uid !== uid) throw new HttpError(403, 'wrong_account');
  // uso único: só a primeira chamada consegue marcar o nonce
  const used = await run(env.DB, 'UPDATE oauth_states SET used_at = ? WHERE nonce = ? AND uid = ? AND used_at IS NULL AND expires_at > ?', now(), st.nonce, st.uid, now());
  if (used !== 1) throw new HttpError(400, 'state_already_used');

  const tok = await exchangeCode({ fetch, clientId: env.MP_CLIENT_ID, clientSecret: env.MP_CLIENT_SECRET, code, redirectUri: callbackUrl(env) });
  await saveTokens(ctx, st.uid, tok);
  return { ok: true, account: await describeAccount(ctx, tok.userId, tok.accessToken) };
}

async function saveTokens(ctx, uid, tok) {
  const { env, now } = ctx;
  const t = now();
  const accessEnc = await encryptSecret(env.ENCRYPTION_KEY, tok.accessToken, aad(uid));
  const refreshEnc = tok.refreshToken ? await encryptSecret(env.ENCRYPTION_KEY, tok.refreshToken, aad(uid)) : null;
  const expiresAt = tok.expiresInSec ? t + tok.expiresInSec * 1000 : null;
  await run(env.DB,
    `INSERT INTO seller_connections (uid, provider, provider_user_id, access_token_enc, refresh_token_enc, expires_at, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (uid, provider) DO UPDATE SET provider_user_id = excluded.provider_user_id, access_token_enc = excluded.access_token_enc,
       refresh_token_enc = excluded.refresh_token_enc, expires_at = excluded.expires_at, updated_at = excluded.updated_at`,
    uid, PROVIDER, tok.userId || '', accessEnc, refreshEnc, expiresAt, t, t);
}

// Devolve um access token válido, renovando quando está perto de vencer.
export async function getAccessToken(ctx, uid) {
  const { env, now, fetch } = ctx;
  const row = await first(env.DB, 'SELECT * FROM seller_connections WHERE uid = ? AND provider = ?', uid, PROVIDER);
  if (!row) throw new HttpError(409, 'seller_not_connected');
  if (row.expires_at && row.expires_at - 5 * 60_000 < now()) {
    if (!row.refresh_token_enc) throw new HttpError(409, 'seller_reconnect_required');
    try {
      const refresh = await decryptSecret(env.ENCRYPTION_KEY, row.refresh_token_enc, aad(uid));
      const tok = await refreshAccessToken({ fetch, clientId: env.MP_CLIENT_ID, clientSecret: env.MP_CLIENT_SECRET, refreshToken: refresh });
      await saveTokens(ctx, uid, tok);
      return tok.accessToken;
    } catch (e) {
      throw new HttpError(409, 'seller_reconnect_required');
    }
  }
  return decryptSecret(env.ENCRYPTION_KEY, row.access_token_enc, aad(uid));
}

// Nada disso é guardado: nome e e-mail são consultados na hora e só vão para o próprio vendedor
async function describeAccount(ctx, userId, accessToken) {
  return { id: userId || null, name: null, email: null, ...(await getAccountLabel({ fetch: ctx.fetch, accessToken })) };
}

export async function getConnectionStatus(ctx, uid) {
  const row = await first(ctx.env.DB, 'SELECT provider_user_id, created_at, expires_at FROM seller_connections WHERE uid = ? AND provider = ?', uid, PROVIDER);
  if (!row) return { mercadopago: { connected: false } };
  let account = { id: row.provider_user_id || null, name: null, email: null };
  try { account = await describeAccount(ctx, row.provider_user_id, await getAccessToken(ctx, uid)); } catch { /* segue só com o número */ }
  return { mercadopago: { connected: true, connectedAt: row.created_at, expiresAt: row.expires_at, account } };
}

export async function disconnect(ctx, uid) {
  await run(ctx.env.DB, 'DELETE FROM seller_connections WHERE uid = ? AND provider = ?', uid, PROVIDER);
}
