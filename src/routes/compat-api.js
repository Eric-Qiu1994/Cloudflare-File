import { getSetting } from '../db.js';
import {
  downloadFromChannel,
  removeFromChannel,
  resolveFileChannel,
  resolveUploadChannel,
  uploadToChannel,
} from '../storage/index.js';
import {
  buildContentDisposition,
  chooseObjectName,
  generateSavedName,
  guessMimeType,
  jsonResponse,
  nowIso,
  parseMaxMb,
  safeBaseName,
  timingSafeEqual,
  validateUploadFile,
} from '../utils.js';

function extractTokenFromHeadersOrQuery(request, url) {
  const auth = request.headers.get('Authorization') || '';
  const m = auth.match(/^\s*Bearer\s+(.+?)\s*$/i);
  if (m) return m[1];
  const headerToken = request.headers.get('X-API-Token');
  if (headerToken) return headerToken.trim();
  const queryToken = url.searchParams.get('token');
  if (queryToken) return queryToken.trim();
  return '';
}

async function findFileRecord(db, id, name) {
  if (id > 0) {
    return db.prepare('SELECT * FROM files WHERE id = ?').bind(id).first();
  }
  if (name) {
    return db.prepare('SELECT * FROM files WHERE saved_name = ?').bind(safeBaseName(name)).first();
  }
  return null;
}

export async function handleCompatApi(request, env, url) {
  const db = env.DB;
  const apiEnabled = await getSetting(db, 'api_enabled', '1');
  if (apiEnabled !== '1') {
    return jsonResponse({ ok: false, error: 'API is disabled.' }, 403);
  }

  const method = request.method.toUpperCase();
  let formData = null;
  if (method === 'POST') {
    const ct = (request.headers.get('Content-Type') || '').toLowerCase();
    if (ct.includes('multipart/form-data') || ct.includes('application/x-www-form-urlencoded')) {
      try {
        formData = await request.formData();
      } catch {
        return jsonResponse({ ok: false, error: 'Invalid form body.' }, 400);
      }
    }
  }

  let providedToken = extractTokenFromHeadersOrQuery(request, url);
  if (!providedToken && formData && typeof formData.get('token') === 'string') {
    providedToken = formData.get('token').trim();
  }

  const expectedToken = await getSetting(db, 'api_token', '');
  if (!expectedToken || !providedToken || !timingSafeEqual(expectedToken, providedToken)) {
    return jsonResponse({ ok: false, error: 'Unauthorized: invalid or missing token.' }, 401);
  }

  const action = String(
    url.searchParams.get('action') || (formData ? formData.get('action') : '') || ''
  )
    .trim()
    .toLowerCase();

  // 1. List files: GET /api.php or GET /api.php?action=list
  if (method === 'GET' && (action === '' || action === 'list')) {
    const limit = Math.max(1, Math.min(500, Number(url.searchParams.get('limit') || 50) || 50));
    const offset = Math.max(0, Number(url.searchParams.get('offset') || 0) || 0);
    const totalRow = await db.prepare('SELECT COUNT(*) AS cnt FROM files').first();
    const total = Number(totalRow?.cnt || 0);
    const { results } = await db
      .prepare(
        'SELECT id, original_name, saved_name, size, mime_type, channel_id, channel_type, direct_enabled, created_at FROM files ORDER BY id DESC LIMIT ? OFFSET ?'
      )
      .bind(limit, offset)
      .all();

    const files = (results || []).map((r) => ({
      id: Number(r.id),
      original_name: r.original_name,
      saved_name: r.saved_name,
      size: Number(r.size),
      mime_type: r.mime_type,
      channel_id: r.channel_id ? Number(r.channel_id) : null,
      channel_type: r.channel_type,
      direct_enabled: Number(r.direct_enabled) === 1,
      created_at: r.created_at,
      url: `file/${r.id}/${encodeURIComponent(r.original_name)}`,
      download_url: `api.php?action=download&id=${r.id}`,
    }));

    return jsonResponse({ ok: true, total, limit, offset, files });
  }

  // 2. Download file: GET /api.php?action=download&id=<id> or &name=<saved_name>
  if (method === 'GET' && action === 'download') {
    const id = Number(url.searchParams.get('id') || 0) || 0;
    const name = String(url.searchParams.get('name') || '').trim();
    const row = await findFileRecord(db, id, name);
    if (!row) return jsonResponse({ ok: false, error: 'File not found.' }, 404);

    try {
      const channel = await resolveFileChannel(db, env, row);
      const data = await downloadFromChannel({ env, channel, fileRow: row, request });
      if (!data) return jsonResponse({ ok: false, error: 'File missing in storage.' }, 404);

      const headers = new Headers(data.headers || {});
      headers.set('Content-Type', row.mime_type || data.mimeType || 'application/octet-stream');
      if (data.size || row.size) headers.set('Content-Length', String(data.size || row.size));
      headers.set('X-Content-Type-Options', 'nosniff');
      headers.set('Content-Disposition', buildContentDisposition(row.original_name, row.saved_name, false));
      return new Response(data.body, { status: data.status || 200, headers });
    } catch (err) {
      return jsonResponse({ ok: false, error: err.message || 'Download failed.' }, 502);
    }
  }

  // 3. Delete file: DELETE /api.php?id=<id> or POST /api.php?action=delete&id=<id>
  if (method === 'DELETE' || (method === 'POST' && action === 'delete')) {
    const id = Number(url.searchParams.get('id') || (formData ? formData.get('id') : 0) || 0) || 0;
    const name = String(url.searchParams.get('name') || (formData ? formData.get('name') : '') || '').trim();
    const row = await findFileRecord(db, id, name);
    if (!row) return jsonResponse({ ok: false, error: 'File not found.' }, 404);

    try {
      const channel = await resolveFileChannel(db, env, row);
      await removeFromChannel({ env, channel, fileRow: row });
    } catch {
      // Allow metadata cleanup even if remote channel was deleted
    }
    await db.prepare('DELETE FROM files WHERE id = ?').bind(row.id).run();
    return jsonResponse({ ok: true, deleted_id: Number(row.id), saved_name: row.saved_name });
  }

  // 4. Upload file: POST /api.php or POST /api.php?action=upload
  if (method !== 'POST' || (action !== '' && action !== 'upload')) {
    return jsonResponse({ ok: false, error: 'Method or action not allowed.' }, 405);
  }
  if (!formData) {
    return jsonResponse({ ok: false, error: 'Missing multipart/form-data body.' }, 400);
  }

  const uploaded = formData.get('file');
  if (!uploaded || typeof uploaded === 'string') {
    return jsonResponse({ ok: false, error: 'Missing uploaded file field "file".' }, 400);
  }

  const maxMb = parseMaxMb(await getSetting(db, 'api_max_mb', '100'), 100);
  const allowedExt = await getSetting(db, 'api_allowed_ext', '');
  const origName = safeBaseName(uploaded.name || 'file');
  const bytes = new Uint8Array(await uploaded.arrayBuffer());
  const validationErr = validateUploadFile(origName, bytes.byteLength, { maxMb, allowedExt });
  if (validationErr) {
    return jsonResponse({ ok: false, error: validationErr.error }, validationErr.status);
  }

  const requestedChannelId = formData.get('channel_id') || url.searchParams.get('channel_id') || null;
  const folderIdRaw = formData.get('folder_id') || url.searchParams.get('folder_id') || null;
  const folderId = folderIdRaw ? Number(folderIdRaw) || null : null;

  let channel;
  try {
    channel = await resolveUploadChannel(db, env, requestedChannelId);
  } catch (err) {
    return jsonResponse({ ok: false, error: err.message }, 400);
  }

  const savedName = generateSavedName(origName);
  const mime = guessMimeType(origName, uploaded.type);

  let stored;
  try {
    stored = await uploadToChannel({
      env,
      channel,
      key: chooseObjectName(channel, origName, savedName),
      bytes,
      filename: origName,
      mimeType: mime,
    });
  } catch (err) {
    return jsonResponse({ ok: false, error: err.message || 'Failed to save uploaded file.' }, 502);
  }

  const now = nowIso();
  const res = await db
    .prepare(
      `INSERT INTO files (original_name, saved_name, size, mime_type, folder_id, owner_id, channel_id, channel_type, storage_key, storage_meta, created_at)
       VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?)`
    )
    .bind(
      origName,
      savedName,
      bytes.byteLength,
      mime,
      folderId,
      channel.id,
      channel.type,
      stored.storageKey,
      JSON.stringify(stored.meta || {}),
      now
    )
    .run();

  const id = Number(res.meta?.last_row_id || 0);
  return jsonResponse({
    ok: true,
    id,
    original_name: origName,
    saved_name: savedName,
    url: `file/${id}/${encodeURIComponent(origName)}`,
    download_url: `api.php?action=download&id=${id}`,
    direct_enabled: false,
    size: bytes.byteLength,
    mime_type: mime,
    channel_id: channel.id,
    channel_type: channel.type,
    created_at: now,
  });
}

