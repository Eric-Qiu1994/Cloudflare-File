import { hashPassword, nowIso, randomHex } from './utils.js';

let schemaReady = false;

const SCHEMA_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE,
    nickname TEXT NOT NULL DEFAULT '',
    email TEXT NOT NULL DEFAULT '',
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'user',
    enabled INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS channels (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    type TEXT NOT NULL,
    config_json TEXT NOT NULL DEFAULT '{}',
    is_default INTEGER NOT NULL DEFAULT 0,
    enabled INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS folders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    parent_id INTEGER,
    owner_id INTEGER,
    imported INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS files (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    original_name TEXT NOT NULL,
    saved_name TEXT NOT NULL UNIQUE,
    size INTEGER NOT NULL,
    mime_type TEXT NOT NULL,
    folder_id INTEGER,
    owner_id INTEGER,
    channel_id INTEGER,
    channel_type TEXT NOT NULL DEFAULT 'r2',
    storage_key TEXT NOT NULL,
    storage_meta TEXT NOT NULL DEFAULT '{}',
    direct_enabled INTEGER NOT NULL DEFAULT 0,
    imported INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS shares (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    code TEXT NOT NULL UNIQUE,
    file_id INTEGER NOT NULL DEFAULT 0,
    folder_id INTEGER,
    owner_id INTEGER,
    password_hash TEXT NOT NULL DEFAULT '',
    expires_at TEXT,
    views INTEGER NOT NULL DEFAULT 0,
    downloads INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS offline_tasks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    type TEXT NOT NULL DEFAULT 'url',
    source TEXT NOT NULL,
    filename TEXT NOT NULL DEFAULT '',
    folder_id INTEGER,
    owner_id INTEGER,
    channel_id INTEGER,
    file_id INTEGER,
    size INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'running',
    error TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS upload_sessions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    fingerprint TEXT NOT NULL UNIQUE,
    owner_id INTEGER NOT NULL,
    channel_id INTEGER,
    channel_type TEXT NOT NULL,
    upload_id TEXT NOT NULL,
    storage_key TEXT NOT NULL,
    saved_name TEXT NOT NULL,
    filename TEXT NOT NULL,
    mime_type TEXT NOT NULL,
    size INTEGER NOT NULL,
    chunk_size INTEGER NOT NULL,
    folder_id INTEGER,
    overwrite_file_id INTEGER NOT NULL DEFAULT 0,
    parts_json TEXT NOT NULL DEFAULT '[]',
    uploaded_bytes INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS upload_parts (
    session_id INTEGER NOT NULL,
    part_number INTEGER NOT NULL,
    etag TEXT NOT NULL,
    size INTEGER NOT NULL DEFAULT 0,
    item_id TEXT NOT NULL DEFAULT '',
    PRIMARY KEY (session_id, part_number)
  )`,
  `CREATE TABLE IF NOT EXISTS email_tokens (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    purpose TEXT NOT NULL,
    email TEXT NOT NULL DEFAULT '',
    code TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    used INTEGER NOT NULL DEFAULT 0,
    attempts INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS copy_tasks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_id INTEGER NOT NULL,
    title TEXT NOT NULL,
    target_channel_id INTEGER,
    target_channel_name TEXT NOT NULL DEFAULT '',
    target_folder_id INTEGER,
    status TEXT NOT NULL DEFAULT 'running',
    total_items INTEGER NOT NULL DEFAULT 0,
    done_items INTEGER NOT NULL DEFAULT 0,
    failed_items INTEGER NOT NULL DEFAULT 0,
    current_item TEXT NOT NULL DEFAULT '',
    error_msg TEXT NOT NULL DEFAULT '',
    plan_json TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
];

export function resetSchemaCache() {
  schemaReady = false;
}

export async function ensureInitialized(env) {
  if (schemaReady) return;
  const db = env.DB;
  if (!db) throw new Error('Missing D1 database binding ("D1" or "DB"). Please bind D1 in Cloudflare Dashboard Settings.');

  for (const sql of SCHEMA_STATEMENTS) {
    await db.prepare(sql).run();
  }

  // Idempotent migrations for existing deployments
  for (const alterSql of [
    "ALTER TABLE users ADD COLUMN nickname TEXT NOT NULL DEFAULT ''",
    "ALTER TABLE users ADD COLUMN email TEXT NOT NULL DEFAULT ''",
    'ALTER TABLE files ADD COLUMN direct_enabled INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE files ADD COLUMN imported INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE folders ADD COLUMN imported INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE folders ADD COLUMN channel_id INTEGER',
    'ALTER TABLE shares ADD COLUMN folder_id INTEGER',
    "ALTER TABLE copy_tasks ADD COLUMN plan_json TEXT NOT NULL DEFAULT ''",
  ]) {
    try {
      await db.prepare(alterSql).run();
    } catch {
      // Column already exists
    }
  }

  // Bootstrap default admin user if none exists
  const adminCount = await db.prepare("SELECT COUNT(*) AS cnt FROM users WHERE role = 'admin'").first();
  if (!adminCount || Number(adminCount.cnt) === 0) {
    const username = (env.ADMIN_USERNAME || 'admin').trim();
    const password = env.ADMIN_PASSWORD || 'admin123456';
    const passwordHash = await hashPassword(password);
    await db
      .prepare('INSERT OR IGNORE INTO users (username, password_hash, role, enabled, created_at) VALUES (?, ?, ?, 1, ?)')
      .bind(username, passwordHash, 'admin', nowIso())
      .run();
  }

  // Bootstrap default settings (compatible with update-file)
  const defaultToken = (env.API_TOKEN || '').trim() || randomHex(24);
  const defaults = [
    ['api_enabled', '1'],
    ['api_token', defaultToken],
    ['api_allowed_ext', ''],
    ['upload_allowed_ext', ''],
    ['upload_blocked_ext', 'html,htm,svg'],
    ['api_max_mb', '100'],
    ['onedrive_chunk_mb', '30'],
    ['copy_chunk_mb', '10'],
    ['backup_enabled', '1'],
    ['editable_ext', 'txt,md,json,yml,yaml,xml,csv,ini,conf,cfg,env,key,log,toml'],
    ['site_title', env.SITE_TITLE || 'Cloudflare-File 私有云盘'],
    ['smtp_enabled', '0'],
    ['smtp_host', ''],
    ['smtp_port', '465'],
    ['smtp_secure', 'ssl'],
    ['smtp_user', ''],
    ['smtp_pass', ''],
    ['smtp_from', ''],
    ['smtp_from_name', ''],
  ];
  for (const [k, v] of defaults) {
    await db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)').bind(k, v).run();
  }

  // Bootstrap default R2 channel if R2_BUCKET is bound and no channels exist
  const channelCount = await db.prepare('SELECT COUNT(*) AS cnt FROM channels').first();
  if ((!channelCount || Number(channelCount.cnt) === 0) && env.R2_BUCKET) {
    await db
      .prepare('INSERT INTO channels (name, type, config_json, is_default, enabled, created_at) VALUES (?, ?, ?, 1, 1, ?)')
      .bind('Cloudflare R2 (默认)', 'r2', JSON.stringify({ prefix: 'uploads' }), nowIso())
      .run();
  }

  schemaReady = true;
}

export async function getSetting(db, key, fallback = '') {
  const row = await db.prepare('SELECT value FROM settings WHERE key = ?').bind(key).first();
  return row ? String(row.value) : fallback;
}

export async function setSetting(db, key, value) {
  await db
    .prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
    .bind(key, String(value))
    .run();
}

export async function getAllSettings(db) {
  const { results } = await db.prepare('SELECT key, value FROM settings').all();
  const map = {};
  for (const r of results || []) map[r.key] = String(r.value);
  return map;
}
