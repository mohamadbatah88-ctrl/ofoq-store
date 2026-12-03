-- Ofoq Store — PostgreSQL 14+ schema. All money is stored as integer minor units (piasters).
BEGIN;
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- Arabic-aware normalisation used by search (alef forms, taa marbuta, alef maqsura, tashkeel).
CREATE OR REPLACE FUNCTION normalize_ar(t text) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT translate(regexp_replace(lower(coalesce(t,'')), '[ً-ْـ]', '', 'g'), 'أإآةى', 'اااهي')
$$;

CREATE TABLE users (
  id             BIGSERIAL PRIMARY KEY,
  email          TEXT NOT NULL,
  password_hash  TEXT NOT NULL,
  full_name      TEXT NOT NULL,
  role           TEXT NOT NULL DEFAULT 'customer' CHECK (role IN ('customer','super_admin')),
  token_version  INT  NOT NULL DEFAULT 0,
  is_active      BOOLEAN NOT NULL DEFAULT TRUE,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX users_email_uq ON users (lower(email));
CREATE UNIQUE INDEX one_super_admin ON users (role) WHERE role = 'super_admin';

CREATE TABLE categories (
  id        SERIAL PRIMARY KEY,
  slug      TEXT NOT NULL UNIQUE,
  name_ar   TEXT NOT NULL,
  name_en   TEXT NOT NULL,
  parent_id INT REFERENCES categories(id) ON DELETE SET NULL,
  position  INT NOT NULL DEFAULT 0
);

CREATE TABLE stores (
  id            SERIAL PRIMARY KEY,
  code          TEXT NOT NULL UNIQUE,
  name          TEXT NOT NULL,
  kind          TEXT NOT NULL CHECK (kind IN ('internal','amazon','aliexpress','feed')),
  allowed_hosts TEXT[] NOT NULL DEFAULT '{}',      -- guards the outbound redirect
  is_active     BOOLEAN NOT NULL DEFAULT TRUE
);

-- API credentials, AES-256-GCM encrypted by the application. Never stored in clear text.
CREATE TABLE api_settings (
  store_id       INT PRIMARY KEY REFERENCES stores(id) ON DELETE CASCADE,
  secrets_enc    TEXT NOT NULL,
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_sync_at   TIMESTAMPTZ,
  last_error     TEXT
);

CREATE TABLE sync_jobs (
  id          SERIAL PRIMARY KEY,
  store_id    INT NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
  category_id INT NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
  keyword     TEXT NOT NULL,
  is_active   BOOLEAN NOT NULL DEFAULT TRUE,
  UNIQUE (store_id, category_id, keyword)
);

CREATE TABLE exchange_rates (
  currency    CHAR(3) PRIMARY KEY,
  rate_to_egp NUMERIC(18,6) NOT NULL CHECK (rate_to_egp > 0),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE products (
  id            BIGSERIAL PRIMARY KEY,
  store_id      INT NOT NULL REFERENCES stores(id),
  category_id   INT NOT NULL REFERENCES categories(id),
  external_id   TEXT,
  name_ar       TEXT NOT NULL,
  name_en       TEXT NOT NULL,
  description   TEXT NOT NULL DEFAULT '',
  image_url     TEXT,
  price_minor   BIGINT NOT NULL CHECK (price_minor >= 0),  -- EGP piasters
  source_price_minor BIGINT,
  source_currency    CHAR(3),
  stock         INT CHECK (stock IS NULL OR stock >= 0),   -- NULL = managed externally
  rating        NUMERIC(2,1) CHECK (rating BETWEEN 0 AND 5),
  affiliate_url TEXT,
  is_active     BOOLEAN NOT NULL DEFAULT TRUE,
  synced_at     TIMESTAMPTZ,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  search_text   TEXT GENERATED ALWAYS AS (normalize_ar(name_ar || ' ' || name_en || ' ' || description)) STORED,
  UNIQUE (store_id, external_id)
);
CREATE INDEX products_search_idx ON products USING gin (search_text gin_trgm_ops);
CREATE INDEX products_filter_idx ON products (category_id, store_id, price_minor) WHERE is_active;

CREATE TABLE commission_rules (
  id          SERIAL PRIMARY KEY,
  store_id    INT REFERENCES stores(id) ON DELETE CASCADE,
  category_id INT REFERENCES categories(id) ON DELETE CASCADE,
  type        TEXT NOT NULL CHECK (type IN ('percent','fixed')),
  value       BIGINT NOT NULL CHECK (value >= 0),   -- percent: basis points (750 = 7.5%); fixed: piasters per unit
  CHECK (type <> 'percent' OR value <= 10000)
);
CREATE UNIQUE INDEX commission_scope_uq ON commission_rules (coalesce(store_id,0), coalesce(category_id,0));

CREATE TABLE orders (
  id           BIGSERIAL PRIMARY KEY,
  user_id      BIGINT REFERENCES users(id),
  email        TEXT NOT NULL,
  phone        TEXT NOT NULL,
  address      TEXT NOT NULL,
  total_minor  BIGINT NOT NULL CHECK (total_minor > 0),
  currency     CHAR(3) NOT NULL DEFAULT 'EGP',
  status       TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','paid','cancelled','refunded','needs_review')),
  provider     TEXT NOT NULL CHECK (provider IN ('stripe','paymob')),
  provider_ref TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  paid_at      TIMESTAMPTZ,
  UNIQUE (provider, provider_ref)
);

CREATE TABLE order_items (
  id               BIGSERIAL PRIMARY KEY,
  order_id         BIGINT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id       BIGINT NOT NULL REFERENCES products(id),
  quantity         INT NOT NULL CHECK (quantity > 0),
  unit_price_minor BIGINT NOT NULL,
  commission_minor BIGINT NOT NULL        -- frozen at order time
);

CREATE TABLE affiliate_clicks (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id BIGINT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE affiliate_conversions (
  id               BIGSERIAL PRIMARY KEY,
  store_id         INT NOT NULL REFERENCES stores(id),
  external_ref     TEXT NOT NULL,
  click_id         UUID REFERENCES affiliate_clicks(id) ON DELETE SET NULL,
  sale_minor       BIGINT NOT NULL CHECK (sale_minor >= 0),
  commission_minor BIGINT NOT NULL CHECK (commission_minor >= 0),
  status           TEXT NOT NULL CHECK (status IN ('pending','approved','rejected')),
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (store_id, external_ref)
);

CREATE TABLE wallets (
  id       SERIAL PRIMARY KEY,
  owner    TEXT NOT NULL UNIQUE,
  currency CHAR(3) NOT NULL DEFAULT 'EGP'
);

-- Append-only ledger: balances are always derived, never overwritten.
CREATE TABLE wallet_transactions (
  id           BIGSERIAL PRIMARY KEY,
  wallet_id    INT NOT NULL REFERENCES wallets(id),
  bucket       TEXT NOT NULL CHECK (bucket IN ('pending','available')),
  amount_minor BIGINT NOT NULL CHECK (amount_minor <> 0),
  kind         TEXT NOT NULL,
  reference    TEXT NOT NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (wallet_id, kind, reference, bucket)     -- makes webhooks and imports idempotent
);

CREATE FUNCTION forbid_ledger_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'wallet_transactions is append-only'; END $$;
CREATE TRIGGER ledger_immutable BEFORE UPDATE OR DELETE ON wallet_transactions
  FOR EACH ROW EXECUTE FUNCTION forbid_ledger_change();

CREATE TABLE withdrawals (
  id           BIGSERIAL PRIMARY KEY,
  wallet_id    INT NOT NULL REFERENCES wallets(id),
  amount_minor BIGINT NOT NULL CHECK (amount_minor > 0),
  destination  TEXT NOT NULL,
  status       TEXT NOT NULL DEFAULT 'requested' CHECK (status IN ('requested','completed','failed')),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE daily_visits (
  day   DATE PRIMARY KEY,
  views BIGINT NOT NULL DEFAULT 0
);
COMMIT;
