if (typeof globalThis.process === 'undefined') {
  globalThis.process = { env: {} };
}
globalThis.process.env.USE_LOCAL_MOCK = 'true';

if (typeof print !== 'function') {
  globalThis.print = (...args) => console.log(...args);
}

const {
  getNotificationDiagnostics,
  sendTelegramAdminNotification,
  sendWhatsAppAdminNotification
} = await import('../api/_lib/notifications.js');
const { processTelegramUpdate } = await import('../api/_lib/telegram-bot.js');
const { default: reservasHandler } = await import('../api/reservas.js');
const { default: numerosHandler } = await import('../api/numeros.js');
const { default: telegramHandler } = await import('../api/telegram.js');

function assert(cond, msg) {
  if (!cond) throw new Error(`FALHA NO TESTE: ${msg}`);
}

function createMockRes() {
  return {
    statusCode: 200,
    headers: {},
    body: null,
    setHeader(k, v) {
      this.headers[k] = v;
    },
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    }
  };
}

const sampleReservation = {
  idReserva: 'BR-20261210-0100-Z9K2',
  nome: 'Ana Paula Souza',
  contato: '27998887766',
  numeros: [5, 19, 120],
  quantidade: 3,
  valorTotal: 75,
  dataHoraTexto: '10/12/2026 01:00'
};

// 1. Notificação automática Telegram para os dois administradores com botões inline
{
  const calls = [];
  const mockFetch = async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body) });
    return {
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ ok: true, result: { message_id: 101 } })
    };
  };

  const result = await sendTelegramAdminNotification(sampleReservation, {
    env: {
      TELEGRAM_BOT_TOKEN: '123:ABC',
      TELEGRAM_ADMIN_CHAT_ID: '999888,555444'
    },
    fetchFn: mockFetch
  });

  assert(result.sent === true, 'Telegram enviado');
  assert(result.deliveredCount === 2, 'enviado para os 2 administradores');
  assert(calls.length === 2, '2 chamadas à Bot API');
  const sentBody = calls[0].body;
  assert(sentBody.chat_id === '999888', 'enviado para adm 1');
  assert(calls[1].body.chat_id === '555444', 'enviado para adm 2');
  assert(sentBody.text.includes('Ana Paula Souza'), 'contém nome');
  assert(sentBody.text.includes('05, 19, 120'), 'contém números');
  assert(sentBody.text.includes('BR-20261210-0100-Z9K2'), 'contém id');
  assert(sentBody.text.includes('planilha'), 'contém lembrete da planilha');
  assert(
    sentBody.reply_markup.inline_keyboard[0][0].callback_data ===
      'pago:BR-20261210-0100-Z9K2',
    'botão PAGO inclui id da reserva'
  );
  print('✓ Notificação automática do Telegram envia para os 2 ADMs + botão PAGO');
}

