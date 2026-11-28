-- QR PIX Pagamentos: esquema inicial (Cloudflare D1 / SQLite)

-- Credenciais dos vendedores. Os tokens ficam CRIPTOGRAFADOS (AES-256-GCM) e nunca saem do servidor.
CREATE TABLE seller_connections (
  uid               TEXT NOT NULL,
  provider          TEXT NOT NULL,
  provider_user_id  TEXT NOT NULL,
  access_token_enc  TEXT NOT NULL,
  refresh_token_enc TEXT,
  expires_at        INTEGER,
  created_at        INTEGER NOT NULL,
  updated_at        INTEGER NOT NULL,
  PRIMARY KEY (uid, provider)
);

-- Estados de uso único do OAuth
CREATE TABLE oauth_states (
  nonce      TEXT PRIMARY KEY,
  uid        TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  used_at    INTEGER
);

-- Pedidos. O id (128 bits aleatórios) também é o "link" que o cliente usa para acompanhar o pagamento.
CREATE TABLE orders (
  id                  TEXT PRIMARY KEY,
  seller_uid          TEXT NOT NULL,
  store               TEXT NOT NULL,
  product_id          TEXT NOT NULL,
  product_name        TEXT NOT NULL,
  amount_cents        INTEGER NOT NULL CHECK (amount_cents > 0),
  currency            TEXT NOT NULL DEFAULT 'BRL',
  provider            TEXT NOT NULL,
  provider_payment_id TEXT,
  status              TEXT NOT NULL CHECK (status IN ('pending','paid','expired','cancelled','refunded')),
  payer_email         TEXT,          -- apagado após 180 dias (rotina diária)
  qr_code             TEXT,          -- apagado após 180 dias
  created_at          INTEGER NOT NULL,
  expires_at          INTEGER NOT NULL,
  paid_at             INTEGER,
  updated_at          INTEGER NOT NULL
);
CREATE INDEX orders_seller ON orders (seller_uid, created_at DESC);
CREATE UNIQUE INDEX orders_provider_payment ON orders (provider, provider_payment_id) WHERE provider_payment_id IS NOT NULL;

-- Auditoria de webhooks já processados
CREATE TABLE webhook_events (
  provider    TEXT NOT NULL,
  event_id    TEXT NOT NULL,
  received_at INTEGER NOT NULL,
  PRIMARY KEY (provider, event_id)
);

-- Limite de requisições (chaves já com IP em hash)
CREATE TABLE rate_limits (
  k            TEXT PRIMARY KEY,
  window_start INTEGER NOT NULL,
  count        INTEGER NOT NULL
);
