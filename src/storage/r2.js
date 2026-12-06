export async function upload({ env, channel, key, bytes, mimeType }) {
  if (!env.R2_BUCKET) throw new Error('R2_BUCKET binding is not configured.');
  const prefix = (channel.config.prefix || '').replace(/^\/+|\/+$/g, '');
  const storageKey = prefix ? `${prefix}/${key}` : key;
  await env.R2_BUCKET.put(storageKey, bytes, {
    httpMetadata: { contentType: mimeType },
  });
  return { storageKey, meta: {} };
}

export async function download({ env, storageKey, request }) {
  if (!env.R2_BUCKET) throw new Error('R2_BUCKET binding is not configured.');
  const rangeHeader = request?.headers?.get('Range');
  const obj = rangeHeader
    ? await env.R2_BUCKET.get(storageKey, { range: request.headers })
    : await env.R2_BUCKET.get(storageKey);

  if (!obj) return null;

  const headers = {};
  let status = 200;
  if (rangeHeader && obj.range && obj.size) {
    const start = obj.range.offset ?? 0;
    const length = obj.range.length ?? (obj.size - start);
    const end = start + length - 1;
    headers['Content-Range'] = `bytes ${start}-${end}/${obj.size}`;
    headers['Accept-Ranges'] = 'bytes';
    status = 206;
  } else {
    headers['Accept-Ranges'] = 'bytes';
  }

  return {
    body: obj.body,
    size: obj.size,
    mimeType: obj.httpMetadata?.contentType || 'application/octet-stream',
    status,
    headers,
  };
}

export async function remove({ env, storageKey }) {
  if (!env.R2_BUCKET) return;
  await env.R2_BUCKET.delete(storageKey);
}

export async function test({ env }) {
  if (!env.R2_BUCKET) return { ok: false, message: '未绑定 R2_BUCKET' };
  await env.R2_BUCKET.list({ limit: 1 });
  return { ok: true, message: 'Cloudflare R2 连接正常' };
}

export async function listFiles({ env, channel, maxItems = 1000 }) {
  if (!env.R2_BUCKET) throw new Error('未绑定 R2_BUCKET');
  const prefix = (channel.config?.prefix || '').replace(/^\/+|\/+$/g, '');
  const listPrefix = prefix ? `${prefix}/` : '';
  const out = [];
  let cursor;
  do {
    const res = await env.R2_BUCKET.list({ prefix: listPrefix, cursor, limit: Math.min(500, maxItems - out.length) });
    for (const obj of res.objects || []) {
      const key = String(obj.key || '');
      if (!key || key.endsWith('/')) continue;
      const rel = listPrefix && key.startsWith(listPrefix) ? key.slice(listPrefix.length) : key;
      if (!rel) continue;
      const parts = rel.split('/').filter(Boolean);
      const name = parts[parts.length - 1];
      out.push({
        path: rel,
        name,
        size: Number(obj.size || 0),
        mimeType: obj.httpMetadata?.contentType || '',
        storageKey: key,
        meta: {},
      });
      if (out.length >= maxItems) break;
    }
    cursor = res.truncated ? res.cursor : undefined;
  } while (cursor && out.length < maxItems);
  return out;
}
