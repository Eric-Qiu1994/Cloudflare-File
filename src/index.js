import { ensureInitialized, getSetting } from './db.js';
import { handleCompatApi, handleDirectFile } from './routes/compat-api.js';
import { handleApiRoute } from './routes/drive.js';
import { renderAppHtml } from './ui.js';
import { jsonResponse } from './utils.js';

export default {
  async fetch(request, env) {
    // Support Dashboard bindings named `D1`/`R2` as well as `d1`/`DB`/`R2_BUCKET`
    const runtimeEnv = {
      ...env,
      DB: env.D1 || env.d1 || env.DB,
      R2_BUCKET: env.R2 || env.r2 || env.R2_BUCKET,
    };

    try {
      await ensureInitialized(runtimeEnv);
    } catch (err) {
      return jsonResponse({ ok: false, error: `Initialization error: ${err.message}` }, 500);
    }

    const url = new URL(request.url);
    const path = url.pathname;

    // 1. update-file compatible API endpoint (/api.php and /api/v1/compat)
    if (path === '/api.php' || path === '/api/v1/compat') {
      return handleCompatApi(request, runtimeEnv, url);
    }

    // 2. Direct file serving (/file/<saved_name>) matching update-file URL format
    if (path.startsWith('/file/') && request.method === 'GET') {
      const savedName = decodeURIComponent(path.slice('/file/'.length));
      if (!savedName || savedName.includes('/')) {
        return jsonResponse({ ok: false, error: 'Invalid file name.' }, 400);
      }
      return handleDirectFile(request, runtimeEnv, savedName);
    }

    // 3. Drive, Share & Admin JSON APIs
    if (path.startsWith('/api/')) {
      return handleApiRoute(request, runtimeEnv, url);
    }

    // 4. Web UI (SPA for / and /s/:code)
    if (request.method === 'GET' && (path === '/' || path.startsWith('/s/'))) {
      const siteTitle = await getSetting(runtimeEnv.DB, 'site_title', runtimeEnv.SITE_TITLE || 'Cloudflare-File 私有云盘');
      return new Response(renderAppHtml(siteTitle), {
        status: 200,
        headers: { 'Content-Type': 'text/html; charset=utf-8' },
      });
    }

    return jsonResponse({ ok: false, error: 'Not found' }, 404);
  },
};
