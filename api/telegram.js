import { getTelegramConfig } from './_lib/notifications.js';
import { processTelegramUpdate } from './_lib/telegram-bot.js';

function parseBody(req) {
  if (!req.body) return {};
  if (typeof req.body === 'string') {
    try {
      return JSON.parse(req.body);
    } catch {
      return null;
    }
  }
  return req.body;
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');

  if (req.method === 'GET') {
    const tg = getTelegramConfig();
    return res.status(200).json({
      ok: true,
      service: 'brick-rifa2-telegram-webhook',
      configured: tg.enabled,
      secretProtected: Boolean(tg.webhookSecret)
    });
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Use POST.' });
  }

  const tg = getTelegramConfig();
  if (tg.webhookSecret) {
    const incomingSecret =
      req.headers?.['x-telegram-bot-api-secret-token'] ||
      req.headers?.['X-Telegram-Bot-Api-Secret-Token'] ||
      '';
    if (String(incomingSecret).trim() !== tg.webhookSecret) {
      return res.status(401).json({ ok: false, error: 'Segredo de webhook inválido.' });
    }
  }

  const update = parseBody(req);
  if (update === null) {
    return res.status(400).json({ ok: false, error: 'Payload inválido.' });
  }

  try {
    const result = await processTelegramUpdate(update);
    return res.status(200).json({ ok: true, result });
  } catch (err) {
    if (typeof console !== 'undefined' && typeof console.error === 'function') {
      console.error('[telegram-webhook] Erro:', err);
    }
    // Responde 200 para o Telegram não ficar reenviando infinitamente em caso de erro de negócio
    return res.status(200).json({
      ok: false,
      error: err.message || 'Erro ao processar atualização do Telegram.'
    });
  }
}
