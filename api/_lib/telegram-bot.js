import { RIFA_CONFIG } from './config.js';
import {
  buildReservationInlineKeyboard,
  callTelegramApi,
  escapeHtml,
  getTelegramConfig,
  normalizeTelegramUsername,
  registerDiscoveredAdminChatId
} from './notifications.js';
import {
  listPendingReservations,
  updateReservationStatus
} from './sheets.js';
import {
  formatCurrencyBRL,
  formatNumberList,
  formatPhoneBR
} from '../../public/js/domain.js';

function resolveActorAdmin(from, chatId, tgConfig, config = RIFA_CONFIG) {
  const normChat = String(chatId || '').trim();
  const normUser = normalizeTelegramUsername(from?.username);
  const admins = Array.isArray(config?.administradores) ? config.administradores : [];

  const matchedConfigAdmin = admins.find(
    (adm) =>
      (normUser && normalizeTelegramUsername(adm.telegramUsername) === normUser) ||
      (normChat && String(adm.telegramChatId || '').trim() === normChat)
  );

  const authorized = Boolean(
    (normChat && tgConfig.adminChatIds.includes(normChat)) ||
      (normUser && tgConfig.adminUsernames.includes(normUser))
  );

  if (authorized && normUser && normChat) {
    registerDiscoveredAdminChatId(normUser, normChat);
  }

  const displayName = matchedConfigAdmin?.nome
    ? normUser
      ? `${matchedConfigAdmin.nome} (@${normUser})`
      : matchedConfigAdmin.nome
    : normUser
    ? `@${normUser}`
    : [from?.first_name, from?.last_name].filter(Boolean).join(' ') || `ID ${normChat}`;

  return {
    authorized,
    displayName,
    chatId: normChat,
    username: normUser
  };
}

function buildPendingListMessage(reservations) {
  if (!reservations.length) {
    return {
      text: '✅ <b>Nenhuma reserva pendente no momento.</b>\n\nTodas as reservas ativas já foram confirmadas ou expiraram.',
      reply_markup: {
        inline_keyboard: [
          [{ text: '🔄 Atualizar lista', callback_data: 'listar_pendentes' }]
        ]
      }
    };
  }

  const maxItems = 15;
  const shown = reservations.slice(0, maxItems);
  const lines = [
    `📋 <b>Reservas pendentes (${reservations.length})</b>`,
    'Selecione uma reserva abaixo para confirmar o pagamento como <b>PAGO</b>:',
    ''
  ];

  const keyboardRows = shown.map((res) => {
    const nums = res.numerosTexto || formatNumberList(res.numeros || []);
    const shortNums = nums.length > 22 ? `${nums.slice(0, 19)}...` : nums;
    const label = `${res.nome} • ${shortNums} (${res.idReserva.slice(-4)})`;
    return [{ text: label, callback_data: `ver:${res.idReserva}` }];
  });

  if (reservations.length > maxItems) {
    lines.push(`<i>Mostrando as ${maxItems} reservas mais recentes.</i>`);
  }

  keyboardRows.push([{ text: '🔄 Atualizar lista', callback_data: 'listar_pendentes' }]);

  return {
    text: lines.join('\n'),
    reply_markup: { inline_keyboard: keyboardRows }
  };
}

function buildReservationDetailHtml(res) {
  const nums = res.numerosTexto || formatNumberList(res.numeros || []);
  const valor = formatCurrencyBRL(res.valorTotal);
  const contato = formatPhoneBR(res.contato);

  return [
    '🧾 <b>Detalhes da reserva</b>',
    '',
    `<b>ID:</b> <code>${escapeHtml(res.idReserva)}</code>`,
    `<b>Nome:</b> ${escapeHtml(res.nome)}`,
    `<b>Contato:</b> ${escapeHtml(contato)}`,
    `<b>Números:</b> <code>${escapeHtml(nums)}</code>`,
    `<b>Quantidade:</b> ${escapeHtml(res.quantidade)} | <b>Valor:</b> ${escapeHtml(valor)}`,
    res.dataHoraTexto ? `<b>Data/hora:</b> ${escapeHtml(res.dataHoraTexto)}` : '',
    `<b>Status atual:</b> <code>${escapeHtml(res.status || 'reservado')}</code>`,
    '',
    'Escolha uma ação abaixo:'
  ]
    .filter(Boolean)
    .join('\n');
}

