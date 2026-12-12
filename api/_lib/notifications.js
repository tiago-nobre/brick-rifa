import { RIFA_CONFIG } from './config.js';
import {
  buildAdminNotificationMessage,
  formatCurrencyBRL,
  formatDateTimeBR,
  formatNumberList,
  formatPhoneBR,
  getAdminWhatsAppPhones,
  normalizePhoneDigits
} from '../../public/js/domain.js';

const DEFAULT_TIMEOUT_MS = 9000;
const discoveredAdminChatIds = new Map();

function logWarn(...args) {
  if (typeof console !== 'undefined' && typeof console.warn === 'function') {
    console.warn(...args);
  }
}

function logInfo(...args) {
  if (typeof console !== 'undefined' && typeof console.info === 'function') {
    console.info(...args);
  }
}

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function normalizeTelegramUsername(username) {
  return String(username ?? '')
    .trim()
    .replace(/^@/, '')
    .toLowerCase();
}

export function registerDiscoveredAdminChatId(username, chatId) {
  const normUser = normalizeTelegramUsername(username);
  const normChat = String(chatId ?? '').trim();
  if (normUser && normChat) {
    discoveredAdminChatIds.set(normUser, normChat);
  }
}

export function getTelegramConfig(env = process.env, config = RIFA_CONFIG) {
  const token = String(env.TELEGRAM_BOT_TOKEN || '').trim();
  const rawChats = String(env.TELEGRAM_ADMIN_CHAT_ID || '').trim();
  const envChatIds = rawChats
    .split(/[\s,;]+/)
    .map((id) => id.trim())
    .filter(Boolean);

  const configAdmins = Array.isArray(config?.administradores)
    ? config.administradores
    : [];

  const configChatIds = configAdmins
    .map((adm) => String(adm.telegramChatId || '').trim())
    .filter(Boolean);

  const rawUsernames = String(env.TELEGRAM_ADMIN_USERNAMES || '').trim();
  const envUsernames = rawUsernames
    ? rawUsernames.split(/[\s,;]+/).map(normalizeTelegramUsername).filter(Boolean)
    : [];

  const configUsernames = configAdmins
    .map((adm) => normalizeTelegramUsername(adm.telegramUsername))
    .filter(Boolean);

  const adminUsernames = Array.from(new Set([...configUsernames, ...envUsernames]));

  const runtimeChatIds = [];
  for (const uname of adminUsernames) {
    const found = discoveredAdminChatIds.get(uname);
    if (found) runtimeChatIds.push(found);
  }

  const adminChatIds = Array.from(
    new Set([...envChatIds, ...configChatIds, ...runtimeChatIds])
  );
  const webhookSecret = String(env.TELEGRAM_WEBHOOK_SECRET || '').trim();

  return {
    token,
    adminChatIds,
    adminUsernames,
    primaryChatId: adminChatIds[0] || '',
    webhookSecret,
    enabled: Boolean(token && adminChatIds.length > 0)
  };
}

export function detectWhatsAppProvider(env = process.env) {
  const explicit = String(env.WHATSAPP_PROVIDER || '').trim().toLowerCase();
  if (explicit) return explicit;

  if (
    env.CALLMEBOT_APIKEY ||
    env.CALLMEBOT_TARGETS ||
    env.CALLMEBOT_APIKEY_ADM1 ||
    env.CALLMEBOT_APIKEY_ADM2
  ) {
    return 'callmebot';
  }
  if (env.EVOLUTION_API_URL && env.EVOLUTION_API_KEY && env.EVOLUTION_INSTANCE) {
    return 'evolution';
  }
  if (env.ZAPI_INSTANCE_URL || (env.ZAPI_INSTANCE_ID && env.ZAPI_TOKEN)) {
    return 'zapi';
  }
  if (env.WHATSAPP_CLOUD_TOKEN && env.WHATSAPP_PHONE_NUMBER_ID) {
    return 'cloud';
  }
  if (env.WHATSAPP_WEBHOOK_URL) return 'webhook';
  return 'none';
}

export function resolveAdminWhatsAppPhones(env = process.env, config = RIFA_CONFIG) {
  const rawEnv = String(env.WHATSAPP_ADMIN_PHONES || env.WHATSAPP_ADMIN_PHONE || '').trim();
  if (rawEnv) {
    const parsed = rawEnv
      .split(/[\s,;]+/)
      .map(normalizePhoneDigits)
      .filter(Boolean);
    if (parsed.length > 0) return Array.from(new Set(parsed));
  }
  return getAdminWhatsAppPhones(config);
}

