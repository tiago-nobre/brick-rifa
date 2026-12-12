import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');

function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return;
  const content = fs.readFileSync(filePath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx === -1) continue;
    const key = line.slice(0, eqIdx).trim();
    let val = line.slice(eqIdx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (!(key in process.env)) {
      process.env[key] = val;
    }
  }
}

loadEnvFile(path.join(ROOT_DIR, '.env.local'));
loadEnvFile(path.join(ROOT_DIR, '.env'));

const { default: healthHandler } = await import('../api/health.js');
const { default: numerosHandler } = await import('../api/numeros.js');
const { default: reservasHandler } = await import('../api/reservas.js');
const { default: telegramHandler } = await import('../api/telegram.js');
const { callTelegramApi, getTelegramConfig } = await import(
  '../api/_lib/notifications.js'
);
const { processTelegramUpdate } = await import('../api/_lib/telegram-bot.js');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon'
};

const API_ROUTES = {
  '/api/health': healthHandler,
  '/api/numeros': numerosHandler,
  '/api/reservas': reservasHandler,
  '/api/telegram': telegramHandler
};

function readRawBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function adaptResponse(nodeRes) {
  let statusCode = 200;
  return {
    setHeader(key, value) {
      nodeRes.setHeader(key, value);
    },
    status(code) {
      statusCode = code;
      return this;
    },
    json(payload) {
      if (!nodeRes.headersSent) {
        nodeRes.writeHead(statusCode, {
          'Content-Type': 'application/json; charset=utf-8'
        });
      }
      nodeRes.end(JSON.stringify(payload));
      return this;
    }
  };
}

function serveStaticFile(urlPath, nodeRes) {
  const safePath = urlPath === '/' ? '/index.html' : urlPath;
  const resolved = path.resolve(PUBLIC_DIR, `.${safePath}`);
  if (!resolved.startsWith(PUBLIC_DIR) || !fs.existsSync(resolved)) {
    nodeRes.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    nodeRes.end('Arquivo não encontrado');
    return;
  }

  const stat = fs.statSync(resolved);
  if (stat.isDirectory()) {
    nodeRes.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    nodeRes.end('Não encontrado');
    return;
  }

  const ext = path.extname(resolved).toLowerCase();
  nodeRes.writeHead(200, {
    'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
    'Cache-Control': 'no-store'
  });
  fs.createReadStream(resolved).pipe(nodeRes);
}

const server = http.createServer(async (nodeReq, nodeRes) => {
  const parsedUrl = new URL(nodeReq.url || '/', 'http://localhost');
  const pathname = parsedUrl.pathname;

  const handler = API_ROUTES[pathname];
  if (handler) {
    try {
      const rawBody =
        nodeReq.method === 'POST' || nodeReq.method === 'PUT' || nodeReq.method === 'PATCH'
          ? await readRawBody(nodeReq)
          : '';

      const query = Object.fromEntries(parsedUrl.searchParams.entries());
      const reqAdapter = {
        method: nodeReq.method,
        headers: nodeReq.headers,
        query,
        body: rawBody || undefined
      };
      await handler(reqAdapter, adaptResponse(nodeRes));
    } catch (err) {
      console.error(`[dev-server] Erro em ${pathname}:`, err);
      if (!nodeRes.headersSent) {
        nodeRes.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      }
      nodeRes.end(JSON.stringify({ ok: false, error: err.message || 'Erro interno' }));
    }
    return;
  }

  serveStaticFile(pathname, nodeRes);
});

async function startTelegramPollingIfEnabled() {
  if (process.env.TELEGRAM_LOCAL_POLLING !== 'true') return;
  const tg = getTelegramConfig();
  if (!tg.enabled) {
    console.warn(
      '[telegram-polling] TELEGRAM_LOCAL_POLLING=true, mas falta TELEGRAM_BOT_TOKEN ou TELEGRAM_ADMIN_CHAT_ID.'
    );
    return;
  }

  try {
    await callTelegramApi('deleteWebhook', { drop_pending_updates: false });
  } catch (err) {
    console.warn('[telegram-polling] Falha ao remover webhook:', err.message);
  }

  console.log('[telegram-polling] Polling local do bot Telegram ativo.');
  let offset = 0;

  const loop = async () => {
    while (true) {
      try {
        const resp = await fetch(
          `https://api.telegram.org/bot${tg.token}/getUpdates?offset=${offset}&timeout=20`
        );
        const data = await resp.json();
        if (data?.ok && Array.isArray(data.result)) {
          for (const update of data.result) {
            offset = update.update_id + 1;
            await processTelegramUpdate(update);
          }
        }
      } catch (err) {
        console.warn('[telegram-polling] Erro no polling:', err.message);
        await new Promise((r) => setTimeout(r, 3000));
      }
    }
  };

  loop();
}

const PORT = Number(process.env.PORT) || 3000;
server.listen(PORT, () => {
  const mode =
    process.env.USE_LOCAL_MOCK === 'true'
      ? 'MOCK LOCAL (memória)'
      : 'GOOGLE SHEETS (Apps Script)';
  console.log(`\nBrick Rifa 2 rodando em http://localhost:${PORT}`);
  console.log(`Modo de dados: ${mode}`);
  console.log(`Diagnóstico: http://localhost:${PORT}/api/health\n`);
  startTelegramPollingIfEnabled();
});