function buildUpdatedStatusHtml(result, nextStatus, actorDisplayName = '') {
  const res = result.reservation;
  const nums = res.numerosTexto || formatNumberList(res.numeros || []);
  const valor = formatCurrencyBRL(res.valorTotal);
  const isPaid = nextStatus === 'pago';
  const badge = isPaid ? '✅ PAGAMENTO CONFIRMADO (PAGO)' : '❌ RESERVA CANCELADA';

  return [
    `<b>${badge}</b>`,
    '',
    `<b>ID:</b> <code>${escapeHtml(res.idReserva)}</code>`,
    `<b>Nome:</b> ${escapeHtml(res.nome)}`,
    `<b>Números:</b> <code>${escapeHtml(nums)}</code>`,
    `<b>Valor:</b> ${escapeHtml(valor)}`,
    actorDisplayName
      ? `<b>${isPaid ? 'Aprovado por' : 'Cancelado por'}:</b> ${escapeHtml(actorDisplayName)}`
      : '',
    isPaid && res.dataPagamentoTexto
      ? `<b>Pago em:</b> ${escapeHtml(res.dataPagamentoTexto)}`
      : '',
    '',
    isPaid
      ? '📊 Planilha atualizada para <b>pago</b>. Os números aparecerão como <b>Vendidos</b> na página.'
      : '📊 Planilha atualizada para <b>cancelado</b>. Os números voltaram a ficar disponíveis na página.'
  ]
    .filter(Boolean)
    .join('\n');
}

function buildHelpHtml(actor) {
  return [
    `🤖 <b>Bot Administrativo — ${escapeHtml(RIFA_CONFIG.appName)}</b>`,
    `Olá, <b>${escapeHtml(actor.displayName)}</b>!`,
    `Seu Chat ID: <code>${escapeHtml(actor.chatId)}</code>`,
    '',
    'Comandos disponíveis:',
    '• /pendentes — Lista as reservas aguardando pagamento para você selecionar e marcar como <b>PAGO</b>',
    '• /pagar <code>ID_RESERVA</code> — Marca diretamente uma reserva como <b>pago</b>',
    '• /cancelar <code>ID_RESERVA</code> — Cancela uma reserva pendente',
    '• /ajuda — Mostra esta mensagem',
    '',
    'Ambos os administradores (Tiago Nobre e Marco Antonio) podem confirmar pagamentos por aqui ou pela planilha.'
  ].join('\n');
}

async function safeAnswerCallbackQuery(callApi, payload) {
  try {
    await callApi('answerCallbackQuery', payload);
  } catch (err) {
    if (typeof console !== 'undefined' && typeof console.warn === 'function') {
      console.warn('[telegram-bot] answerCallbackQuery:', err?.message || err);
    }
  }
}

async function safeUpdateMessageOrSend(callApi, { chatId, messageId, text, replyMarkup }) {
  if (messageId) {
    try {
      await callApi('editMessageText', {
        chat_id: chatId,
        message_id: messageId,
        text,
        parse_mode: 'HTML',
        reply_markup: replyMarkup
      });
      return;
    } catch (err) {
      const msg = String(err?.message || '');
      if (msg.includes('message is not modified')) {
        return;
      }
      if (typeof console !== 'undefined' && typeof console.warn === 'function') {
        console.warn('[telegram-bot] editMessageText fallback para sendMessage:', msg);
      }
    }
  }

  await callApi('sendMessage', {
    chat_id: chatId,
    text,
    parse_mode: 'HTML',
    reply_markup: replyMarkup
  });
}

