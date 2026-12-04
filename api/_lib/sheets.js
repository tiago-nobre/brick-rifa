import { RIFA_CONFIG } from './config.js';
import {
  deriveNumberStatuses,
  formatDateTimeBR,
  formatNumberList
} from '../../public/js/domain.js';

// Armazenamento em memória usado apenas quando USE_LOCAL_MOCK=true
const mockRows = [];

function createHttpError(statusCode, message, extra = {}) {
  const err = new Error(message);
  err.statusCode = statusCode;
  Object.assign(err, extra);
  return err;
}

function generateLocalId(now) {
  const pad = (v) => String(v).padStart(2, '0');
  const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(
    now.getDate()
  )}-${pad(now.getHours())}${pad(now.getMinutes())}`;
  const suffix = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `BR-${stamp}-${suffix}`;
}

async function callAppsScript(payload) {
  const url = process.env.GOOGLE_APPS_SCRIPT_URL;
  if (!url) {
    throw createHttpError(
      503,
      'Integração com a planilha ainda não configurada. Defina GOOGLE_APPS_SCRIPT_URL nas variáveis de ambiente da Vercel.'
    );
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      redirect: 'follow',
      signal: controller.signal,
      body: JSON.stringify({
        ...payload,
        secret: process.env.APPS_SCRIPT_SECRET || ''
      })
    });

    const rawText = await response.text();
    let data;
    try {
      data = JSON.parse(rawText);
    } catch {
      const looksLikeHtml = rawText.trim().startsWith('<');
      throw createHttpError(
        502,
        looksLikeHtml
          ? "Não foi possível ler a planilha: o Apps Script retornou uma página HTML. Verifique se a implantação está publicada para 'Qualquer pessoa' e se a URL termina em /exec."
          : 'Resposta inválida da API da planilha.'
      );
    }

    if (!response.ok) {
      throw createHttpError(
        502,
        data?.error || 'Falha de comunicação com o Google Apps Script.'
      );
    }

    return data;
  } catch (err) {
    if (err.name === 'AbortError') {
      throw createHttpError(
        504,
        'Tempo esgotado ao acessar a planilha do Google Sheets. Tente novamente em instantes.'
      );
    }
    if (err.statusCode) throw err;
    throw createHttpError(
      502,
      'Não foi possível conectar à planilha do Google Sheets. Verifique sua conexão e tente novamente.'
    );
  } finally {
    clearTimeout(timeout);
  }
}

export async function fetchNumberStatuses() {
  if (process.env.USE_LOCAL_MOCK === 'true') {
    const derived = deriveNumberStatuses(mockRows, RIFA_CONFIG, Date.now());
    return {
      reserved: derived.reserved,
      paid: derived.paid,
      counts: derived.counts,
      updatedAt: new Date().toISOString()
    };
  }

  const result = await callAppsScript({
    action: 'getStatus',
    minNumber: RIFA_CONFIG.numeroInicial,
    maxNumber: RIFA_CONFIG.numeroFinal,
    expirationHours: RIFA_CONFIG.expiracaoHoras
  });

  if (!result.ok) {
    throw createHttpError(
      result.code === 'UNAUTHORIZED' ? 500 : 502,
      result.error || 'Não foi possível consultar os números na planilha.'
    );
  }

  const total = RIFA_CONFIG.numeroFinal - RIFA_CONFIG.numeroInicial + 1;
  const reserved = Array.isArray(result.reserved) ? result.reserved : [];
  const paid = Array.isArray(result.paid) ? result.paid : [];

  return {
    reserved,
    paid,
    counts: {
      total,
      disponiveis: total - reserved.length - paid.length,
      reservados: reserved.length,
      vendidos: paid.length
    },
    updatedAt: result.updatedAt || new Date().toISOString()
  };
}

export async function createSheetReservation({ nome, contato, numeros }) {
  if (process.env.USE_LOCAL_MOCK === 'true') {
    const now = new Date();
    const derived = deriveNumberStatuses(mockRows, RIFA_CONFIG, now.getTime());
    const occupied = new Set([...derived.reserved, ...derived.paid]);
    const conflicts = numeros.filter((n) => occupied.has(n));

    if (conflicts.length > 0) {
      throw createHttpError(409, 'Alguns números selecionados não estão mais disponíveis.', {
        code: 'NUMBERS_UNAVAILABLE',
        conflicts,
        reserved: derived.reserved,
        paid: derived.paid
      });
    }

    const idReserva = generateLocalId(now);
    const quantidade = numeros.length;
    const valorTotal = quantidade * RIFA_CONFIG.valorPorNumero;
    const expiresAt = new Date(
      now.getTime() + RIFA_CONFIG.expiracaoHoras * 60 * 60 * 1000
    );

    mockRows.push({
      id_reserva: idReserva,
      data_hora: now.toISOString(),
      nome,
      contato,
      numeros: formatNumberList(numeros),
      quantidade,
      valor_total: valorTotal,
      status: 'reservado',
      data_pagamento: ''
    });

    const updated = deriveNumberStatuses(mockRows, RIFA_CONFIG, now.getTime());
    return {
      reservation: {
        idReserva,
        dataHoraIso: now.toISOString(),
        dataHoraTexto: formatDateTimeBR(now.getTime()),
        expiresAtIso: expiresAt.toISOString(),
        nome,
        contato,
        numeros,
        numerosTexto: formatNumberList(numeros),
        quantidade,
        valorTotal,
        status: 'reservado'
      },
      reserved: updated.reserved,
      paid: updated.paid,
      counts: updated.counts,
      updatedAt: now.toISOString()
    };
  }

  const result = await callAppsScript({
    action: 'createReservation',
    nome,
    contato,
    numeros,
    minNumber: RIFA_CONFIG.numeroInicial,
    maxNumber: RIFA_CONFIG.numeroFinal,
    expirationHours: RIFA_CONFIG.expiracaoHoras,
    pricePerNumber: RIFA_CONFIG.valorPorNumero
  });

  if (!result.ok) {
    if (result.code === 'NUMBERS_UNAVAILABLE') {
      throw createHttpError(
        409,
        result.error || 'Um ou mais números escolhidos não estão mais disponíveis.',
        {
          code: 'NUMBERS_UNAVAILABLE',
          conflicts: result.conflicts || [],
          reserved: result.reserved || [],
          paid: result.paid || []
        }
      );
    }
    if (result.code === 'VALIDATION_ERROR') {
      throw createHttpError(400, result.error || 'Dados inválidos para reserva.', {
        code: 'VALIDATION_ERROR',
        field: result.field
      });
    }
    throw createHttpError(
      502,
      result.error || 'Falha ao gravar a reserva na planilha.'
    );
  }

  const total = RIFA_CONFIG.numeroFinal - RIFA_CONFIG.numeroInicial + 1;
  const reserved = Array.isArray(result.reserved) ? result.reserved : [];
  const paid = Array.isArray(result.paid) ? result.paid : [];

  return {
    reservation: result.reservation,
    reserved,
    paid,
    counts: {
      total,
      disponiveis: total - reserved.length - paid.length,
      reservados: reserved.length,
      vendidos: paid.length
    },
    updatedAt: result.updatedAt || new Date().toISOString()
  };
}