// 2. Notificação automática WhatsApp para os 2 ADMs (CallMeBot e Webhook genérico)
{
  const calls = [];
  const mockFetch = async (url, init) => {
    calls.push({ url, method: init?.method || 'GET', body: init?.body });
    return { ok: true, status: 200, text: async () => 'OK' };
  };

  const cmb = await sendWhatsAppAdminNotification(sampleReservation, {
    env: {
      WHATSAPP_PROVIDER: 'callmebot',
      CALLMEBOT_APIKEY_ADM1: 'key-tiago',
      CALLMEBOT_APIKEY_ADM2: 'key-marco'
    },
    fetchFn: mockFetch
  });
  assert(cmb.sent === true && cmb.provider === 'callmebot', 'CallMeBot enviado');
  assert(cmb.deliveredCount === 2, 'CallMeBot enviado para os 2 números');
  assert(calls[0].url.includes('5585985398223'), 'inclui telefone Tiago');
  assert(calls[1].url.includes('5527997317564'), 'inclui telefone Marco');
  assert(
    decodeURIComponent(calls[0].url).includes('BR-20261210-0100-Z9K2'),
    'mensagem WhatsApp contém id'
  );

  const wh = await sendWhatsAppAdminNotification(sampleReservation, {
    env: {
      WHATSAPP_PROVIDER: 'webhook',
      WHATSAPP_WEBHOOK_URL: 'https://hooks.exemplo.local/whatsapp'
    },
    fetchFn: mockFetch
  });
  assert(wh.sent === true && wh.provider === 'webhook', 'Webhook WhatsApp enviado');
  assert(wh.deliveredCount === 2, 'Webhook disparado para os 2 administradores');
  const whPayload1 = JSON.parse(calls[2].body);
  const whPayload2 = JSON.parse(calls[3].body);
  assert(whPayload1.phone === '5585985398223', 'webhook 1 para Tiago');
  assert(whPayload2.phone === '5527997317564', 'webhook 2 para Marco');
  assert(whPayload1.message.includes('Ana Paula Souza'), 'webhook inclui nome');
  assert(whPayload1.message.includes('05, 19, 120'), 'webhook inclui números');

  const invalidCallMeBot = await sendWhatsAppAdminNotification(sampleReservation, {
    env: {
      WHATSAPP_PROVIDER: 'callmebot',
      CALLMEBOT_APIKEY_ADM1: 'invalid-key'
    },
    fetchFn: async () => ({
      ok: true,
      status: 200,
      text: async () => 'ERROR: APIKey is invalid'
    })
  });
  assert(invalidCallMeBot.sent === false, 'detecta erro no corpo do CallMeBot');
  assert(
    invalidCallMeBot.error.includes('APIKey is invalid'),
    'expõe motivo do erro CallMeBot'
  );

  const diagOff = getNotificationDiagnostics({});
  assert(diagOff.whatsappAutoConfigurado === false, 'diagnóstico indica não configurado');
  assert(diagOff.whatsappMotivo.includes('WHATSAPP_PROVIDER'), 'diagnóstico orienta envio');
  const diagOn = getNotificationDiagnostics({
    WHATSAPP_PROVIDER: 'callmebot',
    CALLMEBOT_APIKEY_ADM1: 'k1',
    CALLMEBOT_APIKEY_ADM2: 'k2'
  });
  assert(diagOn.whatsappAutoConfigurado === true, 'diagnóstico indica pronto');
  assert(diagOn.whatsappDestinatarios === 2, 'diagnóstico conta 2 destinatários');

  const diagWebhookMissing = getNotificationDiagnostics({
    WHATSAPP_PROVIDER: 'webhook'
  });
  assert(
    diagWebhookMissing.whatsappAutoConfigurado === false,
    'diagnóstico detecta falta de WHATSAPP_WEBHOOK_URL'
  );

  const diagWebhookReady = getNotificationDiagnostics({
    WHATSAPP_PROVIDER: 'webhook',
    WHATSAPP_WEBHOOK_URL: 'https://hooks.exemplo.local/whatsapp'
  });
  assert(
    diagWebhookReady.whatsappAutoConfigurado === true,
    'diagnóstico confirma webhook pronto'
  );

  print('✓ Notificação automática do WhatsApp envia para os 2 ADMs configurados');
}

// 3. Fluxo completo Bot Telegram + Mock Sheet: reservar -> /pendentes -> selecionar -> PAGO -> grade atualizada
{
  const createRes = createMockRes();
  await reservasHandler(
    {
      method: 'POST',
      body: { nome: 'Pedro Henrique', contato: '27991112233', numeros: [10, 20] }
    },
    createRes
  );
  assert(createRes.statusCode === 201, 'reserva criada no mock');
  const idReserva = createRes.body.reservation.idReserva;

  const botCalls = [];
  const mockCallApi = async (method, payload) => {
    botCalls.push({ method, payload });
    return { ok: true };
  };
  const env = {
    TELEGRAM_BOT_TOKEN: '123:ABC',
    TELEGRAM_ADMIN_CHAT_ID: '777000'
  };

  // Usuário não autorizado deve ser bloqueado
  const unauth = await processTelegramUpdate(
    { message: { chat: { id: 111222 }, text: '/pendentes' } },
    { env, callTelegramApi: mockCallApi }
  );
  assert(unauth.unauthorized === true, 'bloqueia usuário não autorizado');
  assert(
    botCalls[botCalls.length - 1].payload.text.includes('Acesso restrito'),
    'informa acesso restrito'
  );

  // Adm 01 (@tiag0w) lista pendentes por username mesmo sem chat_id prévio no env
  await processTelegramUpdate(
    { message: { chat: { id: 777001 }, from: { username: 'tiag0w' }, text: '/pendentes' } },
    { env, callTelegramApi: mockCallApi }
  );
  const listMsg = botCalls[botCalls.length - 1].payload;
  assert(
    listMsg.reply_markup.inline_keyboard[0][0].callback_data === `ver:${idReserva}`,
    'lista traz botão para selecionar a reserva'
  );

  // Adm 02 (@marcohygino) seleciona a reserva
  await processTelegramUpdate(
    {
      callback_query: {
        id: 'cq-1',
        from: { id: 777002, username: 'marcohygino' },
        message: { chat: { id: 777002 }, message_id: 50 },
        data: `ver:${idReserva}`
      }
    },
    { env, callTelegramApi: mockCallApi }
  );
  const detailMsg = botCalls[botCalls.length - 1].payload;
  assert(detailMsg.text.includes('Pedro Henrique'), 'detalhe mostra nome');
  assert(detailMsg.text.includes('10, 20'), 'detalhe mostra números');

  // Adm 02 (@marcohygino) clica em PAGO
  await processTelegramUpdate(
    {
      callback_query: {
        id: 'cq-2',
        from: { id: 777002, username: 'marcohygino' },
        message: { chat: { id: 777002 }, message_id: 50 },
        data: `pago:${idReserva}`
      }
    },
    { env, callTelegramApi: mockCallApi }
  );
  const paidEditMsg = botCalls[botCalls.length - 1].payload;
  assert(
    paidEditMsg.text.includes('PAGAMENTO CONFIRMADO (PAGO)'),
    'mensagem editada confirma PAGO'
  );
  assert(
    paidEditMsg.text.includes('Marco Antonio Hygino Barcellos'),
    'mensagem registra qual administrador aprovou'
  );

  // Grade /api/numeros reflete números vendidos automaticamente
  const numsRes = createMockRes();
  await numerosHandler({ method: 'GET' }, numsRes);
  assert(
    JSON.stringify(numsRes.body.paid) === JSON.stringify([10, 20]),
    'números passaram para vendidos (paid)'
  );
  assert(numsRes.body.reserved.length === 0, 'números saíram de reserved');
  print('✓ Bot do Telegram seleciona reserva, marca PAGO e atualiza planilha/página');
}