export function getNotificationDiagnostics(env = process.env, config = RIFA_CONFIG) {
  const tg = getTelegramConfig(env, config);
  const waProvider = detectWhatsAppProvider(env);
  const waPhones = resolveAdminWhatsAppPhones(env, config);
  const waTargets =
    waProvider === 'callmebot' ? resolveCallMeBotTargets(env, waPhones) : waPhones;

  let whatsappAutoConfigurado = false;
  let whatsappMotivo = 'Pronto para envio automático.';
  if (waProvider === 'none') {
    whatsappMotivo =
      'Configure WHATSAPP_PROVIDER (ex.: webhook, evolution, zapi, cloud ou callmebot) nas variáveis de ambiente.';
  } else if (waProvider === 'callmebot') {
    whatsappAutoConfigurado = waTargets.length > 0;
    if (!whatsappAutoConfigurado) {
      whatsappMotivo =
        'WHATSAPP_PROVIDER=callmebot definido, mas faltam CALLMEBOT_TARGETS ou CALLMEBOT_APIKEY_ADM1/ADM2.';
    }
  } else if (waProvider === 'webhook') {
    whatsappAutoConfigurado = Boolean(String(env.WHATSAPP_WEBHOOK_URL || '').trim());
    if (!whatsappAutoConfigurado) {
      whatsappMotivo = 'WHATSAPP_PROVIDER=webhook definido, mas falta WHATSAPP_WEBHOOK_URL.';
    }
  } else if (waProvider === 'evolution') {
    whatsappAutoConfigurado = Boolean(
      env.EVOLUTION_API_URL && env.EVOLUTION_API_KEY && env.EVOLUTION_INSTANCE
    );
    if (!whatsappAutoConfigurado) {
      whatsappMotivo =
        'WHATSAPP_PROVIDER=evolution definido, mas faltam EVOLUTION_API_URL, EVOLUTION_API_KEY ou EVOLUTION_INSTANCE.';
    }
  } else if (waProvider === 'zapi') {
    whatsappAutoConfigurado = Boolean(
      env.ZAPI_INSTANCE_URL || (env.ZAPI_INSTANCE_ID && env.ZAPI_TOKEN)
    );
    if (!whatsappAutoConfigurado) {
      whatsappMotivo =
        'WHATSAPP_PROVIDER=zapi definido, mas faltam ZAPI_INSTANCE_URL (ou ZAPI_INSTANCE_ID e ZAPI_TOKEN).';
    }
  } else if (waProvider === 'cloud') {
    whatsappAutoConfigurado = Boolean(
      env.WHATSAPP_CLOUD_TOKEN && env.WHATSAPP_PHONE_NUMBER_ID
    );
    if (!whatsappAutoConfigurado) {
      whatsappMotivo =
        'WHATSAPP_PROVIDER=cloud definido, mas faltam WHATSAPP_CLOUD_TOKEN ou WHATSAPP_PHONE_NUMBER_ID.';
    }
  }

  let telegramMotivo = 'Pronto para envio automático.';
  if (!tg.token) {
    telegramMotivo = 'TELEGRAM_BOT_TOKEN não configurado.';
  } else if (tg.adminChatIds.length === 0) {
    telegramMotivo =
      'TELEGRAM_ADMIN_CHAT_ID vazio (envie /start ao bot com cada administrador para obter os Chat IDs).';
  }

  return {
    telegramBotConfigurado: Boolean(tg.token),
    telegramAdminChatIdsConfigurados: tg.adminChatIds.length,
    telegramAdminsPermitidos: tg.adminUsernames,
    telegramAtivo: tg.enabled,
    telegramMotivo,
    whatsappAutoProvider: waProvider,
    whatsappAutoConfigurado,
    whatsappDestinatarios: waTargets.length,
    whatsappMotivo
  };
}

async function fetchWithTimeout(
  url,
  options = {},
  timeoutMs = DEFAULT_TIMEOUT_MS,
  fetchFn = globalThis.fetch
) {
  if (typeof fetchFn !== 'function') {
    throw new Error('Função fetch indisponível neste ambiente.');
  }

  const controller =
    typeof AbortController === 'function' ? new AbortController() : null;
  const timer =
    controller && typeof setTimeout === 'function'
      ? setTimeout(() => controller.abort(), timeoutMs)
      : null;
  try {
    const reqOptions = controller ? { ...options, signal: controller.signal } : options;
    return await fetchFn(url, reqOptions);
  } finally {
    if (timer !== null && typeof clearTimeout === 'function') {
      clearTimeout(timer);
    }
  }
}

