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