export async function handleDirectFile(request, env, target) {
  const db = env.DB;
  const id = typeof target === 'object' ? Number(target.id || 0) : 0;
  const rawName = typeof target === 'object' ? target.name : target;
  const cleanName = safeBaseName(rawName);

  let row = null;
  if (id > 0) {
    row = await db.prepare('SELECT * FROM files WHERE id = ?').bind(id).first();
  } else if (cleanName) {
    row = await db
      .prepare('SELECT * FROM files WHERE saved_name = ? OR original_name = ? ORDER BY direct_enabled DESC, id DESC LIMIT 1')
      .bind(cleanName, cleanName)
      .first();
  }
  if (!row) return jsonResponse({ ok: false, error: 'File not found.' }, 404);
  if (Number(row.direct_enabled) !== 1) {
    return jsonResponse({ ok: false, error: 'Direct link is disabled for this file.' }, 403);
  }

  try {
    const channel = await resolveFileChannel(db, env, row);
    const data = await downloadFromChannel({ env, channel, fileRow: row, request });
    if (!data) return jsonResponse({ ok: false, error: 'File missing in storage.' }, 404);

    const mime = row.mime_type || data.mimeType || 'application/octet-stream';
    const inlineSafe = /^(image\/(jpeg|png|gif|webp|avif|bmp|x-icon)|video\/|audio\/|application\/pdf|text\/plain|application\/json)/.test(mime);
    const headers = new Headers(data.headers || {});
    headers.set('Content-Type', mime);
    if (data.size || row.size) headers.set('Content-Length', String(data.size || row.size));
    headers.set('X-Content-Type-Options', 'nosniff');
    headers.set('Content-Disposition', buildContentDisposition(row.original_name, row.saved_name, inlineSafe));
    headers.set('Cache-Control', 'public, max-age=3600');
    return new Response(data.body, { status: data.status || 200, headers });
  } catch (err) {
    return jsonResponse({ ok: false, error: err.message || 'Storage read failed.' }, 502);
  }
}