export async function callTelegramApi(
  method,
  payload,
  { token, fetchFn = globalThis.fetch } = {}
) {
  const botToken = token || getTelegramConfig().token;
  if (!botToken) {
    return { ok: false, error: 'TELEGRAM_BOT_TOKEN não configurado.' };
  }

  const response = await fetchWithTimeout(
    `https://api.telegram.org/bot${botToken}/${method}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    },
    DEFAULT_TIMEOUT_MS,
    fetchFn
  );

  const text = await response.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error(`Resposta inválida do Telegram (${response.status}).`);
  }

  if (!response.ok || !data?.ok) {
    throw new Error(data?.description || `Erro Telegram HTTP ${response.status}`);
  }

  return data;
}

export function buildTelegramReservationHtml(reservation, config = RIFA_CONFIG) {
  const numeros = formatNumberList(reservation.numeros || []);
  const valor = formatCurrencyBRL(reservation.valorTotal);
  const contato = formatPhoneBR(reservation.contato);
  const dataHora =
    reservation.dataHoraTexto || formatDateTimeBR(reservation.dataHoraIso);

  return [
    `🧱 <b>Nova reserva — ${escapeHtml(config.tituloCabecalho)}</b>`,
    '',
    `<b>ID da reserva:</b> <code>${escapeHtml(reservation.idReserva)}</code>`,
    `<b>Nome:</b> ${escapeHtml(reservation.nome)}`,
    `<b>Contato:</b> ${escapeHtml(contato)}`,
    `<b>Números selecionados:</b> <code>${escapeHtml(numeros)}</code>`,
    `<b>Quantidade:</b> ${escapeHtml(reservation.quantidade)} | <b>Valor:</b> ${escapeHtml(valor)}`,
    `<b>Data/hora:</b> ${escapeHtml(dataHora)}`,
    '',
    '💡 <i>Lembrete: após conferir o Pix, altere o status para "pago" na planilha ou toque no botão abaixo via bot do Telegram.</i>'
  ].join('\n');
}

export function buildReservationInlineKeyboard(idReserva) {
  return {
    inline_keyboard: [
      [
        { text: '✅ Marcar como PAGO', callback_data: `pago:${idReserva}` },
        { text: '❌ Cancelar', callback_data: `cancelar:${idReserva}` }
      ],
      [{ text: '📋 Ver reservas pendentes', callback_data: 'listar_pendentes' }]
    ]
  };
}

export async function sendTelegramAdminNotification(
  reservation,
  { env = process.env, fetchFn = globalThis.fetch, config = RIFA_CONFIG } = {}
) {
  const tg = getTelegramConfig(env, config);
  if (!tg.enabled) {
    return {
      sent: false,
      skipped: true,
      reason: 'TELEGRAM_BOT_TOKEN ou TELEGRAM_ADMIN_CHAT_ID não configurado.'
    };
  }

  const text = buildTelegramReservationHtml(reservation, config);
  const replyMarkup = buildReservationInlineKeyboard(reservation.idReserva);

  const results = await Promise.allSettled(
    tg.adminChatIds.map((chatId) =>
      callTelegramApi(
        'sendMessage',
        {
          chat_id: chatId,
          text,
          parse_mode: 'HTML',
          reply_markup: replyMarkup
        },
        { token: tg.token, fetchFn }
      )
    )
  );

  const succeeded = results.filter((r) => r.status === 'fulfilled').length;
  const firstError = results.find((r) => r.status === 'rejected')?.reason?.message;

  return {
    sent: succeeded > 0,
    deliveredCount: succeeded,
    totalTargets: tg.adminChatIds.length,
    error: firstError || undefined
  };
}

function resolveCallMeBotTargets(env, adminPhones) {
  const rawTargets = String(env.CALLMEBOT_TARGETS || '').trim();
  if (rawTargets) {
    const parsed = rawTargets
      .split(/[\s,;]+/)
      .map((entry) => {
        const [phone, apikey] = entry.split(':');
        return {
          phone: normalizePhoneDigits(phone),
          apikey: String(apikey || '').trim()
        };
      })
      .filter((t) => t.phone && t.apikey);
    if (parsed.length > 0) return parsed;
  }

  const targets = [];
  if (env.CALLMEBOT_APIKEY_ADM1 && adminPhones[0]) {
    targets.push({
      phone: adminPhones[0],
      apikey: String(env.CALLMEBOT_APIKEY_ADM1).trim()
    });
  }
  if (env.CALLMEBOT_APIKEY_ADM2 && adminPhones[1]) {
    targets.push({
      phone: adminPhones[1],
      apikey: String(env.CALLMEBOT_APIKEY_ADM2).trim()
    });
  }
  if (targets.length > 0) return targets;

  const fallbackKey = String(env.CALLMEBOT_APIKEY || '').trim();
  const fallbackPhone = normalizePhoneDigits(env.CALLMEBOT_PHONE || adminPhones[0]);
  if (fallbackPhone && fallbackKey) {
    return [{ phone: fallbackPhone, apikey: fallbackKey }];
  }
  return [];
}

async function sendSingleWhatsAppMessage(provider, phone, message, reservation, env, fetchFn) {
  if (provider === 'evolution') {
    const baseUrl = String(env.EVOLUTION_API_URL || '').trim().replace(/\/+$/, '');
    const apiKey = String(env.EVOLUTION_API_KEY || '').trim();
    const instance = String(env.EVOLUTION_INSTANCE || '').trim();
    if (!baseUrl || !apiKey || !instance) {
      throw new Error('Variáveis da Evolution API incompletas.');
    }
    const resp = await fetchWithTimeout(
      `${baseUrl}/message/sendText/${encodeURIComponent(instance)}`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: apiKey
        },
        body: JSON.stringify({ number: phone, text: message })
      },
      DEFAULT_TIMEOUT_MS,
      fetchFn
    );
    if (!resp.ok) throw new Error(`Evolution API retornou HTTP ${resp.status}`);
    return true;
  }

  if (provider === 'zapi') {
    const rawUrl = String(env.ZAPI_INSTANCE_URL || '').trim().replace(/\/+$/, '');
    const instanceId = String(env.ZAPI_INSTANCE_ID || '').trim();
    const token = String(env.ZAPI_TOKEN || '').trim();
    const clientToken = String(env.ZAPI_CLIENT_TOKEN || '').trim();
    const endpoint = rawUrl
      ? `${rawUrl}/send-text`
      : `https://api.z-api.io/instances/${encodeURIComponent(instanceId)}/token/${encodeURIComponent(token)}/send-text`;

    const headers = { 'Content-Type': 'application/json' };
    if (clientToken) headers['Client-Token'] = clientToken;

    const resp = await fetchWithTimeout(
      endpoint,
      {
        method: 'POST',
        headers,
        body: JSON.stringify({ phone, message })
      },
      DEFAULT_TIMEOUT_MS,
      fetchFn
    );
    if (!resp.ok) throw new Error(`Z-API retornou HTTP ${resp.status}`);
    return true;
  }

  if (provider === 'cloud') {
    const accessToken = String(env.WHATSAPP_CLOUD_TOKEN || '').trim();
    const phoneNumberId = String(env.WHATSAPP_PHONE_NUMBER_ID || '').trim();
    const resp = await fetchWithTimeout(
      `https://graph.facebook.com/v21.0/${encodeURIComponent(phoneNumberId)}/messages`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`
        },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          to: phone,
          type: 'text',
          text: { body: message }
        })
      },
      DEFAULT_TIMEOUT_MS,
      fetchFn
    );
    if (!resp.ok) throw new Error(`WhatsApp Cloud API retornou HTTP ${resp.status}`);
    return true;
  }

  if (provider === 'webhook') {
    const webhookUrl = String(env.WHATSAPP_WEBHOOK_URL || '').trim();
    if (!webhookUrl) {
      throw new Error('WHATSAPP_WEBHOOK_URL não configurada.');
    }
    const webhookToken = String(env.WHATSAPP_WEBHOOK_TOKEN || '').trim();
    const headers = { 'Content-Type': 'application/json' };
    if (webhookToken) headers.Authorization = `Bearer ${webhookToken}`;

    const resp = await fetchWithTimeout(
      webhookUrl,
      {
        method: 'POST',
        headers,
        body: JSON.stringify({
          event: 'reservation.created',
          phone,
          message,
          reservation
        })
      },
      DEFAULT_TIMEOUT_MS,
      fetchFn
    );
    if (!resp.ok) throw new Error(`Webhook WhatsApp retornou HTTP ${resp.status}`);
    return true;
  }

  throw new Error(`Provedor WhatsApp desconhecido: ${provider}`);
}

export async function sendWhatsAppAdminNotification(
  reservation,
  { env = process.env, fetchFn = globalThis.fetch, config = RIFA_CONFIG } = {}
) {
  const provider = detectWhatsAppProvider(env);
  if (provider === 'none') {
    return {
      sent: false,
      skipped: true,
      provider: 'none',
      reason: 'Nenhum provedor automático de WhatsApp configurado.'
    };
  }

  const message = buildAdminNotificationMessage(reservation, config);
  const adminPhones = resolveAdminWhatsAppPhones(env, config);

  if (provider === 'callmebot') {
    const targets = resolveCallMeBotTargets(env, adminPhones);
    if (!targets.length) {
      return { sent: false, provider, error: 'CALLMEBOT_APIKEY ou telefone ausente.' };
    }

    const results = await Promise.allSettled(
      targets.map(async ({ phone, apikey }) => {
        const url = `https://api.callmebot.com/whatsapp.php?phone=${encodeURIComponent(
          phone
        )}&text=${encodeURIComponent(message)}&apikey=${encodeURIComponent(apikey)}`;
        const resp = await fetchWithTimeout(url, { method: 'GET' }, DEFAULT_TIMEOUT_MS, fetchFn);
        const bodyText = typeof resp.text === 'function' ? await resp.text() : '';
        if (!resp.ok) {
          throw new Error(
            `CallMeBot (${phone}) retornou HTTP ${resp.status}${
              bodyText ? `: ${bodyText.slice(0, 120)}` : ''
            }`
          );
        }
        if (
          bodyText &&
          /(?:^|\b)(?:error|invalid|not activated|apikey is wrong)/i.test(bodyText) &&
          !/message queued/i.test(bodyText)
        ) {
          throw new Error(`CallMeBot (${phone}): ${bodyText.trim().slice(0, 140)}`);
        }
        return phone;
      })
    );

    const succeeded = results.filter((r) => r.status === 'fulfilled').length;
    const firstError = results.find((r) => r.status === 'rejected')?.reason?.message;
    return {
      sent: succeeded > 0,
      provider,
      deliveredCount: succeeded,
      totalTargets: targets.length,
      error: firstError || undefined
    };
  }

  const results = await Promise.allSettled(
    adminPhones.map((phone) =>
      sendSingleWhatsAppMessage(provider, phone, message, reservation, env, fetchFn)
    )
  );

  const succeeded = results.filter((r) => r.status === 'fulfilled').length;
  const firstError = results.find((r) => r.status === 'rejected')?.reason?.message;

  return {
    sent: succeeded > 0,
    provider,
    deliveredCount: succeeded,
    totalTargets: adminPhones.length,
    error: firstError || undefined
  };
}

export async function notifyAdminOnNewReservation(
  reservation,
  options = {}
) {
  const [telegramResult, whatsappResult] = await Promise.allSettled([
    sendTelegramAdminNotification(reservation, options),
    sendWhatsAppAdminNotification(reservation, options)
  ]);

  const telegram =
    telegramResult.status === 'fulfilled'
      ? telegramResult.value
      : { sent: false, error: telegramResult.reason?.message || 'Erro ao enviar Telegram.' };

  const whatsapp =
    whatsappResult.status === 'fulfilled'
      ? whatsappResult.value
      : { sent: false, error: whatsappResult.reason?.message || 'Erro ao enviar WhatsApp.' };

  if (telegram.error) {
    logWarn('[notify] Telegram:', telegram.error);
  } else if (telegram.skipped) {
    logWarn('[notify] Telegram ignorado:', telegram.reason);
  } else if (telegram.sent) {
    logInfo(`[notify] Telegram enviado para ${telegram.deliveredCount} administrador(es).`);
  }

  if (whatsapp.error) {
    logWarn('[notify] WhatsApp:', whatsapp.error);
  } else if (whatsapp.skipped) {
    logWarn('[notify] WhatsApp ignorado:', whatsapp.reason);
  } else if (whatsapp.sent) {
    logInfo(
      `[notify] WhatsApp (${whatsapp.provider}) enviado para ${whatsapp.deliveredCount} administrador(es).`
    );
  }

  return { telegram, whatsapp };
}
