function getBase(config) {
  return (config.apiBase || 'https://api.telegram.org').replace(/\/+$/, '');
}

function extractFileId(result) {
  if (result?.document?.file_id) return result.document.file_id;
  if (result?.video?.file_id) return result.video.file_id;
  if (result?.audio?.file_id) return result.audio.file_id;
  if (result?.animation?.file_id) return result.animation.file_id;
  if (Array.isArray(result?.photo) && result.photo.length > 0) {
    return result.photo[result.photo.length - 1].file_id;
  }
  return '';
}

export async function upload({ channel, bytes, filename, mimeType }) {
  const { botToken, chatId } = channel.config;
  if (!botToken || !chatId) {
    throw new Error('Telegram channel requires botToken and chatId.');
  }
  const base = getBase(channel.config);
  const form = new FormData();
  form.append('chat_id', String(chatId));
  form.append('document', new Blob([bytes], { type: mimeType || 'application/octet-stream' }), filename);

  const res = await fetch(`${base}/bot${botToken}/sendDocument`, {
    method: 'POST',
    body: form,
  });
  const data = await res.json();
  if (!res.ok || !data.ok) {
    throw new Error(`Telegram upload failed: ${data.description || res.status}`);
  }
  const fileId = extractFileId(data.result);
  if (!fileId) throw new Error('Telegram response missing file_id.');

  return {
    storageKey: fileId,
    meta: { messageId: data.result.message_id || null },
  };
}

export async function download({ channel, storageKey }) {
  const { botToken } = channel.config;
  if (!botToken) throw new Error('Telegram channel missing botToken.');
  const base = getBase(channel.config);

  const infoRes = await fetch(
    `${base}/bot${botToken}/getFile?file_id=${encodeURIComponent(storageKey)}`
  );
  const info = await infoRes.json();
  if (!infoRes.ok || !info.ok || !info.result?.file_path) {
    return null;
  }

  const fileRes = await fetch(`${base}/file/bot${botToken}/${info.result.file_path}`);
  if (!fileRes.ok) return null;

  return {
    body: fileRes.body,
    size: Number(fileRes.headers.get('Content-Length') || info.result.file_size || 0) || undefined,
    mimeType: fileRes.headers.get('Content-Type') || 'application/octet-stream',
    status: 200,
    headers: {},
  };
}

export async function remove({ channel, meta }) {
  const { botToken, chatId } = channel.config;
  if (!botToken || !chatId || !meta?.messageId) return;
  const base = getBase(channel.config);
  // shortcut: Telegram Bot API blocks deleting messages older than 48h, so ignore remote delete errors
  await fetch(`${base}/bot${botToken}/deleteMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: String(chatId), message_id: meta.messageId }),
  }).catch(() => {});
}

export async function test({ channel }) {
  const { botToken, chatId } = channel.config;
  if (!botToken || !chatId) return { ok: false, message: '请填写 botToken 和 chatId' };
  const base = getBase(channel.config);
  const res = await fetch(`${base}/bot${botToken}/getMe`);
  const data = await res.json();
  if (!res.ok || !data.ok) {
    return { ok: false, message: `Telegram 验证失败: ${data.description || res.status}` };
  }
  return { ok: true, message: `Telegram Bot @${data.result.username} 连接正常` };
}

export async function listFiles() {
  throw new Error('Telegram Bot API 受平台限制，无法列举频道历史消息中的旧文件');
}