// 4. Segurança do webhook /api/telegram com TELEGRAM_WEBHOOK_SECRET
{
  const prevSecret = process.env.TELEGRAM_WEBHOOK_SECRET;
  process.env.TELEGRAM_WEBHOOK_SECRET = 'segredo-webhook';

  const resForbidden = createMockRes();
  await telegramHandler(
    { method: 'POST', headers: { 'x-telegram-bot-api-secret-token': 'errado' }, body: {} },
    resForbidden
  );
  assert(resForbidden.statusCode === 401, 'rejeita webhook sem segredo válido');

  if (prevSecret === undefined) delete process.env.TELEGRAM_WEBHOOK_SECRET;
  else process.env.TELEGRAM_WEBHOOK_SECRET = prevSecret;
  print('✓ Webhook /api/telegram valida X-Telegram-Bot-Api-Secret-Token');
}

// 5. Resiliência do bot: answerCallbackQuery expirado não impede editMessageText e /pendentes trata erro
{
  const env = {
    TELEGRAM_BOT_TOKEN: '123:ABC',
    TELEGRAM_ADMIN_CHAT_ID: '1129603143'
  };
  const calls = [];
  const resilientUpdate = await processTelegramUpdate(
    {
      callback_query: {
        id: 'cq-expired',
        from: { id: 1129603143, username: 'tiag0w' },
        message: { chat: { id: 1129603143 }, message_id: 99 },
        data: 'pago:BR-TEST-1'
      }
    },
    {
      env,
      updateReservationStatus: async (id, st) => ({
        alreadyUpdated: false,
        reservation: {
          idReserva: id,
          nome: 'Teste',
          numeros: [1],
          numerosTexto: '01',
          quantidade: 1,
          valorTotal: 25,
          status: st
        }
      }),
      callTelegramApi: async (method, payload) => {
        calls.push({ method, payload });
        if (method === 'answerCallbackQuery') {
          throw new Error('Bad Request: query is too old and response timeout expired');
        }
        return { ok: true };
      }
    }
  );
  assert(resilientUpdate.ok === true, 'continua mesmo se answerCallbackQuery expirar');
  assert(
    calls.some((c) => c.method === 'editMessageText'),
    'ainda edita a mensagem confirmando PAGO'
  );

  const errCalls = [];
  const pendingErr = await processTelegramUpdate(
    { message: { chat: { id: 1129603143 }, from: { username: 'tiag0w' }, text: '/pendentes' } },
    {
      env,
      listPendingReservations: async () => {
        throw new Error('Falha simulada na planilha');
      },
      callTelegramApi: async (method, payload) => {
        errCalls.push({ method, payload });
        return { ok: true };
      }
    }
  );
  assert(pendingErr.ok === false, 'retorna ok=false controlado no erro de /pendentes');
  assert(
    errCalls[0].payload.text.includes('Falha simulada na planilha'),
    'informa o erro ao administrador no chat'
  );
  print('✓ Bot Telegram trata erros de callback/planilha sem travar interação');
}

print('\nTodos os 5 testes de notificações e bot do Telegram passaram!');
