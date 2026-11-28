// Lê loja e produto no Firestore (REST, leitura pública: as regras permitem `get`).
// O preço vem SEMPRE daqui, nunca do navegador do cliente.
// Observação: se o App Check for aplicado ao Firestore, estas leituras sem credencial deixam
// de funcionar; troque esta camada por uma que use credenciais de serviço (docs/PAGAMENTOS.md).
import { HttpError } from './util.js';

const FIRESTORE = 'https://firestore.googleapis.com/v1';

function decode(v) {
  if (v == null) return null;
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return v.doubleValue;
  if ('booleanValue' in v) return v.booleanValue;
  if ('nullValue' in v) return null;
  if ('timestampValue' in v) return v.timestampValue;
  if ('mapValue' in v) return decodeFields(v.mapValue.fields || {});
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(decode);
  return null;
}
const decodeFields = (fields) => Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, decode(v)]));

async function getDoc(ctx, path) {
  const res = await ctx.fetch(`${FIRESTORE}/projects/${ctx.env.FIREBASE_PROJECT_ID}/databases/(default)/documents/${path}`);
  if (res.status === 404) return null;
  if (!res.ok) throw new HttpError(502, 'catalog_unavailable', 'catálogo indisponível');
  const doc = await res.json();
  return decodeFields(doc.fields || {});
}

export const getStoreDoc = (ctx, username) => getDoc(ctx, `stores/${encodeURIComponent(username)}`);
export const getProductDoc = (ctx, username, id) => getDoc(ctx, `stores/${encodeURIComponent(username)}/products/${encodeURIComponent(id)}`);
