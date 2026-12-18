import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');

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

const baseUrl = String(process.argv[2] || '').trim().replace(/\/+$/, '');
const token = String(process.env.TELEGRAM_BOT_TOKEN || '').trim();
const secret = String(process.env.TELEGRAM_WEBHOOK_SECRET || '').trim();

if (!baseUrl || !baseUrl.startsWith('https://')) {
  console.error('Uso: node scripts/setup-telegram-webhook.mjs https://SEU-APP.vercel.app');
  process.exit(1);
}
if (!token) {
  console.error('Defina TELEGRAM_BOT_TOKEN no ambiente ou em .env.local.');
  process.exit(1);
}

const webhookUrl = `${baseUrl}/api/telegram`;
const payload = {
  url: webhookUrl,
  allowed_updates: ['message', 'callback_query']
};
if (secret) payload.secret_token = secret;

const resp = await fetch(`https://api.telegram.org/bot${token}/setWebhook`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(payload)
});
const result = await resp.json();
console.log(JSON.stringify(result, null, 2));
if (!result.ok) process.exit(1);
