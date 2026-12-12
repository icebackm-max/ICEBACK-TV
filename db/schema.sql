CREATE TABLE IF NOT EXISTS access_keys (
  id BIGSERIAL PRIMARY KEY,
  code_hash CHAR(64) NOT NULL UNIQUE,
  label TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','revoked')),
  expires_at TIMESTAMPTZ,
  max_devices INTEGER NOT NULL DEFAULT 1 CHECK (max_devices BETWEEN 1 AND 20),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  revoked_at TIMESTAMPTZ
);
CREATE TABLE IF NOT EXISTS devices (
  id BIGSERIAL PRIMARY KEY,
  access_key_id BIGINT NOT NULL REFERENCES access_keys(id) ON DELETE CASCADE,
  device_hash CHAR(64) NOT NULL,
  device_name TEXT NOT NULL DEFAULT 'Unknown device',
  first_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(access_key_id, device_hash)
);
CREATE TABLE IF NOT EXISTS playback_sessions (
  id BIGSERIAL PRIMARY KEY,
  access_key_id BIGINT NOT NULL REFERENCES access_keys(id) ON DELETE CASCADE,
  device_hash CHAR(64) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_keys_status_expiry ON access_keys(status, expires_at);
CREATE INDEX IF NOT EXISTS idx_devices_key ON devices(access_key_id);
