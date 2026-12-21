import { getAllSettings, getSetting, setSetting } from '../db.js';
import { isValidEmail, maskEmail, sendMail } from '../mailer.js';
import { commitLfsFile, initLfsUpload } from '../storage/huggingface.js';
import { createZipStream } from '../zip.js';
import {
  abortResumableUpload as abortGDriveSession,
  initResumableUpload as initGDriveSession,
  uploadResumablePart as uploadGDrivePart,
} from '../storage/gdrive.js';
import {
  abortUploadSession as abortOneDriveSession,
  initUploadSession as initOneDriveSession,
  uploadSessionPart as uploadOneDrivePart,
} from '../storage/onedrive.js';
import {
  abortMultipart as abortS3Multipart,
  completeMultipart as completeS3Multipart,
  initMultipart as initS3Multipart,
  uploadMultipartPart as uploadS3Part,
} from '../storage/s3.js';
import {
  SUPPORTED_CHANNEL_TYPES,
  createFolderInChannel,
  downloadFromChannel,
  listChannelFiles,
  moveFileInChannel,
  moveFolderInChannel,
  parseChannelRow,
  removeFromChannel,
  renameFileInChannel,
  resolveFileChannel,
  resolveUploadChannel,
  testChannel,
  uploadToChannel,
} from '../storage/index.js';
import {
  BLOCKED_EXTENSIONS,
  buildContentDisposition,
  chooseObjectName,
  generateSavedName,
  getCookie,
  getExtension,
  guessMimeType,
  hashPassword,
  jsonResponse,
  maskChannelConfig,
  nowIso,
  parseMaxMb,
  randomCode,
  randomHex,
  safeBaseName,
  signToken,
  timingSafeEqual,
  validateUploadFile,
  verifyPassword,
  verifyToken,
} from '../utils.js';

function sessionSecret(env) {
  return env.SESSION_SECRET || env.ADMIN_PASSWORD || 'cloudflare-file-default-secret';
}

function makeSessionCookie(token, maxAge = 86400 * 7, isHttps = true) {
  const parts = [`cf_session=${encodeURIComponent(token)}`, 'Path=/', 'HttpOnly', 'SameSite=Lax', `Max-Age=${maxAge}`];
  if (isHttps) parts.push('Secure');
  return parts.join('; ');
}

export async function getCurrentUser(request, env) {
  const auth = request.headers.get('Authorization') || '';
  const m = auth.match(/^\s*Bearer\s+(.+?)\s*$/i);
  const token = m ? m[1] : getCookie(request, 'cf_session');
  if (!token) return null;
  const payload = await verifyToken(token, sessionSecret(env));
  if (!payload?.uid) return null;
  const user = await env.DB
    .prepare('SELECT id, username, nickname, email, role, enabled, created_at FROM users WHERE id = ?')
    .bind(payload.uid)
    .first();
  if (!user || Number(user.enabled) !== 1) return null;
  return {
    id: Number(user.id),
    username: user.username,
    nickname: user.nickname || '',
    email: user.email || '',
    role: user.role,
    enabled: true,
    created_at: user.created_at,
  };
}

async function readJson(request) {
  try {
    return await request.json();
  } catch {
    return null;
  }
}

function computeExpiry(expiresIn) {
  const now = Date.now();
  const map = { '1h': 3600e3, '1d': 86400e3, '7d': 7 * 86400e3, '30d': 30 * 86400e3 };
  if (!expiresIn || expiresIn === 'never') return null;
  const ms = map[expiresIn];
  if (!ms) return null;
  return new Date(now + ms).toISOString().replace('T', ' ').slice(0, 19);
}

function isExpired(expiresAt) {
  if (!expiresAt) return false;
  return new Date(expiresAt.replace(' ', 'T') + 'Z').getTime() < Date.now();
}

function futureIso(ms) {
  return new Date(Date.now() + ms).toISOString().replace('T', ' ').slice(0, 19);
}

function generateNumericCode(len = 6) {
  const bytes = new Uint8Array(len);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < len; i++) out += String(bytes[i] % 10);
  return out;
}

function maskAdminSettings(settings) {
  return {
    ...settings,
    smtp_pass: settings.smtp_pass ? '********' : '',
  };
}

async function getSyncedRelParts(db, folderId) {
  if (!folderId) return [];
  const chain = [];
  let cur = Number(folderId);
  let guard = 0;
  while (cur && guard++ < 30) {
    const f = await db.prepare('SELECT id, name, parent_id, imported, channel_id FROM folders WHERE id = ?').bind(cur).first();
    if (!f) break;
    chain.unshift(f);
    cur = f.parent_id ? Number(f.parent_id) : 0;
  }
  const idx = chain.findIndex((f) => Number(f.imported) === 1);
  return idx >= 0 ? chain.slice(idx).map((f) => f.name) : [];
}

async function resolveSyncedFolderInfo(db, folderId) {
  if (!folderId) return null;
  const chain = [];
  let cur = Number(folderId);
  let guard = 0;
  while (cur && guard++ < 30) {
    const f = await db.prepare('SELECT id, name, parent_id, imported, channel_id FROM folders WHERE id = ?').bind(cur).first();
    if (!f) break;
    chain.unshift(f);
    cur = f.parent_id ? Number(f.parent_id) : 0;
  }
  if (!chain.length) return null;
  let channelId = 0;
  for (let i = chain.length - 1; i >= 0; i--) {
    if (chain[i].channel_id) {
      channelId = Number(chain[i].channel_id);
      break;
    }
  }
  if (!channelId) {
    // Fallback for folders synced prior to channel_id column
    for (let i = chain.length - 1; i >= 0; i--) {
      const sample = await db.prepare('SELECT channel_id FROM files WHERE folder_id = ? AND imported = 1 AND channel_id IS NOT NULL LIMIT 1').bind(chain[i].id).first();
      if (sample?.channel_id) {
        channelId = Number(sample.channel_id);
        break;
      }
    }
  }
  if (!channelId) return null;
  const impIdx = chain.findIndex((f) => Number(f.imported) === 1);
  const relParts = impIdx >= 0 ? chain.slice(impIdx).map((f) => f.name) : [];
  return { channelId, relParts };
}

const ID_BASED_SYNC_CHANNELS = new Set(['quark', 'aliyundrive', 'gdrive', 'gdrive_shared']);

async function buildZipDownloadResponse({ db, env, user, folderIds = [], fileIds = [], zipName = 'download.zip' }) {
  const entries = [];
  const usedNames = new Set();
  const dedupPath = (rawPath, isDir = false) => {
    const clean = String(rawPath || 'file').replace(/^\/+|\/+$/g, '');
    if (!usedNames.has(clean + (isDir ? '/' : ''))) {
      usedNames.add(clean + (isDir ? '/' : ''));
      return clean;
    }
    if (isDir) {
      let n = 2;
      while (usedNames.has(`${clean} (${n})/`)) n++;
      usedNames.add(`${clean} (${n})/`);
      return `${clean} (${n})`;
    }
    const dot = clean.lastIndexOf('.');
    const base = dot > clean.lastIndexOf('/') ? clean.slice(0, dot) : clean;
    const ext = dot > clean.lastIndexOf('/') ? clean.slice(dot) : '';
    let n = 2;
    while (usedNames.has(`${base} (${n})${ext}`)) n++;
    const out = `${base} (${n})${ext}`;
    usedNames.add(out);
    return out;
  };

  const addFileEntry = (fileRow, prefix = '') => {
    if (user.role !== 'admin' && fileRow.owner_id && Number(fileRow.owner_id) !== user.id) return;
    const name = dedupPath(prefix ? `${prefix}/${fileRow.original_name}` : fileRow.original_name, false);
    entries.push({
      name,
      isDir: false,
      getStream: async () => {
        const channel = await resolveFileChannel(db, env, fileRow);
        const data = await downloadFromChannel({ env, channel, fileRow, request: new Request('https://zip.internal/') });
        return data?.body || null;
      },
    });
  };

  const walkFolder = async (folderId, prefix = '') => {
    const folder = await db.prepare('SELECT * FROM folders WHERE id = ?').bind(folderId).first();
    if (!folder) return;
    if (user.role !== 'admin' && folder.owner_id && Number(folder.owner_id) !== user.id) return;
    const curPrefix = prefix ? `${prefix}/${folder.name}` : folder.name;
    const { results: subFiles } = await db.prepare('SELECT * FROM files WHERE folder_id = ? ORDER BY id ASC').bind(folderId).all();
    const { results: subFolders } = await db.prepare('SELECT id FROM folders WHERE parent_id = ? ORDER BY id ASC').bind(folderId).all();
    if ((!subFiles || !subFiles.length) && (!subFolders || !subFolders.length)) {
      entries.push({ name: dedupPath(curPrefix, true), isDir: true });
      return;
    }
    for (const f of subFiles || []) addFileEntry(f, curPrefix);
    for (const sf of subFolders || []) await walkFolder(Number(sf.id), curPrefix);
  };

  for (const did of folderIds) await walkFolder(did, '');
  for (const fid of fileIds) {
    const f = await db.prepare('SELECT * FROM files WHERE id = ?').bind(fid).first();
    if (f) addFileEntry(f, '');
  }
  if (!entries.length) {
    return jsonResponse({ ok: false, error: '没有可打包下载的文件' }, 404);
  }
  const safeZip = safeBaseName(zipName || 'download.zip') || 'download.zip';
  const headers = new Headers({
    'Content-Type': 'application/zip',
    'Content-Disposition': buildContentDisposition(safeZip, safeZip, false),
    'X-Content-Type-Options': 'nosniff',
  });
  return new Response(createZipStream(entries), { status: 200, headers });
}

async function getFolderBreadcrumbs(db, folderId) {
  const crumbs = [];
  let cur = folderId ? Number(folderId) : null;
  let guard = 0;
  while (cur && guard++ < 20) {
    const row = await db.prepare('SELECT id, name, parent_id FROM folders WHERE id = ?').bind(cur).first();
    if (!row) break;
    crumbs.unshift({ id: Number(row.id), name: row.name, parent_id: row.parent_id ? Number(row.parent_id) : null });
    cur = row.parent_id ? Number(row.parent_id) : null;
  }
  return crumbs;
}

const MAX_SERVER_COPY_BYTES = 80 * 1024 * 1024; // Worker 128MB memory safety ceiling