export async function processTelegramUpdate(update, deps = {}) {
  const env = deps.env || process.env;
  const config = deps.config || RIFA_CONFIG;
  const tgConfig = getTelegramConfig(env, config);
  const callApi =
    deps.callTelegramApi ||
    ((method, payload) => callTelegramApi(method, payload, { token: tgConfig.token }));
  const listPending = deps.listPendingReservations || listPendingReservations;
  const updateStatus = deps.updateReservationStatus || updateReservationStatus;

  if (!tgConfig.token) {
    return { ok: false, error: 'TELEGRAM_BOT_TOKEN não configurado.' };
  }

  // 1. Callback query (botões inline)
  if (update?.callback_query) {
    const cq = update.callback_query;
    const chatId = String(cq.message?.chat?.id || cq.from?.id || '');
    const messageId = cq.message?.message_id;
    const data = String(cq.data || '').trim();
    const actor = resolveActorAdmin(cq.from, chatId, tgConfig, config);

    if (!actor.authorized) {
      await safeAnswerCallbackQuery(callApi, {
        callback_query_id: cq.id,
        text: 'Acesso restrito aos administradores (@tiag0w e @marcohygino).',
        show_alert: true
      });
      return { ok: true, unauthorized: true };
    }

    if (data === 'listar_pendentes') {
      try {
        const pending = await listPending();
        const view = buildPendingListMessage(pending.reservations);
        await safeAnswerCallbackQuery(callApi, {
          callback_query_id: cq.id,
          text: `${pending.reservations.length} reserva(s) pendente(s).`
        });
        await callApi('sendMessage', {
          chat_id: chatId,
          text: view.text,
          parse_mode: 'HTML',
          reply_markup: view.reply_markup
        });
        return { ok: true, action: 'listar_pendentes', count: pending.reservations.length };
      } catch (err) {
        await safeAnswerCallbackQuery(callApi, {
          callback_query_id: cq.id,
          text: err.message || 'Erro ao consultar reservas pendentes.',
          show_alert: true
        });
        return { ok: false, action: 'listar_pendentes', error: err.message };
      }
    }

    if (data.startsWith('ver:')) {
      const idReserva = data.slice(4).trim();
      try {
        const pending = await listPending();
        const found = pending.reservations.find(
          (r) => String(r.idReserva).toUpperCase() === idReserva.toUpperCase()
        );

        if (!found) {
          await safeAnswerCallbackQuery(callApi, {
            callback_query_id: cq.id,
            text: 'Esta reserva não está mais pendente (já foi paga, cancelada ou expirou).',
            show_alert: true
          });
          return { ok: true, action: 'ver', found: false };
        }

        await safeAnswerCallbackQuery(callApi, { callback_query_id: cq.id });
        const keyboard = buildReservationInlineKeyboard(found.idReserva);
        await safeUpdateMessageOrSend(callApi, {
          chatId,
          messageId,
          text: buildReservationDetailHtml(found),
          replyMarkup: keyboard
        });
        return { ok: true, action: 'ver', idReserva: found.idReserva };
      } catch (err) {
        await safeAnswerCallbackQuery(callApi, {
          callback_query_id: cq.id,
          text: err.message || 'Erro ao carregar detalhes da reserva.',
          show_alert: true
        });
        return { ok: false, action: 'ver', idReserva, error: err.message };
      }
    }

    if (data.startsWith('pago:') || data.startsWith('cancelar:')) {
      const isPaid = data.startsWith('pago:');
      const idReserva = data.split(':').slice(1).join(':').trim();
      const nextStatus = isPaid ? 'pago' : 'cancelado';

      try {
        const result = await updateStatus(idReserva, nextStatus);
        const toast = result.alreadyUpdated
          ? `Reserva ${idReserva} já estava marcada como ${nextStatus}.`
          : isPaid
          ? `Pagamento confirmado! ${idReserva} agora está PAGO.`
          : `Reserva ${idReserva} cancelada na planilha.`;

        await safeAnswerCallbackQuery(callApi, {
          callback_query_id: cq.id,
          text: toast
        });

        const updatedHtml = buildUpdatedStatusHtml(
          result,
          nextStatus,
          actor.displayName
        );
        const replyMarkup = {
          inline_keyboard: [
            [{ text: '📋 Ver reservas pendentes', callback_data: 'listar_pendentes' }]
          ]
        };

        await safeUpdateMessageOrSend(callApi, {
          chatId,
          messageId,
          text: updatedHtml,
          replyMarkup
        });

        return { ok: true, action: nextStatus, idReserva, actor: actor.displayName, result };
      } catch (err) {
        await safeAnswerCallbackQuery(callApi, {
          callback_query_id: cq.id,
          text: err.message || 'Erro ao atualizar reserva na planilha.',
          show_alert: true
        });
        return { ok: false, action: nextStatus, idReserva, error: err.message };
      }
    }

    await safeAnswerCallbackQuery(callApi, { callback_query_id: cq.id });
    return { ok: true, ignored: true };
  }

  // 2. Mensagem de texto / comando
  const message = update?.message;
  if (!message || !message.text) {
    return { ok: true, ignored: true };
  }

  const chatId = String(message.chat?.id || '');
  const actor = resolveActorAdmin(message.from, chatId, tgConfig, config);
  if (!actor.authorized) {
    await callApi('sendMessage', {
      chat_id: chatId,
      text: `⛔ Acesso restrito aos administradores autorizados (@tiag0w e @marcohygino). Seu Chat ID: ${chatId}`
    });
    return { ok: true, unauthorized: true };
  }

  const text = String(message.text).trim();
  const [rawCmd, ...restArgs] = text.split(/\s+/);
  const cmd = rawCmd.toLowerCase().split('@')[0];
  const arg = restArgs.join(' ').trim();

  if (cmd === '/start' || cmd === '/ajuda' || cmd === '/help' || cmd === '/menu') {
    await callApi('sendMessage', {
      chat_id: chatId,
      text: buildHelpHtml(actor),
      parse_mode: 'HTML',
      reply_markup: {
        inline_keyboard: [
          [{ text: '📋 Listar reservas pendentes', callback_data: 'listar_pendentes' }]
        ]
      }
    });
    return { ok: true, command: cmd, actor: actor.displayName };
  }

  if (cmd === '/pendentes' || cmd === '/reservas') {
    try {
      const pending = await listPending();
      const view = buildPendingListMessage(pending.reservations);
      await callApi('sendMessage', {
        chat_id: chatId,
        text: view.text,
        parse_mode: 'HTML',
        reply_markup: view.reply_markup
      });
      return { ok: true, command: cmd, count: pending.reservations.length };
    } catch (err) {
      await callApi('sendMessage', {
        chat_id: chatId,
        text: `❌ ${escapeHtml(err.message || 'Não foi possível consultar as reservas pendentes.')}`,
        parse_mode: 'HTML'
      });
      return { ok: false, command: cmd, error: err.message };
    }
  }

  if (cmd === '/pagar' || cmd === '/cancelar') {
    const nextStatus = cmd === '/pagar' ? 'pago' : 'cancelado';
    if (!arg) {
      await callApi('sendMessage', {
        chat_id: chatId,
        text: `Use: <code>${cmd} BR-AAAAMMDD-HHMM-XXXX</code> ou use /pendentes para selecionar pelos botões.`,
        parse_mode: 'HTML'
      });
      return { ok: true, command: cmd, missingArg: true };
    }

    try {
      const result = await updateStatus(arg, nextStatus);
      await callApi('sendMessage', {
        chat_id: chatId,
        text: buildUpdatedStatusHtml(result, nextStatus, actor.displayName),
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [
            [{ text: '📋 Ver reservas pendentes', callback_data: 'listar_pendentes' }]
          ]
        }
      });
      return { ok: true, command: cmd, idReserva: arg, actor: actor.displayName, result };
    } catch (err) {
      await callApi('sendMessage', {
        chat_id: chatId,
        text: `❌ ${escapeHtml(err.message || 'Não foi possível atualizar a reserva.')}`,
        parse_mode: 'HTML'
      });
      return { ok: false, command: cmd, error: err.message };
    }
  }

  await callApi('sendMessage', {
    chat_id: chatId,
    text: 'Não entendi esse comando. Use /pendentes para listar reservas aguardando pagamento ou /ajuda para ver os comandos.',
    reply_markup: {
      inline_keyboard: [
        [{ text: '📋 Listar reservas pendentes', callback_data: 'listar_pendentes' }]
      ]
    }
  });
  return { ok: true, unknownCommand: true };
}
