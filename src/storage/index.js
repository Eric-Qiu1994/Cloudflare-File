import * as r2 from './r2.js';
import * as telegram from './telegram.js';
import * as s3 from './s3.js';
import * as webdav from './webdav.js';
import * as huggingface from './huggingface.js';
import * as github from './github.js';
import * as onedrive from './onedrive.js';
import * as gdrive from './gdrive.js';
import * as aliyundrive from './aliyundrive.js';
import * as yandex from './yandex.js';
import * as quark from './quark.js';
import * as baidu from './baidu.js';
import * as openlist from './openlist.js';

export const ADAPTERS = {
  // Object Storage (OSSshelf ecosystem)
  r2,
  oss: s3,
  cos: s3,
  obs: s3,
  b2: s3,
  minio: s3,
  s3,
  // Cloud Drives
  onedrive,
  gdrive,
  gdrive_shared: gdrive,
  yandex,
  aliyundrive,
  quark,
  baidu,
  openlist,
  // Community & Protocol Storage
  huggingface,
  github,
  telegram,
  webdav,
};
export const SUPPORTED_CHANNEL_TYPES = Object.keys(ADAPTERS);

export function parseChannelRow(row) {
  if (!row) return null;
  let config = {};
  try {
    config = JSON.parse(row.config_json || '{}');
  } catch {
    config = {};
  }
  return {
    id: Number(row.id),
    name: row.name,
    type: row.type,
    config,
    is_default: Number(row.is_default) === 1,
    enabled: Number(row.enabled) === 1,
    created_at: row.created_at,
  };
}

export async function resolveUploadChannel(db, env, requestedChannelId = null) {
  let row = null;
  if (requestedChannelId) {
    row = await db
      .prepare('SELECT * FROM channels WHERE id = ? AND enabled = 1')
      .bind(Number(requestedChannelId))
      .first();
    if (!row) throw new Error('Requested storage channel not found or disabled.');
  } else {
    row = await db
      .prepare('SELECT * FROM channels WHERE enabled = 1 ORDER BY is_default DESC, id ASC LIMIT 1')
      .first();
  }

  if (row) return parseChannelRow(row);

  // Fallback directly to R2 binding if no DB channel exists yet
  if (env.R2_BUCKET) {
    return { id: null, name: 'Cloudflare R2', type: 'r2', config: { prefix: 'uploads' }, is_default: true, enabled: true };
  }
  throw new Error('No enabled storage channel available. Please configure a channel in Admin.');
}

export async function resolveFileChannel(db, env, fileRow) {
  if (fileRow.channel_id) {
    const row = await db.prepare('SELECT * FROM channels WHERE id = ?').bind(fileRow.channel_id).first();
    if (row) return parseChannelRow(row);
  }
  if (fileRow.channel_type === 'r2' && env.R2_BUCKET) {
    return { id: null, name: 'Cloudflare R2', type: 'r2', config: {}, is_default: true, enabled: true };
  }
  throw new Error(`Storage channel for file #${fileRow.id} is missing.`);
}

export async function uploadToChannel({ env, channel, key, bytes, filename, mimeType }) {
  const adapter = ADAPTERS[channel.type];
  if (!adapter) throw new Error(`Unsupported channel type: ${channel.type}`);
  return adapter.upload({ env, channel, key, bytes, filename, mimeType });
}

export async function downloadFromChannel({ env, channel, fileRow, request }) {
  const adapter = ADAPTERS[channel.type];
  if (!adapter) throw new Error(`Unsupported channel type: ${channel.type}`);
  let meta = {};
  try {
    meta = JSON.parse(fileRow.storage_meta || '{}');
  } catch {
    meta = {};
  }
  return adapter.download({ env, channel, storageKey: fileRow.storage_key, meta, request });
}

export async function removeFromChannel({ env, channel, fileRow }) {
  const adapter = ADAPTERS[channel.type];
  if (!adapter) return;
  let meta = {};
  try {
    meta = JSON.parse(fileRow.storage_meta || '{}');
  } catch {
    meta = {};
  }
  await adapter.remove({ env, channel, storageKey: fileRow.storage_key, meta });
}

export async function testChannel({ env, channel }) {
  const adapter = ADAPTERS[channel.type];
  if (!adapter) return { ok: false, message: `不支持的渠道类型: ${channel.type}` };
  try {
    return await adapter.test({ env, channel });
  } catch (err) {
    return { ok: false, message: err.message || '连接测试失败' };
  }
}

export async function listChannelFiles({ env, channel, maxItems = 1000 }) {
  const adapter = ADAPTERS[channel.type];
  if (!adapter || typeof adapter.listFiles !== 'function') {
    throw new Error(`渠道类型 ${channel.type} 暂不支持扫描原有文件`);
  }
  return adapter.listFiles({ env, channel, maxItems });
}

function parseMeta(fileRow) {
  try {
    return JSON.parse(fileRow.storage_meta || '{}');
  } catch {
    return {};
  }
}

export async function renameFileInChannel({ env, channel, fileRow, newName }) {
  const adapter = ADAPTERS[channel?.type];
  if (!adapter || typeof adapter.renameFile !== 'function') return null;
  const meta = parseMeta(fileRow);
  return adapter.renameFile({ env, channel, storageKey: fileRow.storage_key, meta, newName });
}

export async function moveFileInChannel({ env, channel, fileRow, targetRelParts = [] }) {
  const adapter = ADAPTERS[channel?.type];
  if (!adapter || typeof adapter.moveFile !== 'function') return null;
  const meta = parseMeta(fileRow);
  return adapter.moveFile({
    env,
    channel,
    storageKey: fileRow.storage_key,
    meta,
    fileName: fileRow.original_name,
    targetRelParts,
  });
}

export async function createFolderInChannel({ env, channel, relParts = [] }) {
  const adapter = ADAPTERS[channel?.type];
  if (!adapter || typeof adapter.createFolder !== 'function') return null;
  const cleanParts = (relParts || []).map((p) => String(p || '').trim()).filter(Boolean);
  if (!cleanParts.length) return null;
  return adapter.createFolder({ env, channel, relParts: cleanParts });
}

export async function moveFolderInChannel({ env, channel, oldRelParts = [], newRelParts = [] }) {
  const adapter = ADAPTERS[channel?.type];
  if (!adapter || typeof adapter.moveFolder !== 'function') return null;
  const cleanOld = (oldRelParts || []).map((p) => String(p || '').trim()).filter(Boolean);
  const cleanNew = (newRelParts || []).map((p) => String(p || '').trim()).filter(Boolean);
  if (!cleanOld.length || !cleanNew.length) return null;
  if (cleanOld.join('/') === cleanNew.join('/')) return { ok: true, idBased: true };
  return adapter.moveFolder({ env, channel, oldRelParts: cleanOld, newRelParts: cleanNew });
}