async function copySingleFileToChannel({ db, env, user, fileRow, targetChannel, targetFolderId }) {
  if (Number(fileRow.size || 0) > MAX_SERVER_COPY_BYTES) {
    throw new Error('单文件超过 80 MB，受 Cloudflare Workers 内存限制暂不支持服务端直接跨渠道复制');
  }
  const srcChannel = await resolveFileChannel(db, env, fileRow);
  const downloaded = await downloadFromChannel({ env, channel: srcChannel, fileRow, request: null });
  if (!downloaded) throw new Error('原存储渠道中未找到该文件');

  const bytes = new Uint8Array(await new Response(downloaded.body).arrayBuffer());
  if (bytes.byteLength > MAX_SERVER_COPY_BYTES) {
    throw new Error('单文件超过 80 MB，暂不支持服务端直接跨渠道复制');
  }

  const savedName = generateSavedName(fileRow.original_name);
  const objectName = chooseObjectName(targetChannel, fileRow.original_name, savedName);
  const mime = fileRow.mime_type || downloaded.mimeType || 'application/octet-stream';
  const stored = await uploadToChannel({
    env,
    channel: targetChannel,
    key: objectName,
    bytes,
    filename: fileRow.original_name,
    mimeType: mime,
  });

  const now = nowIso();
  const res = await db
    .prepare(
      `INSERT INTO files (original_name, saved_name, size, mime_type, folder_id, owner_id, channel_id, channel_type, storage_key, storage_meta, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      fileRow.original_name,
      savedName,
      bytes.byteLength,
      mime,
      targetFolderId,
      user.id,
      targetChannel.id,
      targetChannel.type,
      stored.storageKey,
      JSON.stringify(stored.meta || {}),
      now
    )
    .run();

  const newId = Number(res.meta?.last_row_id || 0);
  return {
    id: newId,
    original_name: fileRow.original_name,
    saved_name: savedName,
    size: bytes.byteLength,
    mime_type: mime,
    folder_id: targetFolderId,
    channel_id: targetChannel.id,
    channel_type: targetChannel.type,
    channel_name: targetChannel.name,
    direct_enabled: false,
    url: `file/${newId}/${encodeURIComponent(fileRow.original_name)}`,
    created_at: now,
  };
}

const BG_CHUNKED_TYPES = new Set(['r2', 's3', 'oss', 'cos', 'obs', 'b2', 'minio', 'onedrive', 'gdrive', 'gdrive_shared']);

async function computeCopyStepSig(env, taskId) {
  const secret = String(env.SESSION_SECRET || env.ADMIN_PASSWORD || 'cf-file-copy-step');
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${taskId}:${secret}`));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function runCopyTaskStep({ db, env, taskId, origin, ctx }) {
  const task = await db.prepare('SELECT * FROM copy_tasks WHERE id = ?').bind(taskId).first();
  if (!task || task.status !== 'running') return task;

  let plan;
  try {
    plan = JSON.parse(task.plan_json || '{}');
  } catch {
    plan = { files: [], idx: 0, mp: null };
  }
  const files = Array.isArray(plan.files) ? plan.files : [];
  const moveSource = Boolean(plan.moveSource);
  const srcFolderIds = Array.isArray(plan.srcFolderIds) ? plan.srcFolderIds : [];
  let idx = Number(plan.idx || 0);
  let mp = plan.mp || null;
  let done = Number(task.done_items || 0);
  let failed = Number(task.failed_items || 0);
  let lastErr = String(task.error_msg || '');

  // Prevent overlapping /step invocations from colliding on the same resumable upload URL
  if (plan.lockUntil && Date.now() < Number(plan.lockUntil)) {
    return task;
  }
  const lockUntil = Date.now() + 45000;
  const lockNow = nowIso();
  const buildPlan = (lockVal) => JSON.stringify({ files, idx, mp, moveSource, srcFolderIds, lockUntil: lockVal });
  const lockRes = await db
    .prepare('UPDATE copy_tasks SET plan_json = ?, updated_at = ? WHERE id = ? AND updated_at = ?')
    .bind(buildPlan(lockUntil), lockNow, taskId, task.updated_at)
    .run();
  if (lockRes.meta && Number(lockRes.meta.changes) === 0) {
    return db.prepare('SELECT * FROM copy_tasks WHERE id = ?').bind(taskId).first();
  }

  if (idx >= files.length) {
    const finalStatus = failed > 0 ? (done > 0 ? 'partial' : 'failed') : 'done';
    await db
      .prepare("UPDATE copy_tasks SET status = ?, done_items = ?, failed_items = ?, current_item = '', plan_json = '', updated_at = ? WHERE id = ?")
      .bind(finalStatus, done, failed, nowIso(), taskId)
      .run();
    return db.prepare('SELECT * FROM copy_tasks WHERE id = ?').bind(taskId).first();
  }

  let targetChannel;
  try {
    targetChannel = await resolveUploadChannel(db, env, task.target_channel_id ? Number(task.target_channel_id) : null);
  } catch (err) {
    await db
      .prepare("UPDATE copy_tasks SET status = 'failed', error_msg = ?, current_item = '', plan_json = '', updated_at = ? WHERE id = ?")
      .bind(String(err?.message || '目标渠道不可用').slice(0, 300), nowIso(), taskId)
      .run();
    return db.prepare('SELECT * FROM copy_tasks WHERE id = ?').bind(taskId).first();
  }
  const ownerUser = { id: Number(task.owner_id), role: 'admin' };

  // Strict per-invocation budget so Free-plan Workers (50 subrequests/invocation) & wall-clock never overflow
  const MAX_SMALL_FILES = 5;
  const MAX_CHUNKS = 12;
  let smallProcessed = 0;
  let chunksProcessed = 0;

  while (idx < files.length && smallProcessed < MAX_SMALL_FILES && chunksProcessed < MAX_CHUNKS) {
    const alive = await db.prepare('SELECT status FROM copy_tasks WHERE id = ?').bind(taskId).first();
    if (!alive || alive.status !== 'running') return alive;
    const entry = files[idx];
    const fileRow = await db.prepare('SELECT * FROM files WHERE id = ?').bind(entry.fileId).first();
    if (!fileRow) {
      idx++;
      failed++;
      lastErr = '源文件不存在';
      mp = null;
      continue;
    }

    const totalSize = Number(fileRow.size || 0);
    const chType = targetChannel.type;
    const useChunked = totalSize > 20 * 1024 * 1024 && BG_CHUNKED_TYPES.has(chType);

    await db
      .prepare('UPDATE copy_tasks SET current_item = ?, updated_at = ? WHERE id = ?')
      .bind(fileRow.original_name, nowIso(), taskId)
      .run();

    try {
      const cleanupMovedSource = async (newFileId) => {
        if (!moveSource) return;
        if (newFileId) {
          await db.prepare('UPDATE shares SET file_id = ? WHERE file_id = ?').bind(newFileId, fileRow.id).run().catch(() => {});
        }
        try {
          const oldChan = await resolveFileChannel(db, env, fileRow);
          await removeFromChannel({ env, channel: oldChan, fileRow });
        } catch {}
        await db.prepare('DELETE FROM files WHERE id = ?').bind(fileRow.id).run();
      };

      const destSync = entry.destFolderId ? await resolveSyncedFolderInfo(db, entry.destFolderId) : null;
      const syncDestRel = destSync && Number(destSync.channelId) === Number(targetChannel.id || 0) ? destSync.relParts : null;

      if (moveSource && Number(fileRow.channel_id || 0) === Number(targetChannel.id || 0)) {
        // Already on target storage channel -> move in remote folder if synced, then update D1
        let nextKey = fileRow.storage_key;
        let nextMeta = fileRow.storage_meta || '{}';
        if (syncDestRel) {
          const moved = await moveFileInChannel({ env, channel: targetChannel, fileRow, targetRelParts: syncDestRel }).catch(() => null);
          if (moved) {
            nextKey = moved.storageKey || nextKey;
            nextMeta = JSON.stringify(moved.meta || {});
          }
        }
        await db
          .prepare('UPDATE files SET folder_id = ?, storage_key = ?, storage_meta = ?, imported = ? WHERE id = ?')
          .bind(entry.destFolderId, nextKey, nextMeta, syncDestRel ? 1 : Number(fileRow.imported || 0), fileRow.id)
          .run();
        done++;
        idx++;
        smallProcessed++;
        mp = null;
      } else if (!useChunked) {
        const copied = await copySingleFileToChannel({ db, env, user: ownerUser, fileRow, targetChannel, targetFolderId: entry.destFolderId });
        if (copied?.id && syncDestRel) {
          const newRow = await db.prepare('SELECT * FROM files WHERE id = ?').bind(copied.id).first();
          if (newRow) {
            const moved = syncDestRel.length
              ? await moveFileInChannel({ env, channel: targetChannel, fileRow: newRow, targetRelParts: syncDestRel }).catch(() => null)
              : null;
            await db
              .prepare('UPDATE files SET storage_key = ?, storage_meta = ?, imported = 1 WHERE id = ?')
              .bind(moved?.storageKey || newRow.storage_key, moved ? JSON.stringify(moved.meta || {}) : (newRow.storage_meta || '{}'), newRow.id)
              .run();
          }
        }
        await cleanupMovedSource(copied?.id || 0);
        done++;
        idx++;
        smallProcessed++;
        mp = null;
      } else {
        const srcChannel = await resolveFileChannel(db, env, fileRow);
        if (!mp) {
          const savedName = generateSavedName(fileRow.original_name);
          const objectName = chooseObjectName(targetChannel, fileRow.original_name, savedName);
          const mime = fileRow.mime_type || 'application/octet-stream';
          const chunkSize = chType === 'onedrive' ? 50 * 320 * 1024 : chType === 'gdrive' || chType === 'gdrive_shared' ? 40 * 256 * 1024 : 16 * 1024 * 1024;
          let uploadId = '';
          let storageKey = objectName;
          if (chType === 'r2') {
            const prefix = String(targetChannel.config?.prefix || '').replace(/^\/+|\/+$/g, '');
            storageKey = prefix ? `${prefix}/${objectName}` : objectName;
            const r2Up = await env.R2_BUCKET.createMultipartUpload(storageKey, { httpMetadata: { contentType: mime } });
            uploadId = r2Up.uploadId;
          } else if (chType === 'onedrive') {
            const init = await initOneDriveSession({ channel: targetChannel, key: objectName });
            uploadId = init.uploadId || init.uploadUrl;
            storageKey = init.storageKey;
          } else if (chType === 'gdrive' || chType === 'gdrive_shared') {
            const init = await initGDriveSession({ channel: targetChannel, key: objectName, size: totalSize, mimeType: mime });
            uploadId = init.uploadId;
            storageKey = init.storageKey;
          } else {
            const init = await initS3Multipart({ channel: targetChannel, key: objectName, mimeType: mime });
            uploadId = init.uploadId;
            storageKey = init.storageKey;
          }
          mp = { savedName, storageKey, mime, totalSize, chunkSize, uploadId, nextStart: 0, partNumber: 1, parts: [], finalItemId: '' };
          chunksProcessed++;
        }

        const fetchChunk = async (start, end) => {
          const rangeReq = new Request('https://bg-copy.internal/', { headers: { Range: `bytes=${start}-${end}` } });
          const dl = await downloadFromChannel({ env, channel: srcChannel, fileRow, request: rangeReq });
          if (!dl) throw new Error('原存储渠道中未找到该文件');
          return new Uint8Array(await new Response(dl.body).arrayBuffer());
        };
        const isParallelTarget = chType !== 'onedrive' && chType !== 'gdrive' && chType !== 'gdrive_shared';

        if (isParallelTarget) {
          // Parallel 3-chunk batches for R2 / S3 / OSS / COS / OBS / B2 / MinIO
          while (mp.nextStart < mp.totalSize && chunksProcessed < MAX_CHUNKS) {
            const batch = [];
            let cursor = mp.nextStart;
            let pNum = mp.partNumber;
            while (batch.length < 3 && cursor < mp.totalSize && chunksProcessed + batch.length < MAX_CHUNKS) {
              const end = Math.min(mp.totalSize - 1, cursor + mp.chunkSize - 1);
              batch.push({ start: cursor, end, partNumber: pNum });
              cursor = end + 1;
              pNum++;
            }
            const uploadedBatch = await Promise.all(batch.map(async (b) => {
              const chunkBytes = await fetchChunk(b.start, b.end);
              if (chType === 'r2') {
                const r2Up = env.R2_BUCKET.resumeMultipartUpload(mp.storageKey, mp.uploadId);
                const uploaded = await r2Up.uploadPart(b.partNumber, chunkBytes);
                return { partNumber: b.partNumber, etag: uploaded.etag };
              }
              const up = await uploadS3Part({ channel: targetChannel, storageKey: mp.storageKey, uploadId: mp.uploadId, partNumber: b.partNumber, body: chunkBytes });
              return { partNumber: b.partNumber, etag: up.etag };
            }));
            for (const u of uploadedBatch) mp.parts.push(u);
            mp.nextStart = batch[batch.length - 1].end + 1;
            mp.partNumber = batch[batch.length - 1].partNumber + 1;
            mp.retries = 0;
            lastErr = '';
            chunksProcessed += batch.length;
            const pct = Math.min(99, Math.round((mp.nextStart / Math.max(1, mp.totalSize)) * 100));
            const curLabel = `${fileRow.original_name} (${(mp.nextStart / 1048576).toFixed(1)}/${(mp.totalSize / 1048576).toFixed(1)} MB · ${pct}%)`;
            await db
              .prepare('UPDATE copy_tasks SET current_item = ?, error_msg = ?, plan_json = ?, updated_at = ? WHERE id = ?')
              .bind(curLabel, '', buildPlan(Date.now() + 45000), nowIso(), taskId)
              .run();
          }
        } else {
          // Pipelined prefetch for sequential targets (OneDrive / Google Drive): overlap download(k+1) with upload(k)
          let prefetched = null;
          while (mp.nextStart < mp.totalSize && chunksProcessed < MAX_CHUNKS) {
            const start = mp.nextStart;
            const end = Math.min(mp.totalSize - 1, start + mp.chunkSize - 1);
            const curPromise = prefetched || fetchChunk(start, end);
            prefetched = null;
            const chunkBytes = await curPromise;

            const nextStart2 = end + 1;
            if (nextStart2 < mp.totalSize && chunksProcessed + 1 < MAX_CHUNKS) {
              const nextEnd2 = Math.min(mp.totalSize - 1, nextStart2 + mp.chunkSize - 1);
              prefetched = fetchChunk(nextStart2, nextEnd2);
              prefetched.catch(() => {});
            }

            if (chType === 'onedrive') {
              const up = await uploadOneDrivePart({ uploadUrl: mp.uploadId, partNumber: mp.partNumber, start, end, totalSize: mp.totalSize, body: chunkBytes, contentLength: chunkBytes.byteLength });
              if (up.itemId) mp.finalItemId = up.itemId;
            } else {
              const up = await uploadGDrivePart({ uploadUrl: mp.uploadId, partNumber: mp.partNumber, start, end, totalSize: mp.totalSize, body: chunkBytes, contentLength: chunkBytes.byteLength });
              if (up.itemId) mp.finalItemId = up.itemId;
            }
            mp.nextStart = nextStart2;
            mp.partNumber++;
            mp.retries = 0;
            lastErr = '';
            chunksProcessed++;
            const pct = Math.min(99, Math.round((mp.nextStart / Math.max(1, mp.totalSize)) * 100));
            const curLabel = `${fileRow.original_name} (${(mp.nextStart / 1048576).toFixed(1)}/${(mp.totalSize / 1048576).toFixed(1)} MB · ${pct}%)`;
            await db
              .prepare('UPDATE copy_tasks SET current_item = ?, error_msg = ?, plan_json = ?, updated_at = ? WHERE id = ?')
              .bind(curLabel, '', buildPlan(Date.now() + 45000), nowIso(), taskId)
              .run();
          }
        }

        if (mp.nextStart >= mp.totalSize) {
          if (chType === 'r2') {
            const r2Up = env.R2_BUCKET.resumeMultipartUpload(mp.storageKey, mp.uploadId);
            await r2Up.complete(mp.parts);
          } else if (chType !== 'onedrive' && chType !== 'gdrive' && chType !== 'gdrive_shared') {
            await completeS3Multipart({ channel: targetChannel, storageKey: mp.storageKey, uploadId: mp.uploadId, parts: mp.parts });
          }
          let finalKey = (chType === 'gdrive' || chType === 'gdrive_shared') && mp.finalItemId ? mp.finalItemId : mp.storageKey;
          let metaObj = chType === 'onedrive' && mp.finalItemId ? { itemId: mp.finalItemId } : {};
          if (syncDestRel?.length) {
            const moved = await moveFileInChannel({
              env,
              channel: targetChannel,
              fileRow: { original_name: fileRow.original_name, storage_key: finalKey, storage_meta: JSON.stringify(metaObj) },
              targetRelParts: syncDestRel,
            }).catch(() => null);
            if (moved) {
              finalKey = moved.storageKey || finalKey;
              metaObj = moved.meta || metaObj;
            }
          }
          const insFile = await db
            .prepare(
              `INSERT INTO files (original_name, saved_name, size, mime_type, folder_id, owner_id, channel_id, channel_type, storage_key, storage_meta, imported, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
            )
            .bind(fileRow.original_name, mp.savedName, mp.totalSize, mp.mime, entry.destFolderId, ownerUser.id, targetChannel.id, targetChannel.type, finalKey, JSON.stringify(metaObj), syncDestRel ? 1 : 0, nowIso())
            .run();
          await cleanupMovedSource(Number(insFile.meta?.last_row_id || 0));
          done++;
          idx++;
          mp = null;
        }
      }
    } catch (err) {
      const isTransient = Boolean(
        mp &&
        !err?.expired &&
        (err?.retryable || /\((499|408|429|5\d\d)\)/.test(err?.message || '')) &&
        Number(mp.retries || 0) < 10
      );
      if (isTransient) {
        mp.retries = Number(mp.retries || 0) + 1;
        lastErr = `云端临时波动，自动续传重试 (${mp.retries}/10): ${err?.message || ''}`;
        await db
          .prepare('UPDATE copy_tasks SET error_msg = ?, plan_json = ?, updated_at = ? WHERE id = ?')
          .bind(lastErr.slice(0, 300), buildPlan(0), nowIso(), taskId)
          .run();
        await new Promise((r) => setTimeout(r, 2000));
        break;
      }
      if (mp) {
        if (chType === 'r2' && env.R2_BUCKET?.resumeMultipartUpload) {
          await env.R2_BUCKET.resumeMultipartUpload(mp.storageKey, mp.uploadId).abort().catch(() => {});
        } else if (chType === 'onedrive') {
          await abortOneDriveSession({ uploadUrl: mp.uploadId }).catch(() => {});
        } else if (chType === 'gdrive' || chType === 'gdrive_shared') {
          await abortGDriveSession({ uploadUrl: mp.uploadId }).catch(() => {});
        } else {
          await abortS3Multipart({ channel: targetChannel, storageKey: mp.storageKey, uploadId: mp.uploadId }).catch(() => {});
        }
        mp = null;
      }
      failed++;
      lastErr = err?.message || '复制失败';
      idx++;
      smallProcessed++;
    }

    await db
      .prepare('UPDATE copy_tasks SET done_items = ?, failed_items = ?, error_msg = ?, plan_json = ?, updated_at = ? WHERE id = ?')
      .bind(done, failed, lastErr.slice(0, 300), buildPlan(Date.now() + 45000), nowIso(), taskId)
      .run();
  }

  if (idx >= files.length) {
    if (moveSource && failed === 0 && srcFolderIds.length) {
      for (const oldFid of [...srcFolderIds].reverse()) {
        const fc = await db.prepare('SELECT COUNT(*) AS cnt FROM files WHERE folder_id = ?').bind(oldFid).first();
        const sc = await db.prepare('SELECT COUNT(*) AS cnt FROM folders WHERE parent_id = ?').bind(oldFid).first();
        if (Number(fc?.cnt || 0) === 0 && Number(sc?.cnt || 0) === 0) {
          await db.prepare('DELETE FROM folders WHERE id = ?').bind(oldFid).run();
        }
      }
    }
    const finalStatus = failed > 0 ? (done > 0 ? 'partial' : 'failed') : 'done';
    await db
      .prepare("UPDATE copy_tasks SET status = ?, done_items = ?, failed_items = ?, current_item = '', error_msg = ?, plan_json = '', updated_at = ? WHERE id = ?")
      .bind(finalStatus, done, failed, lastErr.slice(0, 300), nowIso(), taskId)
      .run();
    return db.prepare('SELECT * FROM copy_tasks WHERE id = ?').bind(taskId).first();
  }

  // Release lock before chaining next Worker invocation (skip if paused/deleted mid-step)
  const afterStep = await db.prepare('SELECT status FROM copy_tasks WHERE id = ?').bind(taskId).first();
  if (!afterStep || afterStep.status !== 'running') return afterStep;
  await db
    .prepare('UPDATE copy_tasks SET plan_json = ?, updated_at = ? WHERE id = ?')
    .bind(buildPlan(0), nowIso(), taskId)
    .run();

  // More items or chunks remain -> chain a fresh Worker invocation to reset subrequest quota!
  if (ctx && typeof ctx.waitUntil === 'function' && origin) {
    const sig = await computeCopyStepSig(env, taskId);
    ctx.waitUntil(
      fetch(`${origin}/api/copy-tasks/${taskId}/step`, {
        method: 'POST',
        headers: { 'X-Copy-Step-Sig': sig },
      }).catch(() => {})
    );
  } else if (!ctx) {
    return runCopyTaskStep({ db, env, taskId, origin, ctx: null });
  }
  return db.prepare('SELECT * FROM copy_tasks WHERE id = ?').bind(taskId).first();
}

export async function processPendingCopyTasks(env, ctx = null) {
  const db = env.DB;
  if (!db) return;
  const { results } = await db.prepare("SELECT id, plan_json FROM copy_tasks WHERE status = 'running' ORDER BY id ASC LIMIT 5").all();
  for (const row of results || []) {
    let lockUntil = 0;
    try { lockUntil = Number(JSON.parse(row.plan_json || '{}').lockUntil || 0); } catch {}
    if (lockUntil && Date.now() < lockUntil) continue;
    await runCopyTaskStep({ db, env, taskId: Number(row.id), origin: '', ctx });
  }
}

async function checkUploadAllowedExt(db, origName) {
  const ext = getExtension(origName);
  const blockedRaw = String(await getSetting(db, 'upload_blocked_ext', '') || '').trim();
  if (blockedRaw && ext) {
    const blocked = new Set(blockedRaw.toLowerCase().split(',').map((s) => s.trim()).filter(Boolean));
    if (blocked.has(ext)) {
      return `不允许上传 .${ext} 格式的文件`;
    }
  }
  const raw = String(await getSetting(db, 'upload_allowed_ext', '') || '').trim();
  if (!raw) return null;
  const allowed = new Set(raw.toLowerCase().split(',').map((s) => s.trim()).filter(Boolean));
  if (!allowed.size) return null;
  if (!ext || !allowed.has(ext)) {
    return `仅允许上传以下格式的文件：${[...allowed].join(', ')}`;
  }
  return null;
}

export async function handleApiRoute(request, env, url, ctx = null) {
  const db = env.DB;
  const path = url.pathname;
  const method = request.method.toUpperCase();
  const isHttps = url.protocol === 'https:';

  // --- Auth Routes ---
  if (path === '/api/auth/login' && method === 'POST') {
    const body = await readJson(request);
    const account = String(body?.username || body?.account || '').trim();
    const password = String(body?.password || '');
    if (!account || !password) {
      return jsonResponse({ ok: false, error: '请输入用户名/邮箱和密码' }, 400);
    }
    let row = await db
      .prepare("SELECT * FROM users WHERE username = ? OR (email != '' AND LOWER(email) = ?)")
      .bind(account, account.toLowerCase())
      .first();
    const envAdminUser = (env.ADMIN_USERNAME || 'admin').trim();
    const envAdminPass = String(env.ADMIN_PASSWORD || '');
    const matchedEnvAdmin =
      envAdminPass.length > 0 &&
      (account === envAdminUser || (row?.role === 'admin' && row?.username === envAdminUser)) &&
      timingSafeEqual(password, envAdminPass);

    if (matchedEnvAdmin) {
      const freshHash = await hashPassword(envAdminPass);
      if (!row) {
        const ins = await db
          .prepare('INSERT INTO users (username, password_hash, role, enabled, created_at) VALUES (?, ?, ?, 1, ?)')
          .bind(envAdminUser, freshHash, 'admin', nowIso())
          .run();
        row = { id: Number(ins.meta?.last_row_id || 0), username: envAdminUser, role: 'admin', enabled: 1 };
      } else {
        await db
          .prepare('UPDATE users SET password_hash = ?, role = ?, enabled = 1 WHERE id = ?')
          .bind(freshHash, 'admin', row.id)
          .run();
        row = { ...row, role: 'admin', enabled: 1 };
      }
    } else if (!row || Number(row.enabled) !== 1 || !(await verifyPassword(password, row.password_hash))) {
      return jsonResponse({ ok: false, error: '用户名/邮箱或密码错误' }, 401);
    }
    const token = await signToken({ uid: Number(row.id), role: row.role }, sessionSecret(env));
    return jsonResponse(
      {
        ok: true,
        token,
        user: { id: Number(row.id), username: row.username, nickname: row.nickname || '', email: row.email || '', role: row.role },
      },
      200,
      { 'Set-Cookie': makeSessionCookie(token, 86400 * 7, isHttps) }
    );
  }

  if (path === '/api/auth/logout' && method === 'POST') {
    return jsonResponse({ ok: true }, 200, { 'Set-Cookie': makeSessionCookie('', 0, isHttps) });
  }

  if (path === '/api/auth/me' && method === 'GET') {
    const user = await getCurrentUser(request, env);
    const siteTitle = await getSetting(db, 'site_title', env.SITE_TITLE || 'Cloudflare-File 私有云盘');
    const smtpEnabled = (await getSetting(db, 'smtp_enabled', '0')) === '1';
    if (!user) return jsonResponse({ ok: true, authenticated: false, site_title: siteTitle, smtp_enabled: smtpEnabled });
    const editableRaw = await getSetting(db, 'editable_ext', 'txt,md,json,yml,yaml,xml,csv,ini,conf,cfg,env,key,log,toml');
    const editableExt = editableRaw.toLowerCase().split(',').map((s) => s.trim()).filter(Boolean);
    const onedriveChunkMb = Math.max(5, Math.min(60, Number(await getSetting(db, 'onedrive_chunk_mb', '30')) || 30));
    const copyChunkMb = Math.max(5, Math.min(50, Number(await getSetting(db, 'copy_chunk_mb', '10')) || 10));
    const { results: channels } = await db
      .prepare('SELECT id, name, type, is_default, enabled FROM channels WHERE enabled = 1 ORDER BY is_default DESC, id ASC')
      .all();
    return jsonResponse({
      ok: true,
      authenticated: true,
      user,
      site_title: siteTitle,
      smtp_enabled: smtpEnabled,
      editable_ext: editableExt,
      onedrive_chunk_mb: onedriveChunkMb,
      copy_chunk_mb: copyChunkMb,
      channels: (channels || []).map((c) => ({
        id: Number(c.id),
        name: c.name,
        type: c.type,
        is_default: Number(c.is_default) === 1,
      })),
    });
  }

  async function getSendCooldownSeconds(userId, purpose) {
    const latest = await db
      .prepare('SELECT created_at FROM email_tokens WHERE user_id = ? AND purpose = ? ORDER BY id DESC LIMIT 1')
      .bind(userId, purpose)
      .first();
    if (!latest?.created_at) return 0;
    const elapsed = Math.floor((Date.now() - new Date(latest.created_at.replace(' ', 'T') + 'Z').getTime()) / 1000);
    return elapsed >= 0 && elapsed < 60 ? 60 - elapsed : 0;
  }

  // Forgot password via bound email (public)
  if (path === '/api/auth/forgot-password/send' && method === 'POST') {
    const body = await readJson(request);
    const account = String(body?.account || '').trim();
    if (!account) return jsonResponse({ ok: false, error: '请输入用户名或已绑定的邮箱' }, 400);
    const row = await db
      .prepare('SELECT * FROM users WHERE username = ? OR LOWER(email) = ?')
      .bind(account, account.toLowerCase())
      .first();
    if (!row || Number(row.enabled) !== 1) {
      return jsonResponse({ ok: false, error: '未找到该可用账号' }, 404);
    }
    if (!row.email) {
      return jsonResponse({ ok: false, error: '该账号尚未绑定邮箱，请联系管理员重置密码' }, 400);
    }
    const waitSec = await getSendCooldownSeconds(Number(row.id), 'reset_password');
    if (waitSec > 0) {
      return jsonResponse({ ok: false, error: `发送过于频繁，请 ${waitSec} 秒后再试` }, 429);
    }
    const code = generateNumericCode(6);
    const siteTitle = await getSetting(db, 'site_title', env.SITE_TITLE || 'Cloudflare-File 私有云盘');
    try {
      await sendMail({
        db,
        env,
        to: row.email,
        subject: `[${siteTitle}] 找回密码验证码`,
        html: `<p>您好，<strong>${row.username}</strong>：</p><p>您正在申请找回登录密码，本次验证码为：</p><p style="font-size:26px;font-weight:700;letter-spacing:4px;color:#4f46e5">${code}</p><p>验证码 15 分钟内有效，如非本人操作请忽略此邮件。</p>`,
      });
    } catch (err) {
      return jsonResponse({ ok: false, error: err.message || '邮件发送失败' }, 502);
    }
    await db
      .prepare('INSERT INTO email_tokens (user_id, purpose, email, code, expires_at, used, attempts, created_at) VALUES (?, ?, ?, ?, ?, 0, 0, ?)')
      .bind(Number(row.id), 'reset_password', row.email, code, futureIso(15 * 60 * 1000), nowIso())
      .run();
    return jsonResponse({ ok: true, masked_email: maskEmail(row.email) });
  }

  if (path === '/api/auth/forgot-password/reset' && method === 'POST') {
    const body = await readJson(request);
    const account = String(body?.account || '').trim();
    const code = String(body?.code || '').trim();
    const newPassword = String(body?.new_password || '');
    if (!account || !code || newPassword.length < 6) {
      return jsonResponse({ ok: false, error: '请填写账号、验证码，且新密码至少 6 位' }, 400);
    }
    const row = await db
      .prepare('SELECT * FROM users WHERE username = ? OR LOWER(email) = ?')
      .bind(account, account.toLowerCase())
      .first();
    if (!row || Number(row.enabled) !== 1 || !row.email) {
      return jsonResponse({ ok: false, error: '账号无效或未绑定邮箱' }, 400);
    }
    const tok = await db
      .prepare("SELECT * FROM email_tokens WHERE user_id = ? AND purpose = 'reset_password' AND used = 0 ORDER BY id DESC LIMIT 1")
      .bind(Number(row.id))
      .first();
    if (!tok || isExpired(tok.expires_at)) {
      return jsonResponse({ ok: false, error: '验证码不存在或已过期，请重新发送' }, 400);
    }
    if (Number(tok.attempts || 0) >= 5) {
      return jsonResponse({ ok: false, error: '验证码尝试次数过多，请重新发送' }, 429);
    }
    if (!timingSafeEqual(code, String(tok.code))) {
      await db.prepare('UPDATE email_tokens SET attempts = attempts + 1 WHERE id = ?').bind(tok.id).run();
      return jsonResponse({ ok: false, error: '验证码错误' }, 400);
    }
    const nextHash = await hashPassword(newPassword);
    await db.prepare('UPDATE email_tokens SET used = 1 WHERE id = ?').bind(tok.id).run();
    await db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').bind(nextHash, Number(row.id)).run();
    return jsonResponse({ ok: true });
  }

  // Admin-issued reset-email link (public, verifies user's current password)
  const emailResetMatch = path.match(/^\/api\/auth\/email-reset\/([a-fA-F0-9]{16,64})$/);
  if (emailResetMatch) {
    const resetToken = emailResetMatch[1];
    const tok = await db
      .prepare("SELECT * FROM email_tokens WHERE purpose = 'admin_email_reset' AND code = ? AND used = 0")
      .bind(resetToken)
      .first();
    if (!tok) return jsonResponse({ ok: false, error: '重置邮箱链接不存在或已被使用' }, 404);
    if (isExpired(tok.expires_at)) return jsonResponse({ ok: false, error: '重置邮箱链接已过期，请联系管理员重新生成' }, 410);
    const targetUser = await db.prepare('SELECT * FROM users WHERE id = ?').bind(Number(tok.user_id)).first();
    if (!targetUser || Number(targetUser.enabled) !== 1) {
      return jsonResponse({ ok: false, error: '目标用户不存在或已被禁用' }, 404);
    }

    if (method === 'GET') {
      return jsonResponse({
        ok: true,
        username: targetUser.username,
        masked_email: maskEmail(targetUser.email || ''),
        expires_at: tok.expires_at,
      });
    }

    if (method === 'POST') {
      const body = await readJson(request);
      const currentPassword = String(body?.current_password || '');
      const newEmail = String(body?.new_email || '').trim().toLowerCase();
      if (!currentPassword) return jsonResponse({ ok: false, error: '请输入当前登录密码进行身份验证' }, 400);
      if (!isValidEmail(newEmail)) return jsonResponse({ ok: false, error: '请输入有效的新邮箱地址' }, 400);
      if (!(await verifyPassword(currentPassword, targetUser.password_hash))) {
        return jsonResponse({ ok: false, error: '当前登录密码错误，无法修改邮箱' }, 403);
      }
      const dup = await db
        .prepare('SELECT id FROM users WHERE LOWER(email) = ? AND id != ?')
        .bind(newEmail, Number(targetUser.id))
        .first();
      if (dup) return jsonResponse({ ok: false, error: '该邮箱已被其他账号绑定' }, 409);

      await db.prepare('UPDATE users SET email = ? WHERE id = ?').bind(newEmail, Number(targetUser.id)).run();
      await db.prepare('UPDATE email_tokens SET used = 1 WHERE id = ?').bind(tok.id).run();
      return jsonResponse({ ok: true, email: newEmail });
    }
  }

  async function getHiddenChannelIds() {
    const { results: chanRows } = await db.prepare('SELECT id, config_json FROM channels').all();
    const hidden = new Set();
    for (const c of chanRows || []) {
      try {
        if (JSON.parse(c.config_json || '{}')?.hideFiles) hidden.add(Number(c.id));
      } catch {}
    }
    return hidden;
  }

  async function getHiddenFolderIds(hiddenChannelIds) {
    const hiddenFolders = new Set();
    if (!hiddenChannelIds || hiddenChannelIds.size === 0) return hiddenFolders;
    const { results: allFolders } = await db.prepare('SELECT id, parent_id FROM folders').all();
    const { results: allFiles } = await db.prepare('SELECT folder_id, channel_id FROM files WHERE folder_id IS NOT NULL').all();
    const childrenMap = new Map();
    for (const fo of allFolders || []) {
      const pid = fo.parent_id ? Number(fo.parent_id) : 0;
      if (!childrenMap.has(pid)) childrenMap.set(pid, []);
      childrenMap.get(pid).push(Number(fo.id));
    }
    const directMap = new Map();
    for (const fi of allFiles || []) {
      const fid = Number(fi.folder_id);
      if (!directMap.has(fid)) directMap.set(fid, { total: 0, visible: 0 });
      const st = directMap.get(fid);
      st.total++;
      if (!fi.channel_id || !hiddenChannelIds.has(Number(fi.channel_id))) st.visible++;
    }
    const memo = new Map();
    const visiting = new Set();
    const statsOf = (fid) => {
      if (memo.has(fid)) return memo.get(fid);
      if (visiting.has(fid)) return { total: 0, visible: 0 };
      visiting.add(fid);
      const base = directMap.get(fid) || { total: 0, visible: 0 };
      let total = base.total;
      let visible = base.visible;
      for (const ch of childrenMap.get(fid) || []) {
        const sub = statsOf(ch);
        total += sub.total;
        visible += sub.visible;
      }
      visiting.delete(fid);
      const res = { total, visible };
      memo.set(fid, res);
      return res;
    };
    for (const fo of allFolders || []) {
      const fid = Number(fo.id);
      const st = statsOf(fid);
      if (st.total > 0 && st.visible === 0) hiddenFolders.add(fid);
    }
    return hiddenFolders;
  }

  // --- Public Share Routes (/api/share/:code...) ---
  const pubShareMatch = path.match(/^\/api\/share\/([A-Za-z0-9_-]+)(?:\/(verify|download))?$/);
  if (pubShareMatch) {
    const code = pubShareMatch[1];
    const sub = pubShareMatch[2] || '';
    const share = await db
      .prepare(
        `SELECT s.*, f.original_name, f.saved_name, f.size, f.mime_type, f.channel_id, f.channel_type, f.storage_key, f.storage_meta,
                fo.name AS folder_name
         FROM shares s
         LEFT JOIN files f ON f.id = s.file_id
         LEFT JOIN folders fo ON fo.id = s.folder_id
         WHERE s.code = ?`
      )
      .bind(code)
      .first();

    const isFolderShare = Boolean(share && Number(share.folder_id || 0) > 0);
    if (!share || (isFolderShare ? !share.folder_name : !share.original_name)) {
      return jsonResponse({ ok: false, error: '分享链接不存在或已失效' }, 404);
    }
    if (isExpired(share.expires_at)) return jsonResponse({ ok: false, error: '分享链接已过期' }, 410);

    const requiresPassword = Boolean(share.password_hash);

    const resolveShareSubtreePath = async (targetFolderId, rootFolderId) => {
      const chain = [];
      let cur = Number(targetFolderId || 0);
      let guard = 0;
      while (cur > 0 && guard++ < 30) {
        const fo = await db.prepare('SELECT id, name, parent_id FROM folders WHERE id = ?').bind(cur).first();
        if (!fo) return null;
        chain.unshift({ id: Number(fo.id), name: fo.name });
        if (Number(fo.id) === Number(rootFolderId)) return chain;
        cur = fo.parent_id ? Number(fo.parent_id) : 0;
      }
      return null;
    };

    if (!sub && method === 'GET') {
      const st = url.searchParams.get('st') || '';
      const reqFolderIdRaw = url.searchParams.get('folder_id');
      const verified = st ? await verifyToken(st, sessionSecret(env)) : null;
      const unlocked = !requiresPassword || verified?.shareCode === code;
      const countView = !st && !reqFolderIdRaw;
      if (countView) {
        await db.prepare('UPDATE shares SET views = views + 1 WHERE id = ?').bind(share.id).run();
      }
      if (isFolderShare) {
        const rootFolderId = Number(share.folder_id);
        const currentFolderId = reqFolderIdRaw ? Number(reqFolderIdRaw) || rootFolderId : rootFolderId;
        const breadcrumbs = await resolveShareSubtreePath(currentFolderId, rootFolderId);
        if (!breadcrumbs) {
          return jsonResponse({ ok: false, error: '无权访问分享范围外的目录' }, 403);
        }
        let childFolders = [];
        let folderFiles = [];
        if (unlocked) {
          const { results: subFolders } = await db
            .prepare('SELECT id, name, parent_id, created_at FROM folders WHERE parent_id = ? ORDER BY name ASC')
            .bind(currentFolderId)
            .all();
          childFolders = (subFolders || []).map((fo) => ({
            id: Number(fo.id),
            name: fo.name,
            parent_id: fo.parent_id ? Number(fo.parent_id) : null,
            created_at: fo.created_at,
          }));
          const { results } = await db
            .prepare('SELECT id, original_name, size, mime_type, created_at FROM files WHERE folder_id = ? ORDER BY id DESC LIMIT 200')
            .bind(currentFolderId)
            .all();
          folderFiles = (results || []).map((f) => ({
            id: Number(f.id),
            original_name: f.original_name,
            size: Number(f.size),
            mime_type: f.mime_type,
            created_at: f.created_at,
          }));
        }
        return jsonResponse({
          ok: true,
          share: {
            code: share.code,
            type: 'folder',
            requires_password: requiresPassword,
            expires_at: share.expires_at,
            views: Number(share.views) + (countView ? 1 : 0),
            downloads: Number(share.downloads),
            created_at: share.created_at,
            folder: { id: rootFolderId, name: share.folder_name },
            current_folder_id: currentFolderId,
            breadcrumbs,
            folders: childFolders,
            files: folderFiles,
          },
        });
      }
      return jsonResponse({
        ok: true,
        share: {
          code: share.code,
          type: 'file',
          requires_password: requiresPassword,
          expires_at: share.expires_at,
          views: Number(share.views) + (countView ? 1 : 0),
          downloads: Number(share.downloads),
          created_at: share.created_at,
          file: {
            original_name: share.original_name,
            size: Number(share.size),
            mime_type: share.mime_type,
          },
        },
      });
    }

    if (sub === 'verify' && method === 'POST') {
      const body = await readJson(request);
      const pwd = String(body?.password || '');
      if (requiresPassword && !(await verifyPassword(pwd, share.password_hash))) {
        return jsonResponse({ ok: false, error: '提取密码错误' }, 403);
      }
      const shareToken = await signToken({ shareCode: code }, sessionSecret(env), 3600);
      return jsonResponse({ ok: true, share_token: shareToken });
    }

    if (sub === 'download' && method === 'GET') {
      if (requiresPassword) {
        const st = url.searchParams.get('st') || '';
        const pwd = url.searchParams.get('password') || '';
        const verified = st ? await verifyToken(st, sessionSecret(env)) : null;
        const okByToken = verified?.shareCode === code;
        const okByPwd = pwd ? await verifyPassword(pwd, share.password_hash) : false;
        if (!okByToken && !okByPwd) {
          return jsonResponse({ ok: false, error: '需要正确的提取密码' }, 403);
        }
      }

      let targetRow = share;
      if (isFolderShare) {
        const fid = Number(url.searchParams.get('file_id') || 0);
        if (fid <= 0) return jsonResponse({ ok: false, error: '缺少要下载的文件 ID' }, 400);
        const fRow = await db.prepare('SELECT * FROM files WHERE id = ?').bind(fid).first();
        if (!fRow || !fRow.folder_id) return jsonResponse({ ok: false, error: '该文件不在分享文件夹中' }, 404);
        const inShare = await resolveShareSubtreePath(Number(fRow.folder_id), Number(share.folder_id));
        if (!inShare) return jsonResponse({ ok: false, error: '该文件不在分享文件夹中' }, 404);
        targetRow = fRow;
      }

      const inline = url.searchParams.get('inline') === '1';
      if (!inline) {
        await db.prepare('UPDATE shares SET downloads = downloads + 1 WHERE id = ?').bind(share.id).run();
      }
      try {
        const channel = await resolveFileChannel(db, env, targetRow);
        const data = await downloadFromChannel({ env, channel, fileRow: targetRow, request });
        if (!data) return jsonResponse({ ok: false, error: '文件在存储渠道中不存在' }, 404);
        const headers = new Headers(data.headers || {});
        headers.set('Content-Type', targetRow.mime_type || data.mimeType || 'application/octet-stream');
        if (data.size || targetRow.size) headers.set('Content-Length', String(data.size || targetRow.size));
        headers.set('X-Content-Type-Options', 'nosniff');
        headers.set('Content-Disposition', buildContentDisposition(targetRow.original_name, targetRow.saved_name, inline));
        return new Response(data.body, { status: data.status || 200, headers });
      } catch (err) {
        return jsonResponse({ ok: false, error: err.message || '下载失败' }, 502);
      }
    }
  }

  // Internal/authenticated step continuation for background cloud copy tasks (resets subrequest quota)
  const copyStepMatch = path.match(/^\/api\/copy-tasks\/(\d+)\/step$/);
  if (copyStepMatch && method === 'POST') {
    const tid = Number(copyStepMatch[1]);
    const sig = request.headers.get('X-Copy-Step-Sig') || '';
    const expectedSig = await computeCopyStepSig(env, tid);
    let allowed = Boolean(sig && sig === expectedSig);
    if (!allowed) {
      const stepUser = await getCurrentUser(request, env);
      if (stepUser) {
        const row = await db.prepare('SELECT owner_id FROM copy_tasks WHERE id = ?').bind(tid).first();
        if (row && (stepUser.role === 'admin' || Number(row.owner_id) === stepUser.id)) allowed = true;
      }
    }
    if (!allowed) return jsonResponse({ ok: false, error: 'Unauthorized' }, 401);
    if (ctx && typeof ctx.waitUntil === 'function') {
      ctx.waitUntil(runCopyTaskStep({ db, env, taskId: tid, origin: url.origin, ctx }));
      return jsonResponse({ ok: true, scheduled: true });
    }
    const task = await runCopyTaskStep({ db, env, taskId: tid, origin: url.origin, ctx: null });
    return jsonResponse({ ok: true, task });
  }

  // --- Authenticated Routes Below ---
  const user = await getCurrentUser(request, env);
  if (!user) return jsonResponse({ ok: false, error: '请先登录' }, 401);

  // Profile (Personal Center)
  if (path === '/api/profile' && method === 'GET') {
    const myFiles = await db
      .prepare(
        `SELECT COUNT(*) AS cnt, COALESCE(SUM(f.size), 0) AS total_size
         FROM files f LEFT JOIN channels c ON c.id = f.channel_id
         WHERE f.owner_id = ? AND (c.id IS NULL OR c.enabled = 1)`
      )
      .bind(user.id)
      .first();
    const myShares = await db
      .prepare('SELECT COUNT(*) AS cnt FROM shares WHERE owner_id = ?')
      .bind(user.id)
      .first();
    return jsonResponse({
      ok: true,
      user,
      stats: {
        files: Number(myFiles?.cnt || 0),
        total_size: Number(myFiles?.total_size || 0),
        shares: Number(myShares?.cnt || 0),
      },
    });
  }

  if (path === '/api/profile' && method === 'PUT') {
    const body = await readJson(request);
    const nickname = String(body?.nickname ?? '').trim().slice(0, 40);
    await db.prepare('UPDATE users SET nickname = ? WHERE id = ?').bind(nickname, user.id).run();
    return jsonResponse({ ok: true, user: { ...user, nickname } });
  }

  if (path === '/api/profile/password' && method === 'PUT') {
    const body = await readJson(request);
    const currentPassword = String(body?.current_password || '');
    const newPassword = String(body?.new_password || '');
    if (!currentPassword || newPassword.length < 6) {
      return jsonResponse({ ok: false, error: '请输入当前密码，且新密码长度至少 6 位' }, 400);
    }
    const row = await db.prepare('SELECT password_hash FROM users WHERE id = ?').bind(user.id).first();
    if (!row || !(await verifyPassword(currentPassword, row.password_hash))) {
      return jsonResponse({ ok: false, error: '当前密码不正确' }, 400);
    }
    const nextHash = await hashPassword(newPassword);
    await db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').bind(nextHash, user.id).run();
    return jsonResponse({ ok: true });
  }

  // First-time email binding (no verification code required)
  if (path === '/api/profile/email/bind' && method === 'POST') {
    const body = await readJson(request);
    const email = String(body?.email || '').trim().toLowerCase();
    if (!isValidEmail(email)) return jsonResponse({ ok: false, error: '请输入有效的邮箱地址' }, 400);
    const cur = await db.prepare('SELECT email FROM users WHERE id = ?').bind(user.id).first();
    if (cur?.email) {
      return jsonResponse({ ok: false, error: '您已绑定邮箱，修改邮箱需先验证旧邮箱验证码' }, 400);
    }
    const dup = await db.prepare('SELECT id FROM users WHERE LOWER(email) = ? AND id != ?').bind(email, user.id).first();
    if (dup) return jsonResponse({ ok: false, error: '该邮箱已被其他账号绑定' }, 409);
    await db.prepare('UPDATE users SET email = ? WHERE id = ?').bind(email, user.id).run();
    return jsonResponse({ ok: true, user: { ...user, email } });
  }

  // Send verification code to OLD email before changing email
  if (path === '/api/profile/email/send-code' && method === 'POST') {
    const cur = await db.prepare('SELECT username, email FROM users WHERE id = ?').bind(user.id).first();
    if (!cur?.email) return jsonResponse({ ok: false, error: '您尚未绑定邮箱，可直接绑定无需验证码' }, 400);
    const waitSec = await getSendCooldownSeconds(user.id, 'change_email');
    if (waitSec > 0) return jsonResponse({ ok: false, error: `发送过于频繁，请 ${waitSec} 秒后再试` }, 429);
    const code = generateNumericCode(6);
    const siteTitle = await getSetting(db, 'site_title', env.SITE_TITLE || 'Cloudflare-File 私有云盘');
    try {
      await sendMail({
        db,
        env,
        to: cur.email,
        subject: `[${siteTitle}] 更改绑定邮箱验证码`,
        html: `<p>您好，<strong>${cur.username}</strong>：</p><p>您正在申请更改绑定邮箱，旧邮箱验证码为：</p><p style="font-size:26px;font-weight:700;letter-spacing:4px;color:#4f46e5">${code}</p><p>验证码 15 分钟内有效，如非本人操作请忽略此邮件。</p>`,
      });
    } catch (err) {
      return jsonResponse({ ok: false, error: err.message || '验证码发送失败' }, 502);
    }
    await db
      .prepare('INSERT INTO email_tokens (user_id, purpose, email, code, expires_at, used, attempts, created_at) VALUES (?, ?, ?, ?, ?, 0, 0, ?)')
      .bind(user.id, 'change_email', cur.email, code, futureIso(15 * 60 * 1000), nowIso())
      .run();
    return jsonResponse({ ok: true, masked_email: maskEmail(cur.email) });
  }

  // Change email after verifying old-email code
  if (path === '/api/profile/email/change' && method === 'POST') {
    const body = await readJson(request);
    const code = String(body?.code || '').trim();
    const newEmail = String(body?.new_email || '').trim().toLowerCase();
    if (!code) return jsonResponse({ ok: false, error: '请输入旧邮箱收到的验证码' }, 400);
    if (!isValidEmail(newEmail)) return jsonResponse({ ok: false, error: '请输入有效的新邮箱地址' }, 400);
    const cur = await db.prepare('SELECT email FROM users WHERE id = ?').bind(user.id).first();
    if (!cur?.email) return jsonResponse({ ok: false, error: '您尚未绑定邮箱' }, 400);
    if (cur.email.toLowerCase() === newEmail) {
      return jsonResponse({ ok: false, error: '新邮箱不能与当前邮箱相同' }, 400);
    }
    const dup = await db.prepare('SELECT id FROM users WHERE LOWER(email) = ? AND id != ?').bind(newEmail, user.id).first();
    if (dup) return jsonResponse({ ok: false, error: '该邮箱已被其他账号绑定' }, 409);

    const tok = await db
      .prepare("SELECT * FROM email_tokens WHERE user_id = ? AND purpose = 'change_email' AND email = ? AND used = 0 ORDER BY id DESC LIMIT 1")
      .bind(user.id, cur.email)
      .first();
    if (!tok || isExpired(tok.expires_at)) {
      return jsonResponse({ ok: false, error: '旧邮箱验证码不存在或已过期，请重新发送' }, 400);
    }
    if (Number(tok.attempts || 0) >= 5) {
      return jsonResponse({ ok: false, error: '验证码尝试次数过多，请重新发送' }, 429);
    }
    if (!timingSafeEqual(code, String(tok.code))) {
      await db.prepare('UPDATE email_tokens SET attempts = attempts + 1 WHERE id = ?').bind(tok.id).run();
      return jsonResponse({ ok: false, error: '旧邮箱验证码错误' }, 400);
    }
    await db.prepare('UPDATE email_tokens SET used = 1 WHERE id = ?').bind(tok.id).run();
    await db.prepare('UPDATE users SET email = ? WHERE id = ?').bind(newEmail, user.id).run();
    return jsonResponse({ ok: true, user: { ...user, email: newEmail } });
  }

  // Folders
  if (path === '/api/folders/all' && method === 'GET') {
    const hiddenIds = await getHiddenChannelIds();
    const hiddenFolderIds = await getHiddenFolderIds(hiddenIds);
    const { results } = await db
      .prepare('SELECT id, name, parent_id FROM folders ORDER BY name ASC')
      .all();
    return jsonResponse({
      ok: true,
      folders: (results || [])
        .filter((f) => !hiddenFolderIds.has(Number(f.id)))
        .map((f) => ({
          id: Number(f.id),
          name: f.name,
          parent_id: f.parent_id ? Number(f.parent_id) : null,
        })),
    });
  }

  if (path === '/api/folders' && method === 'POST') {
    const body = await readJson(request);
    const name = String(body?.name || '').trim().slice(0, 120);
    if (!name || name.includes('/') || name.includes('\\')) {
      return jsonResponse({ ok: false, error: '文件夹名称不合法' }, 400);
    }
    const parentId = body?.parent_id ? Number(body.parent_id) || null : null;
    const syncInfo = parentId ? await resolveSyncedFolderInfo(db, parentId) : null;
    const hasExplicitChannel = body && Object.prototype.hasOwnProperty.call(body, 'channel_id');
    const targetChannelId = hasExplicitChannel
      ? (body.channel_id ? Number(body.channel_id) || null : null)
      : (syncInfo?.channelId || null);
    const isSynced = Boolean(targetChannelId);
    const res = await db
      .prepare('INSERT INTO folders (name, parent_id, owner_id, imported, channel_id, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(name, parentId, user.id, isSynced ? 1 : 0, targetChannelId, nowIso())
      .run();
    const newId = Number(res.meta?.last_row_id || 0);
    if (isSynced) {
      try {
        const chRow = await db.prepare('SELECT * FROM channels WHERE id = ?').bind(targetChannelId).first();
        if (chRow) {
          const channel = parseChannelRow(chRow);
          const relParts = syncInfo && syncInfo.channelId === targetChannelId ? [...syncInfo.relParts, name] : [name];
          await createFolderInChannel({ env, channel, relParts });
        }
      } catch {}
    }
    return jsonResponse({ ok: true, id: newId, name, parent_id: parentId, channel_id: targetChannelId }, 201);
  }

  const folderCopyMatch = path.match(/^\/api\/folders\/(\d+)\/copy$/);
  if (folderCopyMatch && method === 'POST') {
    const srcFolderId = Number(folderCopyMatch[1]);
    const srcFolder = await db.prepare('SELECT * FROM folders WHERE id = ?').bind(srcFolderId).first();
    if (!srcFolder) return jsonResponse({ ok: false, error: '源文件夹不存在' }, 404);

    const body = await readJson(request);
    const targetChannelId = body?.channel_id ? Number(body.channel_id) : null;
    const targetParentId =
      body && Object.prototype.hasOwnProperty.call(body, 'parent_id')
        ? (body.parent_id ? Number(body.parent_id) || null : null)
        : (srcFolder.parent_id ? Number(srcFolder.parent_id) : null);

    // Prevent copying a folder into itself or one of its descendants
    if (targetParentId) {
      let cur = targetParentId;
      let guard = 0;
      while (cur && guard++ < 30) {
        if (cur === srcFolderId) {
          return jsonResponse({ ok: false, error: '不能将文件夹复制到自身或其子目录中' }, 400);
        }
        const row = await db.prepare('SELECT parent_id FROM folders WHERE id = ?').bind(cur).first();
        cur = row?.parent_id ? Number(row.parent_id) : null;
      }
    }

    let targetChannel;
    try {
      targetChannel = await resolveUploadChannel(db, env, targetChannelId);
    } catch (err) {
      return jsonResponse({ ok: false, error: err.message }, 400);
    }

    const sameParent = (targetParentId || null) === (srcFolder.parent_id ? Number(srcFolder.parent_id) : null);
    const rootCopyName = sameParent ? `${srcFolder.name} (副本)` : srcFolder.name;
    let copiedFolders = 0;
    let copiedFiles = 0;
    const failed = [];
    const largeFiles = [];
    const CHUNKED_TARGETS = new Set(['r2', 's3', 'oss', 'cos', 'obs', 'b2', 'minio', 'onedrive', 'gdrive', 'gdrive_shared']);

    const cloneRecursive = async (folderId, destParentId, overrideName = null) => {
      const folder = await db.prepare('SELECT * FROM folders WHERE id = ?').bind(folderId).first();
      if (!folder) return;
      const ins = await db
        .prepare('INSERT INTO folders (name, parent_id, owner_id, created_at) VALUES (?, ?, ?, ?)')
        .bind(overrideName || folder.name, destParentId, user.id, nowIso())
        .run();
      const newFolderId = Number(ins.meta?.last_row_id || 0);
      copiedFolders++;

      const { results: files } = await db.prepare('SELECT * FROM files WHERE folder_id = ? ORDER BY id ASC').bind(folderId).all();
      for (const fi of files || []) {
        if (Number(fi.size || 0) > 20 * 1024 * 1024 && CHUNKED_TARGETS.has(targetChannel.type)) {
          largeFiles.push({
            id: Number(fi.id),
            original_name: fi.original_name,
            size: Number(fi.size),
            mime_type: fi.mime_type,
            target_folder_id: newFolderId,
          });
          continue;
        }
        try {
          await copySingleFileToChannel({ db, env, user, fileRow: fi, targetChannel, targetFolderId: newFolderId });
          copiedFiles++;
        } catch (err) {
          failed.push({ id: Number(fi.id), name: fi.original_name, error: err.message || '复制失败' });
        }
      }

      const { results: children } = await db.prepare('SELECT id FROM folders WHERE parent_id = ? ORDER BY id ASC').bind(folderId).all();
      for (const ch of children || []) {
        await cloneRecursive(Number(ch.id), newFolderId);
      }
    };

    await cloneRecursive(srcFolderId, targetParentId, rootCopyName);
    return jsonResponse({
      ok: true,
      copied_folders: copiedFolders,
      copied_files: copiedFiles,
      large_files: largeFiles,
      failed,
      target_channel: { id: targetChannel.id, name: targetChannel.name, type: targetChannel.type },
    });
  }

  const folderDownloadMatch = path.match(/^\/api\/folders\/(\d+)\/download$/);
  if (folderDownloadMatch && method === 'GET') {
    const id = Number(folderDownloadMatch[1]);
    const folder = await db.prepare('SELECT * FROM folders WHERE id = ?').bind(id).first();
    if (!folder) return jsonResponse({ ok: false, error: '文件夹不存在' }, 404);
    if (user.role !== 'admin' && folder.owner_id && Number(folder.owner_id) !== user.id) {
      return jsonResponse({ ok: false, error: '无权下载此文件夹' }, 403);
    }
    return buildZipDownloadResponse({ db, env, user, folderIds: [id], fileIds: [], zipName: `${folder.name}.zip` });
  }

  if (path === '/api/copy-tasks' && method === 'GET') {
    const query =
      user.role === 'admin'
        ? 'SELECT * FROM copy_tasks ORDER BY id DESC LIMIT 50'
        : 'SELECT * FROM copy_tasks WHERE owner_id = ? ORDER BY id DESC LIMIT 50';
    const stmt = user.role === 'admin' ? db.prepare(query) : db.prepare(query).bind(user.id);
    const { results } = await stmt.all();
    const nowMs = Date.now();
    const tasks = (results || []).map((t) => {
      let lockUntil = 0;
      try { lockUntil = Number(JSON.parse(t.plan_json || '{}').lockUntil || 0); } catch {}
      const { plan_json: _omit, ...rest } = t;
      return { ...rest, step_ready: t.status === 'running' && (!lockUntil || nowMs >= lockUntil) };
    });
    return jsonResponse({ ok: true, tasks });
  }

  if (path === '/api/copy-tasks' && method === 'DELETE') {
    if (url.searchParams.get('clear') === 'finished') {
      if (user.role === 'admin') {
        await db.prepare("DELETE FROM copy_tasks WHERE status != 'running'").run();
      } else {
        await db.prepare("DELETE FROM copy_tasks WHERE owner_id = ? AND status != 'running'").bind(user.id).run();
      }
      return jsonResponse({ ok: true });
    }
    return jsonResponse({ ok: false, error: 'Unsupported delete query' }, 400);
  }

  const copyTaskItemMatch = path.match(/^\/api\/copy-tasks\/(\d+)$/);
  if (copyTaskItemMatch && method === 'PATCH') {
    const tid = Number(copyTaskItemMatch[1]);
    const row = await db.prepare('SELECT * FROM copy_tasks WHERE id = ?').bind(tid).first();
    if (!row) return jsonResponse({ ok: false, error: '任务不存在' }, 404);
    if (user.role !== 'admin' && Number(row.owner_id) !== user.id) {
      return jsonResponse({ ok: false, error: '无权操作此任务' }, 403);
    }
    const body = await readJson(request);
    const action = String(body?.action || '').toLowerCase();
    let plan = {};
    try { plan = JSON.parse(row.plan_json || '{}'); } catch {}
    plan.lockUntil = 0;
    if (action === 'pause') {
      if (row.status !== 'running') return jsonResponse({ ok: true, task: row });
      await db
        .prepare("UPDATE copy_tasks SET status = 'paused', plan_json = ?, updated_at = ? WHERE id = ?")
        .bind(JSON.stringify(plan), nowIso(), tid)
        .run();
      const updated = await db.prepare('SELECT * FROM copy_tasks WHERE id = ?').bind(tid).first();
      return jsonResponse({ ok: true, task: updated });
    }
    if (action === 'resume') {
      if (row.status !== 'paused' && row.status !== 'running') {
        return jsonResponse({ ok: false, error: '该任务已结束，无法继续' }, 400);
      }
      await db
        .prepare("UPDATE copy_tasks SET status = 'running', plan_json = ?, updated_at = ? WHERE id = ?")
        .bind(JSON.stringify(plan), nowIso(), tid)
        .run();
      if (ctx && typeof ctx.waitUntil === 'function') {
        ctx.waitUntil(runCopyTaskStep({ db, env, taskId: tid, origin: url.origin, ctx }));
      } else {
        await runCopyTaskStep({ db, env, taskId: tid, origin: url.origin, ctx: null });
      }
      const updated = await db.prepare('SELECT * FROM copy_tasks WHERE id = ?').bind(tid).first();
      return jsonResponse({ ok: true, task: updated });
    }
    return jsonResponse({ ok: false, error: 'Invalid action (use pause or resume)' }, 400);
  }

  if (copyTaskItemMatch && method === 'DELETE') {
    const tid = Number(copyTaskItemMatch[1]);
    const row = await db.prepare('SELECT * FROM copy_tasks WHERE id = ?').bind(tid).first();
    if (!row) return jsonResponse({ ok: false, error: '任务不存在' }, 404);
    if (user.role !== 'admin' && Number(row.owner_id) !== user.id) {
      return jsonResponse({ ok: false, error: '无权删除此任务' }, 403);
    }
    try {
      const plan = JSON.parse(row.plan_json || '{}');
      const mp = plan?.mp;
      if (mp && mp.uploadId) {
        const ch = await resolveUploadChannel(db, env, row.target_channel_id ? Number(row.target_channel_id) : null).catch(() => null);
        if (ch?.type === 'r2' && env.R2_BUCKET?.resumeMultipartUpload) {
          await env.R2_BUCKET.resumeMultipartUpload(mp.storageKey, mp.uploadId).abort().catch(() => {});
        } else if (ch?.type === 'onedrive') {
          await abortOneDriveSession({ uploadUrl: mp.uploadId }).catch(() => {});
        } else if (ch?.type === 'gdrive' || ch?.type === 'gdrive_shared') {
          await abortGDriveSession({ uploadUrl: mp.uploadId }).catch(() => {});
        } else if (ch) {
          await abortS3Multipart({ channel: ch, storageKey: mp.storageKey, uploadId: mp.uploadId }).catch(() => {});
        }
      }
    } catch {}
    await db.prepare('DELETE FROM copy_tasks WHERE id = ?').bind(tid).run();
    return jsonResponse({ ok: true });
  }

  if (path === '/api/copy-tasks' && method === 'POST') {
    const body = await readJson(request);
    const fileIds = (Array.isArray(body?.file_ids) ? body.file_ids : []).map(Number).filter((n) => n > 0);
    const folderIds = (Array.isArray(body?.folder_ids) ? body.folder_ids : []).map(Number).filter((n) => n > 0);
    if (!fileIds.length && !folderIds.length) {
      return jsonResponse({ ok: false, error: '请选择要复制的文件或文件夹' }, 400);
    }
    const targetFolderId = body?.folder_id ? Number(body.folder_id) || null : null;
    if (targetFolderId) {
      const tf = await db.prepare('SELECT id FROM folders WHERE id = ?').bind(targetFolderId).first();
      if (!tf) return jsonResponse({ ok: false, error: '目标目录不存在' }, 404);
    }
    let targetChannel;
    try {
      targetChannel = await resolveUploadChannel(db, env, body?.channel_id ? Number(body.channel_id) : null);
    } catch (err) {
      return jsonResponse({ ok: false, error: err.message }, 400);
    }

    const planFolders = [];
    const planFiles = [];
    const expandFolder = async (srcFid, parentRef) => {
      const fo = await db.prepare('SELECT * FROM folders WHERE id = ?').bind(srcFid).first();
      if (!fo) return;
      if (user.role !== 'admin' && fo.owner_id && Number(fo.owner_id) !== user.id) return;
      const idx = planFolders.length;
      planFolders.push({ srcId: Number(fo.id), name: fo.name, parentRef, createdId: null });
      const { results: subFiles } = await db.prepare('SELECT * FROM files WHERE folder_id = ? ORDER BY id ASC').bind(srcFid).all();
      for (const sf of subFiles || []) planFiles.push({ fileRow: sf, folderIdx: idx });
      const { results: children } = await db.prepare('SELECT id FROM folders WHERE parent_id = ? ORDER BY id ASC').bind(srcFid).all();
      for (const ch of children || []) await expandFolder(Number(ch.id), idx);
    };
    for (const did of folderIds) await expandFolder(did, -1);
    for (const fid of fileIds) {
      const f = await db.prepare('SELECT * FROM files WHERE id = ?').bind(fid).first();
      if (!f) continue;
      if (user.role !== 'admin' && f.owner_id && Number(f.owner_id) !== user.id) continue;
      planFiles.push({ fileRow: f, folderIdx: -1 });
    }

    // Create destination folders immediately in D1 (0 external subrequests)
    for (const pf of planFolders) {
      const parentId = pf.parentRef >= 0 ? planFolders[pf.parentRef].createdId : targetFolderId;
      const r = await db
        .prepare('INSERT INTO folders (name, parent_id, owner_id, created_at) VALUES (?, ?, ?, ?)')
        .bind(pf.name, parentId, user.id, nowIso())
        .run();
      pf.createdId = Number(r.meta?.last_row_id || 0);
    }

    const moveSource = Boolean(body?.move_source);
    const filePlan = planFiles.map(({ fileRow, folderIdx }) => ({
      fileId: Number(fileRow.id),
      destFolderId: folderIdx >= 0 ? planFolders[folderIdx].createdId : targetFolderId,
    }));
    const srcFolderIds = planFolders.map((pf) => pf.srcId);
    const initDone = !filePlan.length && planFolders.length ? planFolders.length : 0;
    const initStatus = !filePlan.length ? 'done' : 'running';
    if (!filePlan.length && moveSource && srcFolderIds.length) {
      for (const oldFid of [...srcFolderIds].reverse()) {
        await db.prepare('DELETE FROM folders WHERE id = ?').bind(oldFid).run();
      }
    }
    const planJson = filePlan.length ? JSON.stringify({ files: filePlan, idx: 0, mp: null, moveSource, srcFolderIds }) : '';

    const totalItems = Math.max(1, filePlan.length || planFolders.length);
    const title = String(body?.title || '').trim() || (
      planFiles.length === 1 && !planFolders.length
        ? planFiles[0].fileRow.original_name
        : (planFolders.length === 1 && !fileIds.length ? `文件夹：${planFolders[0].name}` : `批量复制 (${folderIds.length + fileIds.length} 项)`)
    );
    const now = nowIso();
    const ins = await db
      .prepare(
        `INSERT INTO copy_tasks (owner_id, title, target_channel_id, target_channel_name, target_folder_id, status, total_items, done_items, failed_items, current_item, error_msg, plan_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, '', '', ?, ?, ?)`
      )
      .bind(user.id, title, targetChannel.id, targetChannel.name, targetFolderId, initStatus, totalItems, initDone, planJson, now, now)
      .run();
    const taskId = Number(ins.meta?.last_row_id || 0);

    if (filePlan.length) {
      if (ctx && typeof ctx.waitUntil === 'function') {
        ctx.waitUntil(runCopyTaskStep({ db, env, taskId, origin: url.origin, ctx }));
      } else {
        await runCopyTaskStep({ db, env, taskId, origin: url.origin, ctx: null });
      }
    }
    const task = await db.prepare('SELECT * FROM copy_tasks WHERE id = ?').bind(taskId).first();
    return jsonResponse({ ok: true, task });
  }

  if (path === '/api/download-zip' && method === 'GET') {
    const parseIds = (s) => String(s || '').split(',').map(Number).filter((n) => Number.isInteger(n) && n > 0);
    const folderIds = parseIds(url.searchParams.get('folders'));
    const fileIds = parseIds(url.searchParams.get('files'));
    if (!folderIds.length && !fileIds.length) {
      return jsonResponse({ ok: false, error: '请选择要下载的文件或文件夹' }, 400);
    }
    const rawName = String(url.searchParams.get('name') || '').trim().replace(/\.zip$/i, '');
    const zipBase = safeBaseName(rawName || '根目录') || '根目录';
    const zipName = `${zipBase}.zip`;
    return buildZipDownloadResponse({ db, env, user, folderIds, fileIds, zipName });
  }

  const folderItemMatch = path.match(/^\/api\/folders\/(\d+)$/);
  if (folderItemMatch && method === 'PATCH') {
    const id = Number(folderItemMatch[1]);
    const folder = await db.prepare('SELECT * FROM folders WHERE id = ?').bind(id).first();
    if (!folder) return jsonResponse({ ok: false, error: '文件夹不存在' }, 404);
    if (user.role !== 'admin' && folder.owner_id && Number(folder.owner_id) !== user.id) {
      return jsonResponse({ ok: false, error: '无权修改此文件夹' }, 403);
    }
    const body = await readJson(request);
    let nextName = folder.name;
    if (body && typeof body.name === 'string') {
      const candidate = body.name.trim().slice(0, 120);
      if (!candidate || candidate.includes('/') || candidate.includes('\\')) {
        return jsonResponse({ ok: false, error: '文件夹名称不合法' }, 400);
      }
      nextName = candidate;
    }
    let nextParentId = folder.parent_id ? Number(folder.parent_id) : null;
    if (body && Object.prototype.hasOwnProperty.call(body, 'parent_id')) {
      nextParentId = body.parent_id ? Number(body.parent_id) || null : null;
      if (nextParentId) {
        const target = await db.prepare('SELECT id FROM folders WHERE id = ?').bind(nextParentId).first();
        if (!target) return jsonResponse({ ok: false, error: '目标文件夹不存在' }, 404);
        let cur = nextParentId;
        let guard = 0;
        while (cur && guard++ < 30) {
          if (cur === id) {
            return jsonResponse({ ok: false, error: '不能将文件夹移动到自身或其子目录中' }, 400);
          }
          const pRow = await db.prepare('SELECT parent_id FROM folders WHERE id = ?').bind(cur).first();
          cur = pRow?.parent_id ? Number(pRow.parent_id) : null;
        }
      }
    }
    const oldParentId = folder.parent_id ? Number(folder.parent_id) : null;
    const oldParentRel = oldParentId ? await getSyncedRelParts(db, oldParentId) : [];
    const oldRel = [...oldParentRel, folder.name];
    const oldFullChain = [];
    {
      let c = oldParentId, g = 0;
      while (c && g++ < 30) {
        const pf = await db.prepare('SELECT id, name, parent_id FROM folders WHERE id = ?').bind(c).first();
        if (!pf) break;
        oldFullChain.unshift(pf.name);
        c = pf.parent_id ? Number(pf.parent_id) : null;
      }
      oldFullChain.push(folder.name);
    }

    await db.prepare('UPDATE folders SET name = ?, parent_id = ? WHERE id = ?').bind(nextName, nextParentId, id).run();
    if (nextName !== folder.name || nextParentId !== oldParentId) {
      const { results: allFolders } = await db.prepare('SELECT id, name, parent_id, imported, channel_id FROM folders').all();
      const folderById = new Map();
      const childrenByParent = new Map();
      for (const fo of allFolders || []) {
        const fidNum = Number(fo.id);
        folderById.set(fidNum, { ...fo, id: fidNum, parent_id: fo.parent_id ? Number(fo.parent_id) : null });
        const pid = fo.parent_id ? Number(fo.parent_id) : 0;
        if (!childrenByParent.has(pid)) childrenByParent.set(pid, []);
        childrenByParent.get(pid).push(fidNum);
      }
      const subIds = [];
      const seen = new Set([id]);
      const q = [id];
      while (q.length) {
        const cur = q.shift();
        subIds.push(cur);
        for (const ch of childrenByParent.get(cur) || []) {
          if (!seen.has(ch)) { seen.add(ch); q.push(ch); }
        }
      }
      // Always preserve the moved folder's own name (never collapse to remote root [] when moving to root)
      const parentRel = nextParentId ? await getSyncedRelParts(db, nextParentId) : [];
      const baseRel = [...parentRel, nextName];
      const relForSub = (fid) => {
        const suffix = [];
        let cur = fid;
        let g = 0;
        while (cur && cur !== id && g++ < 30) {
          const fo = folderById.get(cur);
          if (!fo) break;
          suffix.unshift(fo.name);
          cur = fo.parent_id;
        }
        return [...baseRel, ...suffix];
      };

      const folderChanId = folder.channel_id ? Number(folder.channel_id) : null;
      // Collect candidate channels and try native folder move first (moves the folder itself in 1 call!)
      const chanMap = new Map();
      if (folderChanId) {
        const chRow = await db.prepare('SELECT * FROM channels WHERE id = ?').bind(folderChanId).first();
        if (chRow) chanMap.set(folderChanId, parseChannelRow(chRow));
      }
      const subFilesByFid = new Map();
      for (const fid of subIds) {
        const { results: subFiles } = folderChanId
          ? await db.prepare('SELECT * FROM files WHERE folder_id = ? AND (imported = 1 OR channel_id = ?)').bind(fid, folderChanId).all()
          : await db.prepare('SELECT * FROM files WHERE folder_id = ? AND imported = 1').bind(fid).all();
        subFilesByFid.set(fid, subFiles || []);
        for (const fr of subFiles || []) {
          if (fr.channel_id && !chanMap.has(Number(fr.channel_id))) {
            const ch = await resolveFileChannel(db, env, fr).catch(() => null);
            if (ch?.id) chanMap.set(Number(ch.id), ch);
          }
        }
      }

      const nativelyMovedChans = new Set();
      let movedAnySynced = false;
      for (const [cid, channel] of chanMap.entries()) {
        let movedFolder = await moveFolderInChannel({ env, channel, oldRelParts: oldRel, newRelParts: baseRel }).catch(() => null);
        if (!movedFolder && oldFullChain.join('/') !== oldRel.join('/')) {
          movedFolder = await moveFolderInChannel({ env, channel, oldRelParts: oldFullChain, newRelParts: baseRel }).catch(() => null);
        }
        if (movedFolder?.ok) {
          nativelyMovedChans.add(cid);
          movedAnySynced = true;
          if (movedFolder.oldPrefix && movedFolder.newPrefix) {
            const oldPfx = `${movedFolder.oldPrefix}/`;
            const newPfx = `${movedFolder.newPrefix}/`;
            for (const fid of subIds) {
              for (const fr of subFilesByFid.get(fid) || []) {
                if (Number(fr.channel_id || 0) === cid && String(fr.storage_key || '').startsWith(oldPfx)) {
                  const nextKey = newPfx + String(fr.storage_key).slice(oldPfx.length);
                  await db.prepare('UPDATE files SET storage_key = ?, imported = 1 WHERE id = ?').bind(nextKey, fr.id).run();
                }
              }
            }
          }
        }
      }

      // Fallback per-file move for channels without native moveFolder (e.g. OpenList/Baidu/WebDAV/Yandex)
      for (const fid of subIds) {
        const targetRelParts = relForSub(fid);
        const subFiles = subFilesByFid.get(fid) || [];
        const createdChans = new Set();
        for (const fileRow of subFiles) {
          try {
            const channel = await resolveFileChannel(db, env, fileRow);
            if (channel?.id && nativelyMovedChans.has(Number(channel.id))) continue;
            if (!createdChans.has(channel.id)) {
              createdChans.add(channel.id);
              await createFolderInChannel({ env, channel, relParts: targetRelParts }).catch(() => {});
            }
            const moved = await moveFileInChannel({ env, channel, fileRow, targetRelParts });
            if (moved) {
              movedAnySynced = true;
              await db
                .prepare('UPDATE files SET storage_key = ?, storage_meta = ?, imported = 1 WHERE id = ?')
                .bind(moved.storageKey || fileRow.storage_key, JSON.stringify(moved.meta || {}), fileRow.id)
                .run();
            }
          } catch {}
        }
        if (!subFiles.length && folderChanId && !nativelyMovedChans.has(folderChanId)) {
          const ch = chanMap.get(folderChanId);
          if (ch) await createFolderInChannel({ env, channel: ch, relParts: targetRelParts }).catch(() => {});
        }
      }
      if (movedAnySynced && Number(folder.imported || 0) !== 1) {
        await db.prepare('UPDATE folders SET imported = 1 WHERE id = ?').bind(id).run();
      }
    }
    return jsonResponse({ ok: true, folder: { id, name: nextName, parent_id: nextParentId } });
  }

  if (folderItemMatch && method === 'DELETE') {
    const id = Number(folderItemMatch[1]);
    const folder = await db.prepare('SELECT * FROM folders WHERE id = ?').bind(id).first();
    if (!folder) return jsonResponse({ ok: false, error: '文件夹不存在' }, 404);
    if (user.role !== 'admin' && Number(folder.owner_id) !== user.id) {
      return jsonResponse({ ok: false, error: '无权删除此文件夹' }, 403);
    }

    // Collect the target folder and all descendant subfolders
    const { results: allFolders } = await db.prepare('SELECT id, parent_id FROM folders').all();
    const childrenByParent = new Map();
    for (const fo of allFolders || []) {
      const pid = fo.parent_id ? Number(fo.parent_id) : 0;
      if (!childrenByParent.has(pid)) childrenByParent.set(pid, []);
      childrenByParent.get(pid).push(Number(fo.id));
    }
    const folderIds = [];
    const seen = new Set([id]);
    const queue = [id];
    while (queue.length) {
      const cur = queue.shift();
      folderIds.push(cur);
      for (const ch of childrenByParent.get(cur) || []) {
        if (!seen.has(ch)) {
          seen.add(ch);
          queue.push(ch);
        }
      }
    }

    let deletedFiles = 0;
    for (const fid of folderIds) {
      const { results: filesInFolder } = await db.prepare('SELECT * FROM files WHERE folder_id = ?').bind(fid).all();
      for (const fileRow of filesInFolder || []) {
        try {
          const channel = await resolveFileChannel(db, env, fileRow);
          await removeFromChannel({ env, channel, fileRow });
        } catch {
          // Ignore remote deletion error so DB metadata can still be cleaned up
        }
        await db.prepare('DELETE FROM shares WHERE file_id = ?').bind(Number(fileRow.id)).run();
        await db.prepare('DELETE FROM files WHERE id = ?').bind(Number(fileRow.id)).run();
        deletedFiles++;
      }
    }

    for (let i = folderIds.length - 1; i >= 0; i--) {
      const fid = folderIds[i];
      await db.prepare('DELETE FROM shares WHERE folder_id = ?').bind(fid).run();
      await db.prepare('DELETE FROM folders WHERE id = ?').bind(fid).run();
    }
    return jsonResponse({ ok: true, deleted_folders: folderIds.length, deleted_files: deletedFiles });
  }

  // List files & folders
  if (path === '/api/files' && method === 'GET') {
    const folderIdRaw = url.searchParams.get('folder_id');
    const folderId = folderIdRaw ? Number(folderIdRaw) || null : null;
    const q = String(url.searchParams.get('q') || '').trim();
    const hiddenIds = await getHiddenChannelIds();
    const hideSql = hiddenIds.size ? ` AND (f.channel_id IS NULL OR f.channel_id NOT IN (${[...hiddenIds].join(',')}))` : '';

    let foldersRes;
    let filesRes;
    if (q) {
      const like = `%${q}%`;
      foldersRes = await db
        .prepare(
          `SELECT fo.id, fo.name, fo.parent_id, fo.channel_id, fo.created_at, c.name AS channel_name, c.type AS channel_type
           FROM folders fo LEFT JOIN channels c ON c.id = fo.channel_id
           WHERE fo.name LIKE ? ORDER BY fo.name ASC`
        )
        .bind(like)
        .all();
      filesRes = await db
        .prepare(
          `SELECT f.id, f.original_name, f.saved_name, f.size, f.mime_type, f.folder_id, f.owner_id,
                  f.channel_id, f.channel_type, f.direct_enabled, f.created_at, c.name AS channel_name
           FROM files f LEFT JOIN channels c ON c.id = f.channel_id
           WHERE f.original_name LIKE ?${hideSql} ORDER BY f.id DESC LIMIT 5000`
        )
        .bind(like)
        .all();
    } else if (folderId) {
      foldersRes = await db
        .prepare(
          `SELECT fo.id, fo.name, fo.parent_id, fo.channel_id, fo.created_at, c.name AS channel_name, c.type AS channel_type
           FROM folders fo LEFT JOIN channels c ON c.id = fo.channel_id
           WHERE fo.parent_id = ? ORDER BY fo.name ASC`
        )
        .bind(folderId)
        .all();
      filesRes = await db
        .prepare(
          `SELECT f.id, f.original_name, f.saved_name, f.size, f.mime_type, f.folder_id, f.owner_id,
                  f.channel_id, f.channel_type, f.direct_enabled, f.created_at, c.name AS channel_name
           FROM files f LEFT JOIN channels c ON c.id = f.channel_id
           WHERE f.folder_id = ?${hideSql} ORDER BY f.id DESC LIMIT 5000`
        )
        .bind(folderId)
        .all();
    } else {
      foldersRes = await db
        .prepare(
          `SELECT fo.id, fo.name, fo.parent_id, fo.channel_id, fo.created_at, c.name AS channel_name, c.type AS channel_type
           FROM folders fo LEFT JOIN channels c ON c.id = fo.channel_id
           WHERE fo.parent_id IS NULL ORDER BY fo.name ASC`
        )
        .all();
      filesRes = await db
        .prepare(
          `SELECT f.id, f.original_name, f.saved_name, f.size, f.mime_type, f.folder_id, f.owner_id,
                  f.channel_id, f.channel_type, f.direct_enabled, f.created_at, c.name AS channel_name
           FROM files f LEFT JOIN channels c ON c.id = f.channel_id
           WHERE f.folder_id IS NULL${hideSql} ORDER BY f.id DESC LIMIT 5000`
        )
        .bind()
        .all();
    }

    const hiddenFolderIds = await getHiddenFolderIds(hiddenIds);
    const breadcrumbs = await getFolderBreadcrumbs(db, folderId);
    const curSync = folderId ? await resolveSyncedFolderInfo(db, folderId) : null;
    const curSyncChan = curSync?.channelId
      ? await db.prepare('SELECT id, name, type FROM channels WHERE id = ?').bind(curSync.channelId).first()
      : null;
    const visibleFolders = [];
    for (const rawFo of foldersRes.results || []) {
      const fid = Number(rawFo.id);
      if (hiddenFolderIds.has(fid)) continue;
      let channelId = rawFo.channel_id ? Number(rawFo.channel_id) : null;
      let channelName = rawFo.channel_name || '';
      let channelType = rawFo.channel_type || '';
      if (!channelType && curSyncChan) {
        channelId = Number(curSyncChan.id);
        channelName = curSyncChan.name;
        channelType = curSyncChan.type;
      } else if (!channelType) {
        const sample = await db
          .prepare('SELECT f.channel_id, f.channel_type, c.name AS channel_name FROM files f LEFT JOIN channels c ON c.id = f.channel_id WHERE f.folder_id = ? LIMIT 1')
          .bind(fid)
          .first();
        if (sample?.channel_type) {
          channelId = sample.channel_id ? Number(sample.channel_id) : null;
          channelName = sample.channel_name || sample.channel_type;
          channelType = sample.channel_type;
        }
      }
      visibleFolders.push({ ...rawFo, id: fid, channel_id: channelId, channel_name: channelName, channel_type: channelType });
    }
    return jsonResponse({
      ok: true,
      folder_id: folderId,
      current_channel_id: curSync?.channelId || null,
      breadcrumbs,
      folders: visibleFolders,
      files: (filesRes.results || []).map((f) => ({
        ...f,
        id: Number(f.id),
        size: Number(f.size),
        direct_enabled: Number(f.direct_enabled) === 1,
        url: `file/${f.id}/${encodeURIComponent(f.original_name)}`,
        download_url: `/api/files/${f.id}/download`,
      })),
    });
  }

  // Create a new text file directly in Drive UI
  if (path === '/api/files/create' && method === 'POST') {
    const body = await readJson(request);
    const origName = safeBaseName(String(body?.filename || '').trim());
    if (!origName || origName === '.' || origName === '..') {
      return jsonResponse({ ok: false, error: '请输入有效的文件名' }, 400);
    }
    const ext = getExtension(origName);
    if (ext && BLOCKED_EXTENSIONS.has(ext)) {
      return jsonResponse({ ok: false, error: '不允许创建该后缀的危险文件' }, 400);
    }
    const extNotAllowed = await checkUploadAllowedExt(db, origName);
    if (extNotAllowed) return jsonResponse({ ok: false, error: extNotAllowed }, 400);
    const content = typeof body?.content === 'string' ? body.content : '';
    const bytes = new TextEncoder().encode(content);
    const maxMb = parseMaxMb(await getSetting(db, 'api_max_mb', '100'), 100);
    if (maxMb > 0 && bytes.byteLength > maxMb * 1024 * 1024) {
      return jsonResponse({ ok: false, error: `文件大小超过上限 ${maxMb} MB` }, 413);
    }
    const folderId = body?.folder_id ? Number(body.folder_id) || null : null;
    const syncInfo = folderId ? await resolveSyncedFolderInfo(db, folderId) : null;
    const reqChanId = body?.channel_id ? Number(body.channel_id) : null;
    const useSyncDir = Boolean(syncInfo?.channelId && (!reqChanId || reqChanId === syncInfo.channelId));
    const channelId = useSyncDir ? syncInfo.channelId : reqChanId;
    let channel;
    try {
      channel = await resolveUploadChannel(db, env, channelId);
    } catch (err) {
      return jsonResponse({ ok: false, error: err.message }, 400);
    }
    const savedName = generateSavedName(origName);
    const baseObjName = useSyncDir ? origName : chooseObjectName(channel, origName, savedName);
    const objectName = useSyncDir && syncInfo.relParts.length && !ID_BASED_SYNC_CHANNELS.has(channel.type)
      ? [...syncInfo.relParts, origName].join('/')
      : baseObjName;
    const mime = guessMimeType(origName, 'text/plain; charset=utf-8');
    let stored;
    try {
      stored = await uploadToChannel({ env, channel, key: objectName, bytes, filename: origName, mimeType: mime });
      if (useSyncDir && syncInfo.relParts.length && ID_BASED_SYNC_CHANNELS.has(channel.type)) {
        const moved = await moveFileInChannel({
          env,
          channel,
          fileRow: { original_name: origName, storage_key: stored.storageKey, storage_meta: JSON.stringify(stored.meta || {}) },
          targetRelParts: syncInfo.relParts,
        }).catch(() => null);
        if (moved) stored = { storageKey: moved.storageKey || stored.storageKey, meta: moved.meta || stored.meta };
      }
    } catch (err) {
      return jsonResponse({ ok: false, error: err.message || '写入存储渠道失败' }, 502);
    }
    const now = nowIso();
    const res = await db
      .prepare(
        `INSERT INTO files (original_name, saved_name, size, mime_type, folder_id, owner_id, channel_id, channel_type, storage_key, storage_meta, imported, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(origName, savedName, bytes.byteLength, mime, folderId, user.id, channel.id, channel.type, stored.storageKey, JSON.stringify(stored.meta || {}), useSyncDir ? 1 : 0, now)
      .run();
    const id = Number(res.meta?.last_row_id || 0);
    return jsonResponse({
      ok: true,
      file: { id, original_name: origName, saved_name: savedName, size: bytes.byteLength, folder_id: folderId, channel_type: channel.type, direct_enabled: false, url: `file/${id}/${encodeURIComponent(origName)}`, created_at: now },
    }, 201);
  }

  // Offline download tasks (URL & BT)
  if (path === '/api/offline-tasks' && method === 'GET') {
    const stmt =
      user.role === 'admin'
        ? db.prepare('SELECT * FROM offline_tasks ORDER BY id DESC LIMIT 100')
        : db.prepare('SELECT * FROM offline_tasks WHERE owner_id = ? ORDER BY id DESC LIMIT 100').bind(user.id);
    const { results } = await stmt.all();
    return jsonResponse({
      ok: true,
      tasks: (results || []).map((t) => ({ ...t, id: Number(t.id), size: Number(t.size || 0) })),
    });
  }

  if (path === '/api/offline-tasks' && method === 'POST') {
    const body = await readJson(request);
    const taskType = body?.type === 'bt' ? 'bt' : 'url';
    const source = String(body?.url || body?.source || '').trim();
    const folderId = body?.folder_id ? Number(body.folder_id) || null : null;
    const channelId = body?.channel_id ? Number(body.channel_id) : null;
    const now = nowIso();

    if (!source) return jsonResponse({ ok: false, error: '请输入下载链接或磁力链接' }, 400);

    if (taskType === 'bt') {
      const fname = safeBaseName(String(body?.filename || '').trim() || 'BT 任务');
      // shortcut: Cloudflare Workers runtime only supports HTTP/HTTPS, not raw BitTorrent TCP/UDP P2P
      const note = 'Cloudflare Workers 仅支持 HTTP/HTTPS 协议，无法直接运行 BT/P2P 下载；任务已登记，请通过外部 Aria2 或离线服务转为直链后使用「链接下载」。';
      const ins = await db
        .prepare(
          'INSERT INTO offline_tasks (type, source, filename, folder_id, owner_id, channel_id, file_id, size, status, error, created_at) VALUES (?, ?, ?, ?, ?, ?, NULL, 0, ?, ?, ?)'
        )
        .bind('bt', source.slice(0, 2000), fname, folderId, user.id, channelId, 'pending', note, now)
        .run();
      return jsonResponse({
        ok: true,
        task: { id: Number(ins.meta?.last_row_id || 0), type: 'bt', source, filename: fname, status: 'pending', error: note, created_at: now },
      }, 201);
    }

    // URL offline download
    let targetUrl;
    try {
      targetUrl = new URL(source);
    } catch {
      return jsonResponse({ ok: false, error: '请输入有效的 http:// 或 https:// 链接' }, 400);
    }
    if (targetUrl.protocol !== 'http:' && targetUrl.protocol !== 'https:') {
      return jsonResponse({ ok: false, error: '仅支持 http:// 或 https:// 链接' }, 400);
    }
    const hostLower = targetUrl.hostname.toLowerCase();
    if (
      hostLower === 'localhost' ||
      hostLower === '127.0.0.1' ||
      hostLower === '::1' ||
      hostLower.startsWith('10.') ||
      hostLower.startsWith('192.168.') ||
      hostLower.startsWith('169.254.') ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(hostLower)
    ) {
      return jsonResponse({ ok: false, error: '禁止下载内网或本地地址' }, 400);
    }

    let channel;
    try {
      channel = await resolveUploadChannel(db, env, channelId);
    } catch (err) {
      return jsonResponse({ ok: false, error: err.message }, 400);
    }

    let origName = String(body?.filename || '').trim();
    try {
      const remoteRes = await fetch(targetUrl.toString(), { redirect: 'follow' });
      if (!remoteRes.ok) {
        throw new Error(`远端返回 HTTP ${remoteRes.status}`);
      }
      if (!origName) {
        const cd = remoteRes.headers.get('Content-Disposition') || '';
        const m = cd.match(/filename\*?=(?:UTF-8'')?["']?([^"';\r\n]+)["']?/i);
        if (m) origName = decodeURIComponent(m[1]);
        else origName = decodeURIComponent(targetUrl.pathname.split('/').pop() || '') || 'downloaded_file';
      }
      origName = safeBaseName(origName);
      const bytes = new Uint8Array(await remoteRes.arrayBuffer());
      const maxMb = parseMaxMb(await getSetting(db, 'api_max_mb', '100'), 100);
      const vErr = validateUploadFile(origName, bytes.byteLength, { maxMb, allowedExt: '' });
      if (vErr) throw new Error(vErr.error);

      const savedName = generateSavedName(origName);
      const objectName = chooseObjectName(channel, origName, savedName);
      const mime = guessMimeType(origName, remoteRes.headers.get('Content-Type') || '');
      const stored = await uploadToChannel({ env, channel, key: objectName, bytes, filename: origName, mimeType: mime });

      const fRes = await db
        .prepare(
          `INSERT INTO files (original_name, saved_name, size, mime_type, folder_id, owner_id, channel_id, channel_type, storage_key, storage_meta, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(origName, savedName, bytes.byteLength, mime, folderId, user.id, channel.id, channel.type, stored.storageKey, JSON.stringify(stored.meta || {}), now)
        .run();
      const fileId = Number(fRes.meta?.last_row_id || 0);

      const tRes = await db
        .prepare(
          'INSERT INTO offline_tasks (type, source, filename, folder_id, owner_id, channel_id, file_id, size, status, error, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
        )
        .bind('url', source.slice(0, 2000), origName, folderId, user.id, channel.id, fileId, bytes.byteLength, 'completed', '', now)
        .run();

      return jsonResponse({
        ok: true,
        task: { id: Number(tRes.meta?.last_row_id || 0), type: 'url', source, filename: origName, file_id: fileId, size: bytes.byteLength, status: 'completed', error: '', created_at: now },
      }, 201);
    } catch (err) {
      const msg = err.message || '离线下载失败';
      await db
        .prepare(
          'INSERT INTO offline_tasks (type, source, filename, folder_id, owner_id, channel_id, file_id, size, status, error, created_at) VALUES (?, ?, ?, ?, ?, ?, NULL, 0, ?, ?, ?)'
        )
        .bind('url', source.slice(0, 2000), origName || 'unknown', folderId, user.id, channel.id, 'failed', msg, now)
        .run();
      return jsonResponse({ ok: false, error: msg }, 400);
    }
  }

  const offlineDelMatch = path.match(/^\/api\/offline-tasks\/(\d+)$/);
  if (offlineDelMatch && method === 'DELETE') {
    const tid = Number(offlineDelMatch[1]);
    const row = await db.prepare('SELECT * FROM offline_tasks WHERE id = ?').bind(tid).first();
    if (!row) return jsonResponse({ ok: false, error: '任务不存在' }, 404);
    if (user.role !== 'admin' && Number(row.owner_id) !== user.id) {
      return jsonResponse({ ok: false, error: '无权删除此任务' }, 403);
    }
    await db.prepare('DELETE FROM offline_tasks WHERE id = ?').bind(tid).run();
    return jsonResponse({ ok: true });
  }

  // Check duplicate filename in folder & suggest renamed variant
  if (path === '/api/files/exists' && method === 'GET') {
    const folderIdRaw = url.searchParams.get('folder_id');
    const folderId = folderIdRaw ? Number(folderIdRaw) || null : null;
    const origName = safeBaseName(String(url.searchParams.get('name') || '').trim());
    if (!origName) return jsonResponse({ ok: false, error: '缺少文件名' }, 400);

    const existing = folderId
      ? await db.prepare('SELECT id, original_name FROM files WHERE folder_id = ? AND original_name = ? ORDER BY id DESC LIMIT 1').bind(folderId, origName).first()
      : await db.prepare('SELECT id, original_name FROM files WHERE folder_id IS NULL AND original_name = ? ORDER BY id DESC LIMIT 1').bind(origName).first();

    if (!existing) return jsonResponse({ ok: true, exists: false });

    const { results: siblings } = folderId
      ? await db.prepare('SELECT original_name FROM files WHERE folder_id = ?').bind(folderId).all()
      : await db.prepare('SELECT original_name FROM files WHERE folder_id IS NULL').all();
    const usedNames = new Set((siblings || []).map((r) => r.original_name));
    const dot = origName.lastIndexOf('.');
    const stem = dot > 0 ? origName.slice(0, dot) : origName;
    const suffix = dot > 0 ? origName.slice(dot) : '';
    let idx = 1;
    let suggested = `${stem} (${idx})${suffix}`;
    while (usedNames.has(suggested) && idx < 500) {
      idx++;
      suggested = `${stem} (${idx})${suffix}`;
    }
    return jsonResponse({
      ok: true,
      exists: true,
      existing_id: Number(existing.id),
      suggested_name: suggested,
    });
  }

  // List unfinished server-side resumable upload sessions
  if (path === '/api/files/multipart/sessions' && method === 'GET') {
    const { results } = await db
      .prepare(
        `SELECT s.id, s.fingerprint, s.channel_id, s.channel_type, s.filename, s.size, s.chunk_size, s.folder_id, s.updated_at,
                COALESCE((SELECT SUM(p.size) FROM upload_parts p WHERE p.session_id = s.id), s.uploaded_bytes) AS uploaded_bytes
         FROM upload_sessions s WHERE s.owner_id = ? ORDER BY s.updated_at DESC LIMIT 50`
      )
      .bind(user.id)
      .all();
    return jsonResponse({
      ok: true,
      sessions: (results || []).map((s) => ({
        ...s,
        id: Number(s.id),
        size: Number(s.size),
        chunk_size: Number(s.chunk_size),
        uploaded_bytes: Math.min(Number(s.size), Number(s.uploaded_bytes || 0)),
      })),
    });
  }

  const mpSessDel = path.match(/^\/api\/files\/multipart\/sessions\/(\d+)$/);
  if (mpSessDel && method === 'DELETE') {
    const sid = Number(mpSessDel[1]);
    const sess = await db.prepare('SELECT * FROM upload_sessions WHERE id = ? AND owner_id = ?').bind(sid, user.id).first();
    if (!sess) return jsonResponse({ ok: false, error: '断点记录不存在' }, 404);
    try {
      if (sess.channel_type === 'r2' && env.R2_BUCKET) {
        await env.R2_BUCKET.resumeMultipartUpload(sess.storage_key, sess.upload_id).abort().catch(() => {});
      } else if (sess.channel_type === 'onedrive') {
        await abortOneDriveSession({ uploadUrl: sess.upload_id });
      } else if (sess.channel_type === 'gdrive' || sess.channel_type === 'gdrive_shared') {
        await abortGDriveSession({ uploadUrl: sess.upload_id });
      } else {
        const ch = await resolveUploadChannel(db, env, sess.channel_id);
        await abortS3Multipart({ channel: ch, storageKey: sess.storage_key, uploadId: sess.upload_id });
      }
    } catch {}
    await db.prepare('DELETE FROM upload_parts WHERE session_id = ?').bind(sid).run();
    await db.prepare('DELETE FROM upload_sessions WHERE id = ?').bind(sid).run();
    return jsonResponse({ ok: true });
  }

  const S3_MULTIPART_TYPES = new Set(['s3', 'oss', 'cos', 'obs', 'b2', 'minio']);

  // R2 & S3-family Resumable Multipart Upload (persisted in D1 upload_sessions)
  if (path === '/api/files/multipart/init' && method === 'POST') {
    const body = await readJson(request);
    const origName = safeBaseName(String(body?.filename || '').trim());
    const size = Number(body?.size || 0);
    if (!origName || size <= 0) {
      return jsonResponse({ ok: false, error: '无效的文件名或文件大小' }, 400);
    }
    const ext = getExtension(origName);
    if (ext && BLOCKED_EXTENSIONS.has(ext)) {
      return jsonResponse({ ok: false, error: '不允许上传该后缀文件' }, 400);
    }
    if (!String(body?.fingerprint || '').startsWith('copy:')) {
      const extNotAllowed = await checkUploadAllowedExt(db, origName);
      if (extNotAllowed) return jsonResponse({ ok: false, error: extNotAllowed }, 400);
    }
    const channelId = body?.channel_id ? Number(body.channel_id) : null;
    const folderId = body?.folder_id ? Number(body.folder_id) || null : null;
    const overwriteId = body?.overwrite_file_id ? Number(body.overwrite_file_id) : 0;
    let chunkSize = Math.max(5 * 1024 * 1024, Number(body?.chunk_size || 5 * 1024 * 1024));
    let channel;
    try {
      channel = await resolveUploadChannel(db, env, channelId);
    } catch (err) {
      return jsonResponse({ ok: false, error: err.message }, 400);
    }
    const isR2 = channel.type === 'r2' && Boolean(env.R2_BUCKET);
    const isS3 = S3_MULTIPART_TYPES.has(channel.type);
    const isOneDrive = channel.type === 'onedrive';
    const isGDrive = channel.type === 'gdrive' || channel.type === 'gdrive_shared';
    if (!isR2 && !isS3 && !isOneDrive && !isGDrive) {
      return jsonResponse({ ok: false, error: `渠道类型 ${channel.type} 暂不支持通用分片断点续传` }, 400);
    }
    if (isOneDrive) {
      const unit = 327680;
      chunkSize = Math.min(60 * 1024 * 1024, Math.max(unit, Math.round(chunkSize / unit) * unit));
    } else if (isGDrive) {
      const unit = 262144;
      chunkSize = Math.min(64 * 1024 * 1024, Math.max(unit, Math.round(chunkSize / unit) * unit));
    }

    const rawFp = String(body?.fingerprint || '').trim();
    const fingerprint = rawFp ? `u${user.id}:${rawFp}` : '';
    const forceNew = Boolean(body?.force_new);

    if (fingerprint && !forceNew) {
      const existing = await db
        .prepare('SELECT * FROM upload_sessions WHERE fingerprint = ? AND owner_id = ?')
        .bind(fingerprint, user.id)
        .first();
      if (existing && Number(existing.size) === size && existing.channel_type === channel.type) {
        const { results: partRows } = await db
          .prepare('SELECT part_number, etag, size, item_id FROM upload_parts WHERE session_id = ? ORDER BY part_number ASC')
          .bind(existing.id)
          .all();
        const parts = (partRows || []).map((p) => ({
          partNumber: Number(p.part_number),
          etag: p.etag,
          size: Number(p.size || 0),
          itemId: p.item_id || '',
        }));
        const uploadedSet = new Set(parts.map((p) => p.partNumber));
        const totalParts = Math.ceil(size / Number(existing.chunk_size));
        let nextPart = 1;
        while (nextPart <= totalParts && uploadedSet.has(nextPart)) nextPart++;
        const uploadedBytes = Math.min(size, parts.reduce((s, p) => s + (p.size || Number(existing.chunk_size)), 0));
        return jsonResponse({
          ok: true,
          resumed: true,
          session_id: Number(existing.id),
          upload_id: existing.upload_id,
          storage_key: existing.storage_key,
          saved_name: existing.saved_name,
          channel_id: existing.channel_id ? Number(existing.channel_id) : channel.id,
          channel_type: existing.channel_type,
          mime_type: existing.mime_type,
          chunk_size: Number(existing.chunk_size),
          uploaded_parts: parts,
          next_part: nextPart,
          uploaded_bytes: uploadedBytes,
        });
      }
      if (existing) {
        await db.prepare('DELETE FROM upload_parts WHERE session_id = ?').bind(existing.id).run();
        await db.prepare('DELETE FROM upload_sessions WHERE id = ?').bind(existing.id).run();
      }
    } else if (fingerprint && forceNew) {
      const oldSess = await db.prepare('SELECT id FROM upload_sessions WHERE fingerprint = ? AND owner_id = ?').bind(fingerprint, user.id).first();
      if (oldSess) {
        await db.prepare('DELETE FROM upload_parts WHERE session_id = ?').bind(oldSess.id).run();
        await db.prepare('DELETE FROM upload_sessions WHERE id = ?').bind(oldSess.id).run();
      }
    }

    const savedName = generateSavedName(origName);
    const objectName = chooseObjectName(channel, origName, savedName);
    const mime = guessMimeType(origName, String(body?.mime_type || ''));
    let uploadId;
    let storageKey;
    try {
      if (isR2) {
        const prefix = (channel.config?.prefix || '').replace(/^\/+|\/+$/g, '');
        storageKey = prefix ? `${prefix}/${objectName}` : objectName;
        const mp = await env.R2_BUCKET.createMultipartUpload(storageKey, {
          httpMetadata: { contentType: mime },
        });
        uploadId = mp.uploadId;
      } else if (isOneDrive) {
        const mp = await initOneDriveSession({ channel, key: objectName });
        uploadId = mp.uploadId;
        storageKey = mp.storageKey;
      } else if (isGDrive) {
        const mp = await initGDriveSession({ channel, key: objectName, size, mimeType: mime });
        uploadId = mp.uploadId;
        storageKey = mp.storageKey;
      } else {
        const mp = await initS3Multipart({ channel, key: objectName, mimeType: mime });
        uploadId = mp.uploadId;
        storageKey = mp.storageKey;
      }
    } catch (err) {
      return jsonResponse({ ok: false, error: err.message || '初始化分片上传失败' }, 502);
    }

    let sessionId = 0;
    if (fingerprint) {
      const ins = await db
        .prepare(
          `INSERT INTO upload_sessions (fingerprint, owner_id, channel_id, channel_type, upload_id, storage_key, saved_name, filename, mime_type, size, chunk_size, folder_id, overwrite_file_id, parts_json, uploaded_bytes, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '[]', 0, ?)`
        )
        .bind(fingerprint, user.id, channel.id, channel.type, uploadId, storageKey, savedName, origName, mime, size, chunkSize, folderId, overwriteId, nowIso())
        .run();
      sessionId = Number(ins.meta?.last_row_id || 0);
    }

    return jsonResponse({
      ok: true,
      resumed: false,
      session_id: sessionId,
      upload_id: uploadId,
      storage_key: storageKey,
      saved_name: savedName,
      channel_id: channel.id,
      channel_type: channel.type,
      mime_type: mime,
      chunk_size: chunkSize,
      uploaded_parts: [],
      next_part: 1,
      uploaded_bytes: 0,
    });
  }

  if (path === '/api/files/multipart/part' && method === 'PUT') {
    const sessionId = Number(url.searchParams.get('session_id') || 0);
    const partNumber = Number(url.searchParams.get('part_number') || 0);
    if (partNumber < 1) return jsonResponse({ ok: false, error: '无效的 part_number' }, 400);

    let sess = null;
    if (sessionId > 0) {
      sess = await db.prepare('SELECT * FROM upload_sessions WHERE id = ? AND owner_id = ?').bind(sessionId, user.id).first();
      if (!sess) return jsonResponse({ ok: false, error: '断点会话不存在或已过期', expired: true }, 404);
    }

    const uploadId = sess?.upload_id || url.searchParams.get('upload_id') || '';
    const storageKey = sess?.storage_key || url.searchParams.get('storage_key') || '';
    const channelType = sess?.channel_type || 'r2';
    if (!uploadId || !storageKey) {
      return jsonResponse({ ok: false, error: '缺少分片参数' }, 400);
    }

    let part;
    let partBytesLen = Number(request.headers.get('Content-Length') || 0) || 0;
    try {
      if (channelType === 'r2') {
        if (!env.R2_BUCKET) return jsonResponse({ ok: false, error: 'R2_BUCKET 未绑定' }, 400);
        const mp = env.R2_BUCKET.resumeMultipartUpload(storageKey, uploadId);
        part = await mp.uploadPart(partNumber, request.body);
      } else if (channelType === 'onedrive') {
        if (!sess) return jsonResponse({ ok: false, error: 'OneDrive 分片上传缺少 session_id' }, 400);
        const chunkSize = Number(sess.chunk_size);
        const totalSize = Number(sess.size);
        const start = (partNumber - 1) * chunkSize;
        const end = Math.min(totalSize, start + chunkSize) - 1;
        partBytesLen = end - start + 1;
        part = await uploadOneDrivePart({
          uploadUrl: uploadId,
          partNumber,
          start,
          end,
          totalSize,
          body: request.body,
          contentLength: partBytesLen,
        });
      } else if (channelType === 'gdrive' || channelType === 'gdrive_shared') {
        if (!sess) return jsonResponse({ ok: false, error: 'Google Drive 分片上传缺少 session_id' }, 400);
        const chunkSize = Number(sess.chunk_size);
        const totalSize = Number(sess.size);
        const start = (partNumber - 1) * chunkSize;
        const end = Math.min(totalSize, start + chunkSize) - 1;
        partBytesLen = end - start + 1;
        part = await uploadGDrivePart({
          uploadUrl: uploadId,
          partNumber,
          start,
          end,
          totalSize,
          body: request.body,
          contentLength: partBytesLen,
        });
      } else {
        const ch = await resolveUploadChannel(db, env, sess?.channel_id || null);
        const bytes = new Uint8Array(await request.arrayBuffer());
        partBytesLen = bytes.byteLength;
        part = await uploadS3Part({ channel: ch, storageKey, uploadId, partNumber, bytes });
      }
    } catch (err) {
      const msg = err?.message || '分片上传失败';
      const expired = Boolean(err?.expired) || /NoSuchUpload|not found|expired/i.test(msg);
      if (expired && sess) {
        await db.prepare('DELETE FROM upload_sessions WHERE id = ?').bind(sess.id).run();
      }
      return jsonResponse({ ok: false, error: msg, expired }, expired ? 404 : 502);
    }

    // Atomic race-free insert into upload_parts for concurrent multipart uploads
    if (sess) {
      await db
        .prepare('INSERT OR REPLACE INTO upload_parts (session_id, part_number, etag, size, item_id) VALUES (?, ?, ?, ?, ?)')
        .bind(sess.id, Number(part.partNumber), String(part.etag), partBytesLen || Number(sess.chunk_size), part.itemId || '')
        .run();
    }

    return jsonResponse({ ok: true, partNumber: part.partNumber, etag: part.etag, itemId: part.itemId || '' });
  }

  // Lightweight checkpoint marker for direct browser-to-OneDrive chunk PUTs (non-blocking)
  if (path === '/api/files/multipart/mark' && method === 'POST') {
    const body = await readJson(request);
    const sessionId = Number(body?.session_id || 0);
    const partNumber = Number(body?.part_number || 0);
    if (sessionId <= 0 || partNumber < 1) return jsonResponse({ ok: false, error: '无效参数' }, 400);
    const sess = await db.prepare('SELECT id, chunk_size FROM upload_sessions WHERE id = ? AND owner_id = ?').bind(sessionId, user.id).first();
    if (!sess) return jsonResponse({ ok: false, error: '会话不存在' }, 404);
    await db
      .prepare('INSERT OR REPLACE INTO upload_parts (session_id, part_number, etag, size, item_id) VALUES (?, ?, ?, ?, ?)')
      .bind(sess.id, partNumber, String(body?.etag || `part-${partNumber}`), Number(body?.size || sess.chunk_size), String(body?.item_id || ''))
      .run();
    return jsonResponse({ ok: true });
  }

  if (path === '/api/files/multipart/complete' && method === 'POST') {
    const body = await readJson(request);
    const sessionId = Number(body?.session_id || 0);
    let sess = null;
    if (sessionId > 0) {
      sess = await db.prepare('SELECT * FROM upload_sessions WHERE id = ? AND owner_id = ?').bind(sessionId, user.id).first();
    }

    const uploadId = sess?.upload_id || body?.upload_id;
    let storageKey = sess?.storage_key || body?.storage_key;
    const savedName = sess?.saved_name || body?.saved_name;
    const origName = safeBaseName(String(body?.filename || sess?.filename || '').trim());
    const size = Number(body?.size || sess?.size || 0);
    const mime = guessMimeType(origName, String(body?.mime_type || sess?.mime_type || ''));
    const folderId = body?.folder_id !== undefined ? (body.folder_id ? Number(body.folder_id) || null : null) : (sess?.folder_id ? Number(sess.folder_id) : null);
    const channelId = body?.channel_id ? Number(body.channel_id) : (sess?.channel_id ? Number(sess.channel_id) : null);
    const channelType = sess?.channel_type || body?.channel_type || 'r2';
    const overwriteId = Number(body?.overwrite_file_id || sess?.overwrite_file_id || 0);

    let parts = Array.isArray(body?.parts) && body.parts.length ? body.parts : [];
    let dbParts = [];
    if (sess) {
      const { results: partRows } = await db
        .prepare('SELECT part_number, etag, size, item_id FROM upload_parts WHERE session_id = ? ORDER BY part_number ASC')
        .bind(sess.id)
        .all();
      dbParts = (partRows || []).map((p) => ({ partNumber: Number(p.part_number), etag: p.etag, itemId: p.item_id || '' }));
      if (!parts.length) parts = dbParts;
    }

    if (!uploadId || !storageKey || !savedName || !origName || !parts.length) {
      return jsonResponse({ ok: false, error: '分片合并参数不完整' }, 400);
    }

    let metaJson = '{}';
    try {
      const normalizedParts = parts.map((p) => ({ partNumber: Number(p.partNumber), etag: String(p.etag) }));
      if (channelType === 'r2') {
        if (!env.R2_BUCKET) return jsonResponse({ ok: false, error: 'R2_BUCKET 未绑定' }, 400);
        const mp = env.R2_BUCKET.resumeMultipartUpload(storageKey, uploadId);
        await mp.complete(normalizedParts);
      } else if (channelType === 'onedrive') {
        // OneDrive finalizes automatically when the last Content-Range chunk returns 200/201 with itemId
        const src = dbParts.length ? dbParts : parts;
        const itemId = [...src].reverse().find((p) => p.itemId)?.itemId || '';
        metaJson = JSON.stringify({ itemId });
      } else if (channelType === 'gdrive' || channelType === 'gdrive_shared') {
        const src = dbParts.length ? dbParts : parts;
        const itemId = [...src].reverse().find((p) => p.itemId)?.itemId || '';
        if (!itemId) throw new Error('Google Drive 最终分片未返回文件 ID');
        storageKey = itemId;
        metaJson = JSON.stringify({ name: savedName });
      } else {
        const ch = await resolveUploadChannel(db, env, channelId);
        await completeS3Multipart({ channel: ch, storageKey, uploadId, parts: normalizedParts });
      }
    } catch (err) {
      return jsonResponse({ ok: false, error: err.message || '合并分片失败' }, 502);
    }

    if (sess) {
      await db.prepare('DELETE FROM upload_parts WHERE session_id = ?').bind(sess.id).run();
      await db.prepare('DELETE FROM upload_sessions WHERE id = ?').bind(sess.id).run();
    }

    const now = nowIso();
    if (overwriteId > 0) {
      const oldRow = await db.prepare('SELECT * FROM files WHERE id = ?').bind(overwriteId).first();
      if (oldRow && (user.role === 'admin' || !oldRow.owner_id || Number(oldRow.owner_id) === user.id)) {
        try {
          const oldChan = await resolveFileChannel(db, env, oldRow);
          await removeFromChannel({ env, channel: oldChan, fileRow: oldRow });
        } catch {}
        await db
          .prepare(
            `UPDATE files SET original_name = ?, saved_name = ?, size = ?, mime_type = ?, channel_id = ?, channel_type = ?, storage_key = ?, storage_meta = ?, created_at = ? WHERE id = ?`
          )
          .bind(origName, savedName, size, mime, channelId, channelType, storageKey, metaJson, now, overwriteId)
          .run();
        return jsonResponse({
          ok: true,
          file: { id: overwriteId, original_name: origName, saved_name: savedName, size, mime_type: mime, folder_id: oldRow.folder_id, channel_id: channelId, channel_type: channelType, direct_enabled: Number(oldRow.direct_enabled) === 1, url: `file/${overwriteId}/${encodeURIComponent(origName)}`, created_at: now },
        });
      }
    }

    const res = await db
      .prepare(
        `INSERT INTO files (original_name, saved_name, size, mime_type, folder_id, owner_id, channel_id, channel_type, storage_key, storage_meta, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(origName, savedName, size, mime, folderId, user.id, channelId, channelType, storageKey, metaJson, now)
      .run();
    const id = Number(res.meta?.last_row_id || 0);
    return jsonResponse({
      ok: true,
      file: { id, original_name: origName, saved_name: savedName, size, mime_type: mime, folder_id: folderId, channel_id: channelId, channel_type: channelType, direct_enabled: false, url: `file/${id}/${encodeURIComponent(origName)}`, created_at: now },
    });
  }

  if (path === '/api/files/multipart/abort' && method === 'POST') {
    const body = await readJson(request);
    const sessionId = Number(body?.session_id || 0);
    let sess = null;
    if (sessionId > 0) {
      sess = await db.prepare('SELECT * FROM upload_sessions WHERE id = ? AND owner_id = ?').bind(sessionId, user.id).first();
    }
    const uploadId = sess?.upload_id || body?.upload_id;
    const storageKey = sess?.storage_key || body?.storage_key;
    const channelType = sess?.channel_type || body?.channel_type || 'r2';
    try {
      if (uploadId && storageKey) {
        if (channelType === 'r2' && env.R2_BUCKET) {
          await env.R2_BUCKET.resumeMultipartUpload(storageKey, uploadId).abort().catch(() => {});
        } else if (channelType === 'onedrive') {
          await abortOneDriveSession({ uploadUrl: uploadId });
        } else if (channelType === 'gdrive' || channelType === 'gdrive_shared') {
          await abortGDriveSession({ uploadUrl: uploadId });
        } else if (S3_MULTIPART_TYPES.has(channelType)) {
          const ch = await resolveUploadChannel(db, env, sess?.channel_id || body?.channel_id || null);
          await abortS3Multipart({ channel: ch, storageKey, uploadId });
        }
      }
    } catch {}
    if (sess) {
      await db.prepare('DELETE FROM upload_parts WHERE session_id = ?').bind(sess.id).run();
      await db.prepare('DELETE FROM upload_sessions WHERE id = ?').bind(sess.id).run();
    }
    return jsonResponse({ ok: true });
  }

  // Hugging Face LFS Multipart Upload (supports >100MB files by streaming parts through Worker)
  if (path === '/api/files/hf-lfs/init' && method === 'POST') {
    const body = await readJson(request);
    const origName = safeBaseName(String(body?.filename || '').trim());
    const size = Number(body?.size || 0);
    const oid = String(body?.oid || '').trim().toLowerCase();
    if (!origName || size <= 0 || !/^[a-f0-9]{64}$/.test(oid)) {
      return jsonResponse({ ok: false, error: '无效的文件名、大小或 SHA-256 oid' }, 400);
    }
    const ext = getExtension(origName);
    if (ext && BLOCKED_EXTENSIONS.has(ext)) {
      return jsonResponse({ ok: false, error: '不允许上传该后缀文件' }, 400);
    }
    if (!String(body?.fingerprint || '').startsWith('copy:')) {
      const extNotAllowed = await checkUploadAllowedExt(db, origName);
      if (extNotAllowed) return jsonResponse({ ok: false, error: extNotAllowed }, 400);
    }
    const channelId = body?.channel_id ? Number(body.channel_id) : null;
    let channel;
    try {
      channel = await resolveUploadChannel(db, env, channelId);
    } catch (err) {
      return jsonResponse({ ok: false, error: err.message }, 400);
    }
    if (channel.type !== 'huggingface') {
      return jsonResponse({ ok: false, error: '所选渠道不是 Hugging Face' }, 400);
    }
    const savedName = generateSavedName(origName);
    const objectName = chooseObjectName(channel, origName, savedName);
    const mime = guessMimeType(origName, String(body?.mime_type || ''));
    try {
      const init = await initLfsUpload({ channel, key: objectName, size, oid });
      const secret = sessionSecret(env);
      if (init.mode === 'multipart') {
        const signedParts = await Promise.all(
          init.parts.map(async (p) => ({
            partNumber: p.partNumber,
            token: await signToken({ hfPartUrl: p.url }, secret, 43200),
          }))
        );
        const completionToken = await signToken({ hfCompleteUrl: init.completionUrl }, secret, 43200);
        return jsonResponse({
          ok: true,
          mode: 'multipart',
          saved_name: savedName,
          storage_key: init.storageKey,
          repo: init.repo,
          repo_type: init.repoType,
          channel_id: channel.id,
          mime_type: mime,
          chunk_size: init.chunkSize,
          parts: signedParts,
          completion_token: completionToken,
        });
      }
      if (init.mode === 'basic') {
        const uploadToken = await signToken({ hfPartUrl: init.uploadUrl, headers: init.uploadHeaders }, secret, 43200);
        const verifyToken = init.verifyUrl
          ? await signToken({ hfVerifyUrl: init.verifyUrl, headers: init.verifyHeaders }, secret, 43200)
          : '';
        return jsonResponse({
          ok: true,
          mode: 'basic',
          saved_name: savedName,
          storage_key: init.storageKey,
          repo: init.repo,
          repo_type: init.repoType,
          channel_id: channel.id,
          mime_type: mime,
          upload_token: uploadToken,
          verify_token: verifyToken,
        });
      }
      return jsonResponse({
        ok: true,
        mode: 'already_exists',
        saved_name: savedName,
        storage_key: init.storageKey,
        repo: init.repo,
        repo_type: init.repoType,
        channel_id: channel.id,
        mime_type: mime,
      });
    } catch (err) {
      return jsonResponse({ ok: false, error: err.message || '初始化 Hugging Face LFS 失败' }, 502);
    }
  }

  if (path === '/api/files/hf-lfs/part' && method === 'PUT') {
    const pt = url.searchParams.get('pt') || '';
    const payload = await verifyToken(pt, sessionSecret(env));
    if (!payload?.hfPartUrl) {
      return jsonResponse({ ok: false, error: '无效或过期的分片上传令牌' }, 403);
    }
    const headers = new Headers(payload.headers || {});
    const cl = request.headers.get('Content-Length');
    if (cl) headers.set('Content-Length', cl);
    const putRes = await fetch(payload.hfPartUrl, {
      method: 'PUT',
      headers,
      body: request.body,
    });
    if (!putRes.ok) {
      return jsonResponse({ ok: false, error: `Hugging Face 分片上传失败 (${putRes.status})` }, 502);
    }
    const etag = (putRes.headers.get('ETag') || putRes.headers.get('etag') || '').replace(/^"|"$/g, '');
    return jsonResponse({ ok: true, etag });
  }

  if (path === '/api/files/hf-lfs/complete' && method === 'POST') {
    const body = await readJson(request);
    const origName = safeBaseName(String(body?.filename || '').trim());
    const size = Number(body?.size || 0);
    const oid = String(body?.oid || '').trim().toLowerCase();
    const storageKey = String(body?.storage_key || '');
    const savedName = String(body?.saved_name || '');
    const repo = String(body?.repo || '');
    const repoType = String(body?.repo_type || 'dataset');
    const channelId = body?.channel_id ? Number(body.channel_id) : null;
    const folderId = body?.folder_id ? Number(body.folder_id) || null : null;
    const overwriteId = body?.overwrite_file_id ? Number(body.overwrite_file_id) : 0;
    const mime = guessMimeType(origName, String(body?.mime_type || ''));

    if (!origName || !storageKey || !savedName || !repo || !oid) {
      return jsonResponse({ ok: false, error: 'LFS 合并参数不完整' }, 400);
    }
    let channel;
    try {
      channel = await resolveUploadChannel(db, env, channelId);
    } catch (err) {
      return jsonResponse({ ok: false, error: err.message }, 400);
    }

    try {
      if (body.mode === 'multipart' && body.completion_token) {
        const comp = await verifyToken(body.completion_token, sessionSecret(env));
        if (!comp?.hfCompleteUrl) return jsonResponse({ ok: false, error: '合并令牌无效' }, 403);
        const compRes = await fetch(comp.hfCompleteUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/vnd.git-lfs+json' },
          body: JSON.stringify({ oid, parts: body.parts || [] }),
        });
        if (!compRes.ok) {
          throw new Error(`Hugging Face LFS 合并失败 (${compRes.status})`);
        }
      } else if (body.mode === 'basic' && body.verify_token) {
        const ver = await verifyToken(body.verify_token, sessionSecret(env));
        if (ver?.hfVerifyUrl) {
          await fetch(ver.hfVerifyUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/vnd.git-lfs+json', ...(ver.headers || {}) },
            body: JSON.stringify({ oid, size }),
          });
        }
      }

      await commitLfsFile({ channel, repo, repoType, storageKey, oid, size });
    } catch (err) {
      return jsonResponse({ ok: false, error: err.message || '提交 Hugging Face 失败' }, 502);
    }

    const now = nowIso();
    const metaJson = JSON.stringify({ uploadMode: 'lfs', repo, repoType });
    if (overwriteId > 0) {
      const oldRow = await db.prepare('SELECT * FROM files WHERE id = ?').bind(overwriteId).first();
      if (oldRow && (user.role === 'admin' || !oldRow.owner_id || Number(oldRow.owner_id) === user.id)) {
        try {
          const oldChan = await resolveFileChannel(db, env, oldRow);
          await removeFromChannel({ env, channel: oldChan, fileRow: oldRow });
        } catch {}
        await db
          .prepare(
            `UPDATE files SET original_name = ?, saved_name = ?, size = ?, mime_type = ?, channel_id = ?, channel_type = 'huggingface', storage_key = ?, storage_meta = ?, created_at = ? WHERE id = ?`
          )
          .bind(origName, savedName, size, mime, channel.id, storageKey, metaJson, now, overwriteId)
          .run();
        return jsonResponse({
          ok: true,
          file: { id: overwriteId, original_name: origName, saved_name: savedName, size, mime_type: mime, folder_id: oldRow.folder_id, channel_id: channel.id, channel_type: 'huggingface', direct_enabled: Number(oldRow.direct_enabled) === 1, url: `file/${overwriteId}/${encodeURIComponent(origName)}`, created_at: now },
        });
      }
    }

    const res = await db
      .prepare(
        `INSERT INTO files (original_name, saved_name, size, mime_type, folder_id, owner_id, channel_id, channel_type, storage_key, storage_meta, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'huggingface', ?, ?, ?)`
      )
      .bind(origName, savedName, size, mime, folderId, user.id, channel.id, storageKey, metaJson, now)
      .run();
    const id = Number(res.meta?.last_row_id || 0);
    return jsonResponse({
      ok: true,
      file: { id, original_name: origName, saved_name: savedName, size, mime_type: mime, folder_id: folderId, channel_id: channel.id, channel_type: 'huggingface', direct_enabled: false, url: `file/${id}/${encodeURIComponent(origName)}`, created_at: now },
    });
  }

  // Upload file in Drive UI
  if (path === '/api/files/upload' && method === 'POST') {
    let formData;
    try {
      formData = await request.formData();
    } catch {
      return jsonResponse({ ok: false, error: '无效的上传表单' }, 400);
    }
    const uploaded = formData.get('file');
    if (!uploaded || typeof uploaded === 'string') {
      return jsonResponse({ ok: false, error: '缺少文件字段 file' }, 400);
    }

    const maxMb = parseMaxMb(await getSetting(db, 'api_max_mb', '100'), 100);
    const overrideName = formData.get('override_name');
    const origName = safeBaseName((typeof overrideName === 'string' && overrideName.trim()) ? overrideName.trim() : (uploaded.name || 'file'));
    const bytes = new Uint8Array(await uploaded.arrayBuffer());
    const validationErr = validateUploadFile(origName, bytes.byteLength, { maxMb, allowedExt: '' });
    if (validationErr) return jsonResponse({ ok: false, error: validationErr.error }, validationErr.status);
    const extNotAllowed = await checkUploadAllowedExt(db, origName);
    if (extNotAllowed) return jsonResponse({ ok: false, error: extNotAllowed }, 400);

    const folderIdRaw = formData.get('folder_id');
    const folderId = folderIdRaw ? Number(folderIdRaw) || null : null;
    const channelIdRaw = formData.get('channel_id');
    const overwriteId = Number(formData.get('overwrite_file_id') || 0) || 0;
    const syncInfo = folderId ? await resolveSyncedFolderInfo(db, folderId) : null;
    const reqChanId = channelIdRaw ? Number(channelIdRaw) : null;
    const useSyncDir = Boolean(syncInfo?.channelId && (!reqChanId || reqChanId === syncInfo.channelId));

    let channel;
    try {
      channel = await resolveUploadChannel(db, env, useSyncDir ? syncInfo.channelId : reqChanId);
    } catch (err) {
      return jsonResponse({ ok: false, error: err.message }, 400);
    }

    const savedName = generateSavedName(origName);
    const baseObjName = useSyncDir ? origName : chooseObjectName(channel, origName, savedName);
    const objectName = useSyncDir && syncInfo.relParts.length && !ID_BASED_SYNC_CHANNELS.has(channel.type)
      ? [...syncInfo.relParts, origName].join('/')
      : baseObjName;
    const mime = guessMimeType(origName, uploaded.type);
    let stored;
    try {
      stored = await uploadToChannel({ env, channel, key: objectName, bytes, filename: origName, mimeType: mime });
      if (useSyncDir && syncInfo.relParts.length && ID_BASED_SYNC_CHANNELS.has(channel.type)) {
        const moved = await moveFileInChannel({
          env,
          channel,
          fileRow: { original_name: origName, storage_key: stored.storageKey, storage_meta: JSON.stringify(stored.meta || {}) },
          targetRelParts: syncInfo.relParts,
        }).catch(() => null);
        if (moved) stored = { storageKey: moved.storageKey || stored.storageKey, meta: moved.meta || stored.meta };
      }
    } catch (err) {
      return jsonResponse({ ok: false, error: err.message || '上传到存储渠道失败' }, 502);
    }

    const now = nowIso();
    if (overwriteId > 0) {
      const oldRow = await db.prepare('SELECT * FROM files WHERE id = ?').bind(overwriteId).first();
      if (oldRow && (user.role === 'admin' || !oldRow.owner_id || Number(oldRow.owner_id) === user.id)) {
        try {
          const oldChan = await resolveFileChannel(db, env, oldRow);
          await removeFromChannel({ env, channel: oldChan, fileRow: oldRow });
        } catch {}
        await db
          .prepare(
            `UPDATE files SET original_name = ?, saved_name = ?, size = ?, mime_type = ?, channel_id = ?, channel_type = ?, storage_key = ?, storage_meta = ?, created_at = ? WHERE id = ?`
          )
          .bind(origName, savedName, bytes.byteLength, mime, channel.id, channel.type, stored.storageKey, JSON.stringify(stored.meta || {}), now, overwriteId)
          .run();
        return jsonResponse({
          ok: true,
          file: {
            id: overwriteId,
            original_name: origName,
            saved_name: savedName,
            size: bytes.byteLength,
            mime_type: mime,
            folder_id: oldRow.folder_id,
            channel_id: channel.id,
            channel_type: channel.type,
            channel_name: channel.name,
            direct_enabled: Number(oldRow.direct_enabled) === 1,
            url: `file/${overwriteId}/${encodeURIComponent(origName)}`,
            created_at: now,
          },
        });
      }
    }

    const res = await db
      .prepare(
        `INSERT INTO files (original_name, saved_name, size, mime_type, folder_id, owner_id, channel_id, channel_type, storage_key, storage_meta, imported, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        origName,
        savedName,
        bytes.byteLength,
        mime,
        folderId,
        user.id,
        channel.id,
        channel.type,
        stored.storageKey,
        JSON.stringify(stored.meta || {}),
        useSyncDir ? 1 : 0,
        now
      )
      .run();

    const id = Number(res.meta?.last_row_id || 0);
    return jsonResponse({
      ok: true,
      file: {
        id,
        original_name: origName,
        saved_name: savedName,
        size: bytes.byteLength,
        mime_type: mime,
        folder_id: folderId,
        channel_id: channel.id,
        channel_type: channel.type,
        channel_name: channel.name,
        direct_enabled: false,
        url: `file/${id}/${encodeURIComponent(origName)}`,
        created_at: now,
      },
    });
  }

  // Download, preview, edit content, copy across channels (single or chunked), update metadata, or delete file
  const fileActionMatch = path.match(/^\/api\/files\/(\d+)(?:\/(download|content|copy|copy-part))?$/);
  if (fileActionMatch) {
    const id = Number(fileActionMatch[1]);
    const sub = fileActionMatch[2] || '';
    const row = await db.prepare('SELECT * FROM files WHERE id = ?').bind(id).first();
    if (!row) return jsonResponse({ ok: false, error: '文件不存在' }, 404);

    if (sub === 'copy-part' && method === 'POST') {
      const body = await readJson(request);
      const sessionId = Number(body?.session_id || 0);
      const partNumber = Number(body?.part_number || 0);
      if (sessionId <= 0 || partNumber < 1) {
        return jsonResponse({ ok: false, error: '缺少 session_id 或 part_number' }, 400);
      }
      const sess = await db.prepare('SELECT * FROM upload_sessions WHERE id = ? AND owner_id = ?').bind(sessionId, user.id).first();
      if (!sess) return jsonResponse({ ok: false, error: '复制分片会话不存在或已过期', expired: true }, 404);

      const chunkSize = Number(sess.chunk_size);
      const totalSize = Number(sess.size);
      const start = (partNumber - 1) * chunkSize;
      const end = Math.min(totalSize, start + chunkSize) - 1;
      const expectedLen = end - start + 1;
      if (start >= totalSize || expectedLen <= 0) {
        return jsonResponse({ ok: false, error: '分片范围越界' }, 400);
      }

      let chunkBytes;
      let lastSrcErr;
      for (let srcTry = 0; srcTry < 2; srcTry++) {
        try {
          const srcChannel = await resolveFileChannel(db, env, row);
          const rangeReq = new Request(request.url, { headers: { Range: `bytes=${start}-${end}` } });
          const dl = await downloadFromChannel({ env, channel: srcChannel, fileRow: row, request: rangeReq });
          if (!dl) return jsonResponse({ ok: false, error: '原存储渠道中未找到该文件' }, 404);
          if (dl.status === 206) {
            chunkBytes = new Uint8Array(await new Response(dl.body).arrayBuffer());
          } else {
            // Source ignored Range header: stream only up to `end + 1` bytes and cancel to avoid Worker OOM
            const stream = new Response(dl.body).body;
            const reader = stream.getReader();
            const out = new Uint8Array(expectedLen);
            let offset = 0;
            let written = 0;
            try {
              while (written < expectedLen) {
                const { value, done } = await reader.read();
                if (done || !value) break;
                const chunkEnd = offset + value.byteLength;
                if (chunkEnd > start) {
                  const sliceStart = Math.max(0, start - offset);
                  const sliceEnd = Math.min(value.byteLength, end + 1 - offset);
                  if (sliceEnd > sliceStart) {
                    const partSlice = value.subarray(sliceStart, sliceEnd);
                    out.set(partSlice, written);
                    written += partSlice.byteLength;
                  }
                }
                offset = chunkEnd;
                if (offset > end) break;
              }
            } finally {
              await reader.cancel().catch(() => {});
            }
            chunkBytes = written === expectedLen ? out : out.subarray(0, written);
          }
          lastSrcErr = null;
          break;
        } catch (err) {
          lastSrcErr = err;
          if (srcTry === 0) await new Promise((r) => setTimeout(r, 350));
        }
      }
      if (lastSrcErr) {
        return jsonResponse({ ok: false, error: `读取源分片失败: ${lastSrcErr.message || ''}` }, 502);
      }

      let part;
      let lastDstErr;
      for (let dstTry = 0; dstTry < 2; dstTry++) {
        try {
          if (sess.channel_type === 'r2') {
            if (!env.R2_BUCKET) return jsonResponse({ ok: false, error: 'R2_BUCKET 未绑定' }, 400);
            part = await env.R2_BUCKET.resumeMultipartUpload(sess.storage_key, sess.upload_id).uploadPart(partNumber, chunkBytes);
          } else if (sess.channel_type === 'onedrive') {
            part = await uploadOneDrivePart({
              uploadUrl: sess.upload_id,
              partNumber,
              start,
              end: start + chunkBytes.byteLength - 1,
              totalSize,
              body: chunkBytes,
              contentLength: chunkBytes.byteLength,
            });
          } else if (sess.channel_type === 'gdrive' || sess.channel_type === 'gdrive_shared') {
            part = await uploadGDrivePart({
              uploadUrl: sess.upload_id,
              partNumber,
              start,
              end: start + chunkBytes.byteLength - 1,
              totalSize,
              body: chunkBytes,
              contentLength: chunkBytes.byteLength,
            });
          } else {
            const targetCh = await resolveUploadChannel(db, env, sess.channel_id);
            part = await uploadS3Part({ channel: targetCh, storageKey: sess.storage_key, uploadId: sess.upload_id, partNumber, bytes: chunkBytes });
          }
          lastDstErr = null;
          break;
        } catch (err) {
          lastDstErr = err;
          const msg = err?.message || '';
          const expired = Boolean(err?.expired) || /NoSuchUpload|not found|expired/i.test(msg);
          if (expired || dstTry > 0) break;
          await new Promise((r) => setTimeout(r, 350));
        }
      }
      if (lastDstErr) {
        const msg = lastDstErr?.message || '目标分片写入失败';
        const expired = Boolean(lastDstErr?.expired) || /NoSuchUpload|not found|expired/i.test(msg);
        if (expired) {
          await db.prepare('DELETE FROM upload_parts WHERE session_id = ?').bind(sess.id).run();
          await db.prepare('DELETE FROM upload_sessions WHERE id = ?').bind(sess.id).run();
        }
        return jsonResponse({ ok: false, error: msg, expired }, expired ? 404 : 502);
      }

      await db
        .prepare('INSERT OR REPLACE INTO upload_parts (session_id, part_number, etag, size, item_id) VALUES (?, ?, ?, ?, ?)')
        .bind(sess.id, Number(part.partNumber), String(part.etag), chunkBytes.byteLength, part.itemId || '')
        .run();

      return jsonResponse({ ok: true, partNumber: part.partNumber, etag: part.etag, size: chunkBytes.byteLength, itemId: part.itemId || '' });
    }

    if (sub === 'copy' && method === 'POST') {
      const body = await readJson(request);
      const targetChannelId = body?.channel_id ? Number(body.channel_id) : null;
      const targetFolderId =
        body && Object.prototype.hasOwnProperty.call(body, 'folder_id')
          ? (body.folder_id ? Number(body.folder_id) || null : null)
          : (row.folder_id ? Number(row.folder_id) : null);

      if (targetFolderId) {
        const tf = await db.prepare('SELECT id FROM folders WHERE id = ?').bind(targetFolderId).first();
        if (!tf) return jsonResponse({ ok: false, error: '目标文件夹不存在' }, 404);
      }
      let targetChannel;
      try {
        targetChannel = await resolveUploadChannel(db, env, targetChannelId);
      } catch (err) {
        return jsonResponse({ ok: false, error: err.message }, 400);
      }
      try {
        const copied = await copySingleFileToChannel({ db, env, user, fileRow: row, targetChannel, targetFolderId });
        return jsonResponse({ ok: true, file: copied }, 201);
      } catch (err) {
        const isBig = /超过 80 MB/.test(err.message || '');
        return jsonResponse({ ok: false, error: err.message || '复制文件失败' }, isBig ? 413 : 502);
      }
    }

    if (sub === 'content' && method === 'PUT') {
      if (user.role !== 'admin' && row.owner_id && Number(row.owner_id) !== user.id) {
        return jsonResponse({ ok: false, error: '无权编辑此文件' }, 403);
      }
      const editableRaw = await getSetting(db, 'editable_ext', 'txt,md,json,yml,yaml,xml,csv,ini,conf,cfg,env,key,log,toml');
      const allowedSet = new Set(editableRaw.toLowerCase().split(',').map((s) => s.trim()).filter(Boolean));
      const ext = getExtension(row.original_name);
      if (!ext || !allowedSet.has(ext)) {
        return jsonResponse({ ok: false, error: `后缀 .${ext || '(无)'} 未在管理员允许的在线编辑列表中` }, 403);
      }
      const body = await readJson(request);
      if (!body || typeof body.content !== 'string') {
        return jsonResponse({ ok: false, error: '缺少文本内容 content' }, 400);
      }
      const bytes = new TextEncoder().encode(body.content);
      if (bytes.byteLength > 5 * 1024 * 1024) {
        return jsonResponse({ ok: false, error: '在线编辑单文件上限为 5 MB' }, 413);
      }
      try {
        const channel = await resolveFileChannel(db, env, row);
        const stored = await uploadToChannel({
          env,
          channel,
          key: chooseObjectName(channel, row.original_name, row.saved_name),
          bytes,
          filename: row.original_name,
          mimeType: row.mime_type || 'text/plain; charset=utf-8',
        });
        // For immutable backends (e.g. Telegram) where storage_key changes, clean up old object best-effort
        if (stored.storageKey !== row.storage_key) {
          await removeFromChannel({ env, channel, fileRow: row }).catch(() => {});
        }
        await db
          .prepare('UPDATE files SET size = ?, storage_key = ?, storage_meta = ? WHERE id = ?')
          .bind(bytes.byteLength, stored.storageKey, JSON.stringify(stored.meta || {}), id)
          .run();
        return jsonResponse({ ok: true, file: { id, size: bytes.byteLength } });
      } catch (err) {
        return jsonResponse({ ok: false, error: err.message || '保存文件失败' }, 502);
      }
    }

    if (sub === 'download' && method === 'GET') {
      const inline = url.searchParams.get('inline') === '1';
      try {
        const channel = await resolveFileChannel(db, env, row);
        const data = await downloadFromChannel({ env, channel, fileRow: row, request });
        if (!data) return jsonResponse({ ok: false, error: '存储渠道中未找到该文件' }, 404);
        const headers = new Headers(data.headers || {});
        headers.set('Content-Type', row.mime_type || data.mimeType || 'application/octet-stream');
        if (data.size || row.size) headers.set('Content-Length', String(data.size || row.size));
        headers.set('X-Content-Type-Options', 'nosniff');
        headers.set('Content-Disposition', buildContentDisposition(row.original_name, row.saved_name, inline));
        return new Response(data.body, { status: data.status || 200, headers });
      } catch (err) {
        return jsonResponse({ ok: false, error: err.message || '下载失败' }, 502);
      }
    }

    if (!sub && method === 'PATCH') {
      if (user.role !== 'admin' && row.owner_id && Number(row.owner_id) !== user.id) {
        return jsonResponse({ ok: false, error: '无权修改此文件' }, 403);
      }
      const body = await readJson(request);
      let nextFolderId = row.folder_id;
      if (body && Object.prototype.hasOwnProperty.call(body, 'folder_id')) {
        if (body.folder_id === null || body.folder_id === '' || Number(body.folder_id) === 0) {
          nextFolderId = null;
        } else {
          const targetFolder = await db.prepare('SELECT id FROM folders WHERE id = ?').bind(Number(body.folder_id)).first();
          if (!targetFolder) return jsonResponse({ ok: false, error: '目标文件夹不存在' }, 404);
          nextFolderId = Number(targetFolder.id);
        }
      }
      let nextDirect = Number(row.direct_enabled) === 1 ? 1 : 0;
      if (body && typeof body.direct_enabled === 'boolean') {
        nextDirect = body.direct_enabled ? 1 : 0;
      }
      let nextOrigName = row.original_name;
      if (body && typeof body.original_name === 'string') {
        const candidate = safeBaseName(body.original_name.trim());
        if (!candidate || candidate === '.' || candidate === '..') {
          return jsonResponse({ ok: false, error: '请输入有效的文件名' }, 400);
        }
        const ext = getExtension(candidate);
        if (ext && BLOCKED_EXTENSIONS.has(ext)) {
          return jsonResponse({ ok: false, error: '不允许修改为该后缀的危险文件' }, 400);
        }
        nextOrigName = candidate;
      }
      let curStorageKey = row.storage_key;
      let curStorageMeta = row.storage_meta || '{}';
      const prevFolderId = row.folder_id ? Number(row.folder_id) : null;
      const nextFidNum = nextFolderId ? Number(nextFolderId) : null;
      const nextSync = nextFidNum ? await resolveSyncedFolderInfo(db, nextFidNum) : null;
      const movingIntoSameChanSyncDir = Boolean(nextSync && Number(row.channel_id || 0) === Number(nextSync.channelId));
      const needRemoteSync = Number(row.imported) === 1 || movingIntoSameChanSyncDir;
      let nextImported = movingIntoSameChanSyncDir ? 1 : Number(row.imported || 0);
      if (needRemoteSync && (nextOrigName !== row.original_name || nextFidNum !== prevFolderId)) {
        const channel = await resolveFileChannel(db, env, row).catch(() => null);
        if (channel) {
          let workingRow = { ...row, storage_key: curStorageKey, storage_meta: curStorageMeta };
          if (nextOrigName !== row.original_name) {
            const renamed = await renameFileInChannel({ env, channel, fileRow: workingRow, newName: nextOrigName }).catch(() => null);
            if (renamed) {
              curStorageKey = renamed.storageKey || curStorageKey;
              curStorageMeta = JSON.stringify(renamed.meta || {});
              workingRow = { ...workingRow, original_name: nextOrigName, storage_key: curStorageKey, storage_meta: curStorageMeta };
            }
          }
          if (nextFidNum !== prevFolderId) {
            const targetRelParts = movingIntoSameChanSyncDir ? nextSync.relParts : await getSyncedRelParts(db, nextFidNum);
            const moved = await moveFileInChannel({ env, channel, fileRow: workingRow, targetRelParts }).catch(() => null);
            if (moved) {
              curStorageKey = moved.storageKey || curStorageKey;
              curStorageMeta = JSON.stringify(moved.meta || {});
            }
          }
        }
      }
      await db
        .prepare('UPDATE files SET original_name = ?, folder_id = ?, direct_enabled = ?, storage_key = ?, storage_meta = ?, imported = ? WHERE id = ?')
        .bind(nextOrigName, nextFolderId, nextDirect, curStorageKey, curStorageMeta, nextImported, id)
        .run();
      return jsonResponse({
        ok: true,
        file: {
          id,
          original_name: nextOrigName,
          folder_id: nextFolderId,
          direct_enabled: nextDirect === 1,
          url: `file/${id}/${encodeURIComponent(nextOrigName)}`,
        },
      });
    }

    if (!sub && method === 'DELETE') {
      if (user.role !== 'admin' && row.owner_id && Number(row.owner_id) !== user.id) {
        return jsonResponse({ ok: false, error: '无权删除此文件' }, 403);
      }
      try {
        const channel = await resolveFileChannel(db, env, row);
        await removeFromChannel({ env, channel, fileRow: row });
      } catch {
        // Ignore remote deletion error so DB metadata can still be cleaned up
      }
      await db.prepare('DELETE FROM shares WHERE file_id = ?').bind(id).run();
      await db.prepare('DELETE FROM files WHERE id = ?').bind(id).run();
      return jsonResponse({ ok: true, deleted_id: id });
    }
  }

  // Shares (authenticated)
  if (path === '/api/shares' && method === 'GET') {
    const query =
      user.role === 'admin'
        ? `SELECT s.id, s.code, s.file_id, s.folder_id, s.expires_at, s.views, s.downloads, s.created_at,
                  (s.password_hash != '') AS has_password, f.original_name, f.size, fo.name AS folder_name
           FROM shares s
           LEFT JOIN files f ON f.id = s.file_id
           LEFT JOIN folders fo ON fo.id = s.folder_id
           WHERE (s.folder_id IS NOT NULL AND fo.id IS NOT NULL) OR (s.file_id > 0 AND f.id IS NOT NULL)
           ORDER BY s.id DESC LIMIT 200`
        : `SELECT s.id, s.code, s.file_id, s.folder_id, s.expires_at, s.views, s.downloads, s.created_at,
                  (s.password_hash != '') AS has_password, f.original_name, f.size, fo.name AS folder_name
           FROM shares s
           LEFT JOIN files f ON f.id = s.file_id
           LEFT JOIN folders fo ON fo.id = s.folder_id
           WHERE s.owner_id = ? AND ((s.folder_id IS NOT NULL AND fo.id IS NOT NULL) OR (s.file_id > 0 AND f.id IS NOT NULL))
           ORDER BY s.id DESC LIMIT 200`;
    const stmt = user.role === 'admin' ? db.prepare(query) : db.prepare(query).bind(user.id);
    const { results } = await stmt.all();
    return jsonResponse({
      ok: true,
      shares: (results || []).map((s) => {
        const isFolder = Number(s.folder_id || 0) > 0;
        return {
          ...s,
          id: Number(s.id),
          type: isFolder ? 'folder' : 'file',
          file_id: Number(s.file_id || 0),
          folder_id: isFolder ? Number(s.folder_id) : null,
          original_name: isFolder ? s.folder_name : s.original_name,
          size: isFolder ? 0 : Number(s.size || 0),
          views: Number(s.views),
          downloads: Number(s.downloads),
          has_password: Boolean(s.has_password),
          share_url: `/s/${s.code}`,
        };
      }),
    });
  }

  if (path === '/api/shares' && method === 'POST') {
    const body = await readJson(request);
    const folderId = Number(body?.folder_id || 0);
    const fileId = folderId > 0 ? 0 : Number(body?.file_id || 0);
    if (folderId > 0) {
      const folder = await db.prepare('SELECT id, name FROM folders WHERE id = ?').bind(folderId).first();
      if (!folder) return jsonResponse({ ok: false, error: '文件夹不存在' }, 404);
    } else {
      const file = await db.prepare('SELECT id, original_name FROM files WHERE id = ?').bind(fileId).first();
      if (!file) return jsonResponse({ ok: false, error: '文件不存在' }, 404);
    }

    const password = String(body?.password || '').trim();
    const passwordHash = password ? await hashPassword(password) : '';
    const expiresAt = computeExpiry(body?.expires_in);
    const code = randomCode(8);
    const now = nowIso();

    const res = await db
      .prepare(
        'INSERT INTO shares (code, file_id, folder_id, owner_id, password_hash, expires_at, views, downloads, created_at) VALUES (?, ?, ?, ?, ?, ?, 0, 0, ?)'
      )
      .bind(code, fileId, folderId > 0 ? folderId : null, user.id, passwordHash, expiresAt, now)
      .run();

    return jsonResponse({
      ok: true,
      share: {
        id: Number(res.meta?.last_row_id || 0),
        code,
        type: folderId > 0 ? 'folder' : 'file',
        file_id: fileId,
        folder_id: folderId > 0 ? folderId : null,
        has_password: Boolean(password),
        expires_at: expiresAt,
        share_url: `/s/${code}`,
        share_url_with_pwd: password ? `/s/${code}?pwd=${encodeURIComponent(password)}` : `/s/${code}`,
        created_at: now,
      },
    });
  }

  const shareDelMatch = path.match(/^\/api\/shares\/(\d+)$/);
  if (shareDelMatch && method === 'DELETE') {
    const id = Number(shareDelMatch[1]);
    const share = await db.prepare('SELECT * FROM shares WHERE id = ?').bind(id).first();
    if (!share) return jsonResponse({ ok: false, error: '分享不存在' }, 404);
    if (user.role !== 'admin' && Number(share.owner_id) !== user.id) {
      return jsonResponse({ ok: false, error: '无权撤销此分享' }, 403);
    }
    await db.prepare('DELETE FROM shares WHERE id = ?').bind(id).run();
    return jsonResponse({ ok: true });
  }

  // --- Admin Routes ---
  if (path.startsWith('/api/admin/')) {
    if (user.role !== 'admin') return jsonResponse({ ok: false, error: '需要管理员权限' }, 403);

    if (path === '/api/admin/stats' && method === 'GET') {
      const filesStat = await db
        .prepare(
          `SELECT COUNT(*) AS cnt, COALESCE(SUM(f.size), 0) AS total_size
           FROM files f LEFT JOIN channels c ON c.id = f.channel_id
           WHERE (c.id IS NULL OR c.enabled = 1)`
        )
        .first();
      const usersStat = await db.prepare('SELECT COUNT(*) AS cnt FROM users').first();
      const sharesStat = await db
        .prepare('SELECT COUNT(*) AS cnt, COALESCE(SUM(views), 0) AS views, COALESCE(SUM(downloads), 0) AS downloads FROM shares')
        .first();
      const { results: byChannel } = await db
        .prepare(
          `SELECT f.channel_type, COUNT(*) AS cnt, COALESCE(SUM(f.size), 0) AS total_size
           FROM files f LEFT JOIN channels c ON c.id = f.channel_id
           WHERE (c.id IS NULL OR c.enabled = 1)
           GROUP BY f.channel_type`
        )
        .all();
      return jsonResponse({
        ok: true,
        stats: {
          files: Number(filesStat?.cnt || 0),
          total_size: Number(filesStat?.total_size || 0),
          users: Number(usersStat?.cnt || 0),
          shares: Number(sharesStat?.cnt || 0),
          views: Number(sharesStat?.views || 0),
          downloads: Number(sharesStat?.downloads || 0),
          by_channel: (byChannel || []).map((r) => ({
            channel_type: r.channel_type,
            count: Number(r.cnt),
            size: Number(r.total_size),
          })),
        },
      });
    }

    // Users CRUD
    if (path === '/api/admin/users' && method === 'GET') {
      const { results } = await db
        .prepare('SELECT id, username, nickname, email, role, enabled, created_at FROM users ORDER BY id ASC')
        .all();
      return jsonResponse({
        ok: true,
        users: (results || []).map((u) => ({
          ...u,
          id: Number(u.id),
          nickname: u.nickname || '',
          email: u.email || '',
          enabled: Number(u.enabled) === 1,
        })),
      });
    }

    if (path === '/api/admin/users' && method === 'POST') {
      const body = await readJson(request);
      const username = String(body?.username || '').trim();
      const password = String(body?.password || '');
      const role = body?.role === 'admin' ? 'admin' : 'user';
      if (username.length < 2 || password.length < 6) {
        return jsonResponse({ ok: false, error: '用户名至少 2 位，密码至少 6 位' }, 400);
      }
      const exists = await db.prepare('SELECT id FROM users WHERE username = ?').bind(username).first();
      if (exists) return jsonResponse({ ok: false, error: '用户名已存在' }, 409);

      const passwordHash = await hashPassword(password);
      const res = await db
        .prepare('INSERT INTO users (username, password_hash, role, enabled, created_at) VALUES (?, ?, ?, 1, ?)')
        .bind(username, passwordHash, role, nowIso())
        .run();
      return jsonResponse({ ok: true, id: Number(res.meta?.last_row_id || 0), username, role }, 201);
    }

    const userActionMatch = path.match(/^\/api\/admin\/users\/(\d+)\/(reset-password|email-reset-link)$/);
    if (userActionMatch && method === 'POST') {
      const uid = Number(userActionMatch[1]);
      const action = userActionMatch[2];
      const existing = await db.prepare('SELECT * FROM users WHERE id = ?').bind(uid).first();
      if (!existing) return jsonResponse({ ok: false, error: '用户不存在' }, 404);

      if (action === 'reset-password') {
        if (existing.email) {
          return jsonResponse({ ok: false, error: '该用户已绑定邮箱，请引导用户通过登录页「找回密码」自行重置' }, 400);
        }
        const body = await readJson(request);
        const newPassword = String(body?.new_password || '');
        if (newPassword.length < 6) {
          return jsonResponse({ ok: false, error: '新密码长度至少 6 位' }, 400);
        }
        const nextHash = await hashPassword(newPassword);
        await db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').bind(nextHash, uid).run();
        return jsonResponse({ ok: true });
      }

      if (action === 'email-reset-link') {
        if (!existing.email) {
          return jsonResponse({ ok: false, error: '该用户尚未绑定邮箱，可直接登录在「基本资料」中绑定' }, 400);
        }
        await db
          .prepare("UPDATE email_tokens SET used = 1 WHERE user_id = ? AND purpose = 'admin_email_reset' AND used = 0")
          .bind(uid)
          .run();
        const resetToken = randomHex(16);
        const expiresAt = futureIso(24 * 60 * 60 * 1000);
        await db
          .prepare('INSERT INTO email_tokens (user_id, purpose, email, code, expires_at, used, attempts, created_at) VALUES (?, ?, ?, ?, ?, 0, 0, ?)')
          .bind(uid, 'admin_email_reset', existing.email, resetToken, expiresAt, nowIso())
          .run();
        return jsonResponse({
          ok: true,
          token: resetToken,
          reset_url: `/reset-email/${resetToken}`,
          expires_at: expiresAt,
        });
      }
    }

    const userMatch = path.match(/^\/api\/admin\/users\/(\d+)$/);
    if (userMatch) {
      const uid = Number(userMatch[1]);
      if (method === 'PATCH') {
        const body = await readJson(request);
        const existing = await db.prepare('SELECT * FROM users WHERE id = ?').bind(uid).first();
        if (!existing) return jsonResponse({ ok: false, error: '用户不存在' }, 404);
        const role = body?.role ? (body.role === 'admin' ? 'admin' : 'user') : existing.role;
        const enabled = typeof body?.enabled === 'boolean' ? (body.enabled ? 1 : 0) : existing.enabled;
        const passwordHash = body?.password ? await hashPassword(String(body.password)) : existing.password_hash;
        await db
          .prepare('UPDATE users SET role = ?, enabled = ?, password_hash = ? WHERE id = ?')
          .bind(role, enabled, passwordHash, uid)
          .run();
        return jsonResponse({ ok: true });
      }
      if (method === 'DELETE') {
        if (uid === user.id) return jsonResponse({ ok: false, error: '不能删除当前登录管理员' }, 400);
        await db.prepare('DELETE FROM users WHERE id = ?').bind(uid).run();
        return jsonResponse({ ok: true });
      }
    }

    // Channels CRUD + Test + Sync/Unimport
    if (path === '/api/admin/channels' && method === 'GET') {
      const { results } = await db.prepare('SELECT * FROM channels ORDER BY is_default DESC, id ASC').all();
      const { results: usageRows } = await db
        .prepare(
          'SELECT channel_id, COUNT(*) AS cnt, COALESCE(SUM(size), 0) AS total_size, SUM(CASE WHEN imported = 1 THEN 1 ELSE 0 END) AS imported_cnt FROM files GROUP BY channel_id'
        )
        .all();
      const usageMap = new Map(
        (usageRows || []).map((u) => [
          u.channel_id ? Number(u.channel_id) : 0,
          { file_count: Number(u.cnt || 0), used_bytes: Number(u.total_size || 0), imported_count: Number(u.imported_cnt || 0) },
        ])
      );
      return jsonResponse({
        ok: true,
        supported_types: SUPPORTED_CHANNEL_TYPES,
        channels: (results || []).map((r) => {
          const parsed = parseChannelRow(r);
          const usage = usageMap.get(parsed.id) || { file_count: 0, used_bytes: 0, imported_count: 0 };
          const quotaGb = Math.max(0, Number(parsed.config?.quotaGb || 0) || 0);
          return {
            ...parsed,
            config: maskChannelConfig(parsed.type, parsed.config),
            file_count: usage.file_count,
            used_bytes: usage.used_bytes,
            imported_count: usage.imported_count,
            quota_gb: quotaGb,
          };
        }),
      });
    }

    if (path === '/api/admin/channels' && method === 'POST') {
      const body = await readJson(request);
      const name = String(body?.name || '').trim();
      const type = String(body?.type || '').trim().toLowerCase();
      const config = body?.config && typeof body.config === 'object' ? body.config : {};
      const isDefault = body?.is_default ? 1 : 0;
      const enabled = body?.enabled === false ? 0 : 1;

      if (!name || !SUPPORTED_CHANNEL_TYPES.includes(type)) {
        return jsonResponse({ ok: false, error: `请填写渠道名称和有效类型 (${SUPPORTED_CHANNEL_TYPES.join('/')})` }, 400);
      }
      if (isDefault) await db.prepare('UPDATE channels SET is_default = 0').run();
      const res = await db
        .prepare('INSERT INTO channels (name, type, config_json, is_default, enabled, created_at) VALUES (?, ?, ?, ?, ?, ?)')
        .bind(name, type, JSON.stringify(config), isDefault, enabled, nowIso())
        .run();
      return jsonResponse({ ok: true, id: Number(res.meta?.last_row_id || 0) }, 201);
    }

    const chanTestMatch = path.match(/^\/api\/admin\/channels\/(\d+)\/test$/);
    if (chanTestMatch && method === 'POST') {
      const row = await db.prepare('SELECT * FROM channels WHERE id = ?').bind(Number(chanTestMatch[1])).first();
      if (!row) return jsonResponse({ ok: false, error: '渠道不存在' }, 404);
      const result = await testChannel({ env, channel: parseChannelRow(row) });
      return jsonResponse(
        result.ok ? result : { ...result, error: result.message || '连接测试失败' },
        result.ok ? 200 : 400
      );
    }

    const chanSyncMatch = path.match(/^\/api\/admin\/channels\/(\d+)\/(sync|unimport)$/);
    if (chanSyncMatch && method === 'POST') {
      const cid = Number(chanSyncMatch[1]);
      const action = chanSyncMatch[2];
      const row = await db.prepare('SELECT * FROM channels WHERE id = ?').bind(cid).first();
      if (!row) return jsonResponse({ ok: false, error: '存储渠道不存在' }, 404);
      const channel = parseChannelRow(row);

      if (action === 'unimport') {
        const { results: impFiles } = await db
          .prepare('SELECT id FROM files WHERE channel_id = ? AND imported = 1')
          .bind(cid)
          .all();
        const fileIds = (impFiles || []).map((f) => Number(f.id));
        for (const fid of fileIds) {
          await db.prepare('DELETE FROM shares WHERE file_id = ?').bind(fid).run();
        }
        const delFilesRes = await db.prepare('DELETE FROM files WHERE channel_id = ? AND imported = 1').bind(cid).run();
        const removedFiles = Number(delFilesRes.meta?.changes ?? fileIds.length);

        // Clean up empty folders that were created during import (leave any non-empty folders intact)
        let removedFolders = 0;
        for (let pass = 0; pass < 30; pass++) {
          const { results: emptyImp } = await db
            .prepare(
              `SELECT fo.id FROM folders fo
               WHERE fo.imported = 1
                 AND NOT EXISTS (SELECT 1 FROM files fi WHERE fi.folder_id = fo.id)
                 AND NOT EXISTS (SELECT 1 FROM folders ch WHERE ch.parent_id = fo.id)`
            )
            .all();
          if (!emptyImp || emptyImp.length === 0) break;
          for (const ef of emptyImp) {
            await db.prepare('DELETE FROM shares WHERE folder_id = ?').bind(Number(ef.id)).run();
            await db.prepare('DELETE FROM folders WHERE id = ?').bind(Number(ef.id)).run();
            removedFolders++;
          }
        }
        return jsonResponse({ ok: true, removed_files: removedFiles, removed_folders: removedFolders });
      }

      const body = await readJson(request);
      const targetFolderId = body?.folder_id ? Number(body.folder_id) || null : null;
      if (targetFolderId) {
        const tf = await db.prepare('SELECT id, channel_id FROM folders WHERE id = ?').bind(targetFolderId).first();
        if (!tf) return jsonResponse({ ok: false, error: '目标文件夹不存在' }, 404);
        if (!tf.channel_id) {
          await db.prepare('UPDATE folders SET channel_id = ? WHERE id = ?').bind(cid, targetFolderId).run();
        }
      }

      const maxScan = 1000;
      let remoteEntries;
      try {
        remoteEntries = await listChannelFiles({ env, channel, maxItems: maxScan });
      } catch (err) {
        return jsonResponse({ ok: false, error: err.message || '扫描存储渠道失败' }, 400);
      }

      const remoteKeySet = new Set((remoteEntries || []).map((e) => String(e?.storageKey || '')).filter(Boolean));
      const { results: existingRows } = await db
        .prepare('SELECT id, storage_key FROM files WHERE channel_id = ?')
        .bind(cid)
        .all();

      // Prune files that were deleted directly in the remote storage channel (only when full scan completed under maxScan)
      let prunedFiles = 0;
      let prunedFolders = 0;
      const existingKeys = new Set();
      const canPrune = (remoteEntries || []).length < maxScan;
      for (const r of existingRows || []) {
        const sk = String(r.storage_key || '');
        if (canPrune && sk && !remoteKeySet.has(sk)) {
          await db.prepare('DELETE FROM shares WHERE file_id = ?').bind(Number(r.id)).run();
          await db.prepare('DELETE FROM files WHERE id = ?').bind(Number(r.id)).run();
          prunedFiles++;
        } else if (sk) {
          existingKeys.add(sk);
        }
      }
      if (prunedFiles > 0) {
        for (let pass = 0; pass < 30; pass++) {
          const { results: emptyImp } = await db
            .prepare(
              `SELECT fo.id FROM folders fo
               WHERE fo.imported = 1
                 AND (fo.channel_id = ? OR fo.channel_id IS NULL)
                 AND NOT EXISTS (SELECT 1 FROM files fi WHERE fi.folder_id = fo.id)
                 AND NOT EXISTS (SELECT 1 FROM folders ch WHERE ch.parent_id = fo.id)`
            )
            .bind(cid)
            .all();
          if (!emptyImp || emptyImp.length === 0) break;
          for (const ef of emptyImp) {
            await db.prepare('DELETE FROM shares WHERE folder_id = ?').bind(Number(ef.id)).run();
            await db.prepare('DELETE FROM folders WHERE id = ?').bind(Number(ef.id)).run();
            prunedFolders++;
          }
        }
      }

      const { results: allFolders } = await db.prepare('SELECT id, name, parent_id FROM folders').all();
      const folderMap = new Map();
      for (const fo of allFolders || []) {
        folderMap.set(`${fo.parent_id ? Number(fo.parent_id) : 0}:${fo.name}`, Number(fo.id));
      }

      let createdFolders = 0;
      const ensureImportDir = async (dirParts) => {
        let parentId = targetFolderId;
        for (const rawPart of dirParts) {
          const part = String(rawPart || '').trim().slice(0, 120);
          if (!part || part === '.' || part === '..') continue;
          const mapKey = `${parentId || 0}:${part}`;
          if (folderMap.has(mapKey)) {
            parentId = folderMap.get(mapKey);
            continue;
          }
          const ins = await db
            .prepare('INSERT INTO folders (name, parent_id, owner_id, imported, channel_id, created_at) VALUES (?, ?, ?, 1, ?, ?)')
            .bind(part, parentId, user.id, cid, nowIso())
            .run();
          const newFid = Number(ins.meta?.last_row_id || 0);
          folderMap.set(mapKey, newFid);
          parentId = newFid;
          createdFolders++;
        }
        return parentId;
      };

      let importedFiles = 0;
      let skippedFiles = 0;
      const now = nowIso();
      for (const entry of remoteEntries || []) {
        const storageKey = String(entry?.storageKey || '');
        if (!storageKey || existingKeys.has(storageKey)) {
          skippedFiles++;
          continue;
        }
        const relParts = String(entry.path || entry.name || '').split('/').filter(Boolean);
        const origName = safeBaseName(entry.name || relParts[relParts.length - 1] || 'file');
        if (!origName || origName === '.' || origName === '..') {
          skippedFiles++;
          continue;
        }
        const ext = getExtension(origName);
        if (ext && BLOCKED_EXTENSIONS.has(ext)) {
          skippedFiles++;
          continue;
        }
        const dirParts = relParts.length > 1 ? relParts.slice(0, -1) : [];
        const destFolderId = dirParts.length ? await ensureImportDir(dirParts) : targetFolderId;
        const savedName = generateSavedName(origName);
        const mime = guessMimeType(origName, entry.mimeType || '');
        const metaJson = JSON.stringify({ ...(entry.meta || {}), imported: true });

        await db
          .prepare(
            `INSERT INTO files (original_name, saved_name, size, mime_type, folder_id, owner_id, channel_id, channel_type, storage_key, storage_meta, imported, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`
          )
          .bind(
            origName,
            savedName,
            Math.max(0, Number(entry.size || 0)),
            mime,
            destFolderId,
            user.id,
            channel.id,
            channel.type,
            storageKey,
            metaJson,
            now
          )
          .run();

        existingKeys.add(storageKey);
        importedFiles++;
      }

      return jsonResponse({
        ok: true,
        total_scanned: (remoteEntries || []).length,
        imported_files: importedFiles,
        skipped_files: skippedFiles,
        created_folders: createdFolders,
        pruned_files: prunedFiles,
        pruned_folders: prunedFolders,
      });
    }

    const chanMatch = path.match(/^\/api\/admin\/channels\/(\d+)$/);
    if (chanMatch) {
      const cid = Number(chanMatch[1]);
      const existing = await db.prepare('SELECT * FROM channels WHERE id = ?').bind(cid).first();
      if (!existing) return jsonResponse({ ok: false, error: '渠道不存在' }, 404);

      if (method === 'PATCH') {
        const body = await readJson(request);
        const parsed = parseChannelRow(existing);
        const name = body?.name ? String(body.name).trim() : parsed.name;
        const enabled = typeof body?.enabled === 'boolean' ? (body.enabled ? 1 : 0) : existing.enabled;
        const isDefault = typeof body?.is_default === 'boolean' ? (body.is_default ? 1 : 0) : existing.is_default;
        let nextConfig = parsed.config;
        if (body?.config && typeof body.config === 'object') {
          nextConfig = { ...parsed.config };
          const secretKeys = new Set(['botToken', 'secretAccessKey', 'password', 'token', 'clientSecret', 'refreshToken', 'dirPassword', 'cookie', 'authorization', 'accessToken']);
          for (const [k, v] of Object.entries(body.config)) {
            if (typeof v === 'string' && (v.includes('****') || (secretKeys.has(k) && v.trim() === ''))) continue;
            nextConfig[k] = v;
          }
        }
        if (isDefault) await db.prepare('UPDATE channels SET is_default = 0').run();
        await db
          .prepare('UPDATE channels SET name = ?, config_json = ?, is_default = ?, enabled = ? WHERE id = ?')
          .bind(name, JSON.stringify(nextConfig), isDefault, enabled, cid)
          .run();
        return jsonResponse({ ok: true });
      }

      if (method === 'DELETE') {
        await db.prepare('DELETE FROM channels WHERE id = ?').bind(cid).run();
        return jsonResponse({ ok: true });
      }
    }

    // Settings (update-file compatible API settings + site title + SMTP)
    if (path === '/api/admin/settings' && method === 'GET') {
      const settings = await getAllSettings(db);
      return jsonResponse({ ok: true, settings: maskAdminSettings(settings) });
    }

    if (path === '/api/admin/smtp/test' && method === 'POST') {
      const body = await readJson(request);
      const to = String(body?.to || '').trim();
      if (!isValidEmail(to)) return jsonResponse({ ok: false, error: '请输入有效的测试收件邮箱' }, 400);
      const siteTitle = await getSetting(db, 'site_title', env.SITE_TITLE || 'Cloudflare-File 私有云盘');
      const overrideConfig = body?.smtp_host !== undefined
        ? {
            forceEnabled: true,
            smtp_host: body.smtp_host,
            smtp_port: body.smtp_port,
            smtp_secure: body.smtp_secure,
            smtp_user: body.smtp_user,
            smtp_pass: body.smtp_pass,
            smtp_from: body.smtp_from,
            smtp_from_name: body.smtp_from_name,
          }
        : null;
      try {
        await sendMail({
          db,
          env,
          to,
          subject: `[${siteTitle}] SMTP 测试邮件`,
          html: `<p>这是一封来自 <strong>${siteTitle}</strong> 的 SMTP 测试邮件。</p><p>如果您收到此邮件，说明 SMTP 邮件发送配置已正常工作。</p><p>发送时间：${nowIso()} UTC</p>`,
          overrideConfig,
        });
        return jsonResponse({ ok: true, message: `测试邮件已发送至 ${to}` });
      } catch (err) {
        return jsonResponse({ ok: false, error: err.message || '测试邮件发送失败' }, 400);
      }
    }

    if (path === '/api/admin/settings' && method === 'PUT') {
      const body = await readJson(request);
      if (body?.regen_token) {
        const newToken = randomHex(24);
        await setSetting(db, 'api_token', newToken);
        return jsonResponse({ ok: true, api_token: newToken });
      }
      if (body?.api_token !== undefined) {
        const tok = String(body.api_token).trim();
        if (tok.length < 12) return jsonResponse({ ok: false, error: 'API Token 长度至少 12 位' }, 400);
        await setSetting(db, 'api_token', tok);
      }
      if (body?.api_enabled !== undefined) {
        await setSetting(db, 'api_enabled', body.api_enabled ? '1' : '0');
      }
      if (body?.api_allowed_ext !== undefined) {
        const clean = String(body.api_allowed_ext).toLowerCase().replace(/[^a-z0-9,]/g, '');
        await setSetting(db, 'api_allowed_ext', clean);
      }
      if (body?.editable_ext !== undefined) {
        const cleanEdit = String(body.editable_ext).toLowerCase().replace(/[^a-z0-9,]/g, '');
        await setSetting(db, 'editable_ext', cleanEdit);
      }
      if (body?.upload_allowed_ext !== undefined) {
        const cleanUpload = String(body.upload_allowed_ext).toLowerCase().replace(/[^a-z0-9,]/g, '');
        await setSetting(db, 'upload_allowed_ext', cleanUpload);
      }
      if (body?.upload_blocked_ext !== undefined) {
        const cleanBlocked = String(body.upload_blocked_ext).toLowerCase().replace(/[^a-z0-9,]/g, '');
        await setSetting(db, 'upload_blocked_ext', cleanBlocked);
      }
      if (body?.api_max_mb !== undefined) {
        const maxMb = parseMaxMb(body.api_max_mb, 0);
        await setSetting(db, 'api_max_mb', String(maxMb));
      }
      if (body?.onedrive_chunk_mb !== undefined) {
        const odChunkMb = Math.max(5, Math.min(60, Math.floor(Number(body.onedrive_chunk_mb) || 30)));
        await setSetting(db, 'onedrive_chunk_mb', String(odChunkMb));
      }
      if (body?.copy_chunk_mb !== undefined) {
        const copyChunkMb = Math.max(5, Math.min(50, Math.floor(Number(body.copy_chunk_mb) || 10)));
        await setSetting(db, 'copy_chunk_mb', String(copyChunkMb));
      }
      if (body?.backup_enabled !== undefined) {
        await setSetting(db, 'backup_enabled', body.backup_enabled ? '1' : '0');
      }
      if (body?.site_title !== undefined) {
        await setSetting(db, 'site_title', String(body.site_title).trim() || 'Cloudflare-File 私有云盘');
      }
      if (body?.smtp_enabled !== undefined) {
        await setSetting(db, 'smtp_enabled', body.smtp_enabled ? '1' : '0');
      }
      if (body?.smtp_host !== undefined) {
        await setSetting(db, 'smtp_host', String(body.smtp_host).trim());
      }
      if (body?.smtp_port !== undefined) {
        const p = Math.max(1, Math.min(65535, Math.floor(Number(body.smtp_port) || 465)));
        if (p === 25) {
          return jsonResponse({ ok: false, error: 'Cloudflare Workers 禁止外连 25 端口，请改用 465（SSL/TLS，推荐）或 587（STARTTLS）' }, 400);
        }
        await setSetting(db, 'smtp_port', String(p));
      }
      if (body?.smtp_secure !== undefined) {
        const sec = ['ssl', 'starttls', 'none'].includes(body.smtp_secure) ? body.smtp_secure : 'ssl';
        await setSetting(db, 'smtp_secure', sec);
      }
      if (body?.smtp_user !== undefined) {
        await setSetting(db, 'smtp_user', String(body.smtp_user).trim());
      }
      if (body?.smtp_pass !== undefined) {
        const sp = String(body.smtp_pass);
        if (sp && !sp.includes('****')) {
          await setSetting(db, 'smtp_pass', sp);
        }
      }
      if (body?.smtp_from !== undefined) {
        await setSetting(db, 'smtp_from', String(body.smtp_from).trim());
      }
      if (body?.smtp_from_name !== undefined) {
        await setSetting(db, 'smtp_from_name', String(body.smtp_from_name).trim());
      }
      return jsonResponse({ ok: true, settings: maskAdminSettings(await getAllSettings(db)) });
    }

    // Full Backup Export & Restore (guarded by backup_enabled switch)
    if (path === '/api/admin/backup/export' && method === 'GET') {
      const enabled = (await getSetting(db, 'backup_enabled', '1')) === '1';
      if (!enabled) return jsonResponse({ ok: false, error: '备份与恢复功能已关闭，请先在系统设置中开启' }, 403);

      const [settings, users, channels, folders, files, shares] = await Promise.all([
        db.prepare('SELECT key, value FROM settings').all(),
        db.prepare('SELECT id, username, nickname, email, password_hash, role, enabled, created_at FROM users ORDER BY id ASC').all(),
        db.prepare('SELECT id, name, type, config_json, is_default, enabled, created_at FROM channels ORDER BY id ASC').all(),
        db.prepare('SELECT id, name, parent_id, owner_id, created_at FROM folders ORDER BY id ASC').all(),
        db.prepare('SELECT id, original_name, saved_name, size, mime_type, folder_id, owner_id, channel_id, channel_type, storage_key, storage_meta, direct_enabled, created_at FROM files ORDER BY id ASC').all(),
        db.prepare('SELECT id, code, file_id, folder_id, owner_id, password_hash, expires_at, views, downloads, created_at FROM shares ORDER BY id ASC').all(),
      ]);

      const snapshot = {
        app: 'Cloudflare-File',
        version: 1,
        exported_at: nowIso(),
        data: {
          settings: settings.results || [],
          users: users.results || [],
          channels: channels.results || [],
          folders: folders.results || [],
          files: files.results || [],
          shares: shares.results || [],
        },
      };
      const stamp = new Date().toISOString().replace(/[:T-]/g, '').slice(0, 14);
      return new Response(JSON.stringify(snapshot, null, 2), {
        status: 200,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Content-Disposition': `attachment; filename="cloudflare-file-backup-${stamp}.json"`,
          'Cache-Control': 'no-store',
        },
      });
    }

    if (path === '/api/admin/backup/restore' && method === 'POST') {
      const enabled = (await getSetting(db, 'backup_enabled', '1')) === '1';
      if (!enabled) return jsonResponse({ ok: false, error: '备份与恢复功能已关闭，请先在系统设置中开启' }, 403);

      const body = await readJson(request);
      const snapshot = body?.backup || body;
      const mode = body?.mode === 'merge' ? 'merge' : 'replace';
      const data = snapshot?.data;
      if (!data || typeof data !== 'object' || !Array.isArray(data.settings) || !Array.isArray(data.files) || !Array.isArray(data.channels)) {
        return jsonResponse({ ok: false, error: '无效的备份文件格式（缺少 data.settings / channels / files）' }, 400);
      }

      if (mode === 'replace') {
        await db.prepare('DELETE FROM upload_parts').run();
        await db.prepare('DELETE FROM upload_sessions').run();
        await db.prepare('DELETE FROM shares').run();
        await db.prepare('DELETE FROM files').run();
        await db.prepare('DELETE FROM folders').run();
        await db.prepare('DELETE FROM channels').run();
        if (Array.isArray(data.users) && data.users.length > 0) {
          await db.prepare('DELETE FROM users').run();
        }
        await db.prepare('DELETE FROM settings').run();
      }

      for (const s of data.settings || []) {
        if (!s?.key) continue;
        await db
          .prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
          .bind(String(s.key), String(s.value ?? ''))
          .run();
      }
      for (const u of data.users || []) {
        if (!u?.username || !u?.password_hash) continue;
        await db
          .prepare('INSERT OR REPLACE INTO users (id, username, nickname, email, password_hash, role, enabled, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
          .bind(Number(u.id), String(u.username), String(u.nickname || ''), String(u.email || ''), String(u.password_hash), String(u.role || 'user'), Number(u.enabled ?? 1), String(u.created_at || nowIso()))
          .run();
      }
      for (const c of data.channels || []) {
        if (!c?.name || !c?.type) continue;
        await db
          .prepare('INSERT OR REPLACE INTO channels (id, name, type, config_json, is_default, enabled, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
          .bind(Number(c.id), String(c.name), String(c.type), String(c.config_json || '{}'), Number(c.is_default || 0), Number(c.enabled ?? 1), String(c.created_at || nowIso()))
          .run();
      }
      for (const f of data.folders || []) {
        if (!f?.name) continue;
        await db
          .prepare('INSERT OR REPLACE INTO folders (id, name, parent_id, owner_id, created_at) VALUES (?, ?, ?, ?, ?)')
          .bind(Number(f.id), String(f.name), f.parent_id ? Number(f.parent_id) : null, f.owner_id ? Number(f.owner_id) : null, String(f.created_at || nowIso()))
          .run();
      }
      for (const fi of data.files || []) {
        if (!fi?.original_name || !fi?.saved_name || !fi?.storage_key) continue;
        await db
          .prepare(
            `INSERT OR REPLACE INTO files (id, original_name, saved_name, size, mime_type, folder_id, owner_id, channel_id, channel_type, storage_key, storage_meta, direct_enabled, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .bind(
            Number(fi.id),
            String(fi.original_name),
            String(fi.saved_name),
            Number(fi.size || 0),
            String(fi.mime_type || 'application/octet-stream'),
            fi.folder_id ? Number(fi.folder_id) : null,
            fi.owner_id ? Number(fi.owner_id) : null,
            fi.channel_id ? Number(fi.channel_id) : null,
            String(fi.channel_type || 'r2'),
            String(fi.storage_key),
            String(fi.storage_meta || '{}'),
            Number(fi.direct_enabled || 0),
            String(fi.created_at || nowIso())
          )
          .run();
      }
      for (const sh of data.shares || []) {
        if (!sh?.code || (!sh?.file_id && !sh?.folder_id)) continue;
        await db
          .prepare(
            'INSERT OR REPLACE INTO shares (id, code, file_id, folder_id, owner_id, password_hash, expires_at, views, downloads, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
          )
          .bind(
            Number(sh.id),
            String(sh.code),
            Number(sh.file_id || 0),
            sh.folder_id ? Number(sh.folder_id) : null,
            sh.owner_id ? Number(sh.owner_id) : null,
            String(sh.password_hash || ''),
            sh.expires_at ? String(sh.expires_at) : null,
            Number(sh.views || 0),
            Number(sh.downloads || 0),
            String(sh.created_at || nowIso())
          )
          .run();
      }

      return jsonResponse({
        ok: true,
        restored: {
          settings: (data.settings || []).length,
          users: (data.users || []).length,
          channels: (data.channels || []).length,
          folders: (data.folders || []).length,
          files: (data.files || []).length,
          shares: (data.shares || []).length,
        },
      });
    }
  }

  return jsonResponse({ ok: false, error: 'Not found' }, 404);
}
