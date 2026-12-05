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

function normalizeAppsScriptUrl() {
  const raw = process.env.GOOGLE_APPS_SCRIPT_URL || '';
  return raw.trim().replace(/^["']|["']$/g, '');
}

function extractHtmlTitle(html) {
  const match = String(html || '').match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  if (!match) return '';
  return match[1].replace(/\s+/g, ' ').trim().slice(0, 120);
}

function diagnoseHtmlResponse(rawText, finalUrl, statusCode, configuredUrl) {
  const lower = String(rawText || '').toLowerCase();
  const host = (() => {
    try {
      return new URL(finalUrl || configuredUrl).hostname;
    } catch {
      return '';
    }
  })();

  if (
    host.includes('accounts.google.com') ||
    lower.includes('servicelogin') ||
    lower.includes('fazer login') ||
    lower.includes('sign in - google accounts')
  ) {
    return (
      "O Google redirecionou a requisição para tela de login. No Apps Script, vá em 'Implantar → Gerenciar implantações → Editar' e confirme que 'Quem pode acessar' está exatamente como 'Qualquer pessoa' (e não 'Qualquer pessoa com Conta do Google' ou 'Apenas eu'). Se usar conta Google Workspace (corporativa/escolar), ela pode bloquear acesso anônimo; nesse caso, use uma conta @gmail.com pessoal."
    );
  }

  if (
    lower.includes('script function not found') ||
    lower.includes('função de script não encontrada')
  ) {
    return (
      "O Apps Script não encontrou a função doPost na versão publicada. Salve o arquivo Code.gs e atualize a implantação escolhendo 'Gerenciar implantações → Editar → Versão: Nova versão → Implantar'."
    );
  }

  if (
    lower.includes('authorization is required') ||
    lower.includes('permissão necessária')
  ) {
    return (
      'O Apps Script ainda não recebeu autorização para acessar a planilha. No editor do Apps Script, execute a função setupSheet uma vez e conceda as permissões.'
    );
  }

  if (
    statusCode === 404 ||
    lower.includes('page not found') ||
    lower.includes('não foi possível abrir o arquivo')
  ) {
    return (
      'URL do Apps Script não encontrada (404). Verifique se a variável GOOGLE_APPS_SCRIPT_URL na Vercel contém a URL completa da implantação ativa terminada em /exec e faça um Redeploy na Vercel.'
    );
  }

  const title = extractHtmlTitle(rawText);
  const details = [
    statusCode ? `HTTP ${statusCode}` : '',
    host ? `host: ${host}` : '',
    title ? `título: "${title}"` : ''
  ]
    .filter(Boolean)
    .join(', ');

  return `Não foi possível ler a planilha: o Apps Script retornou uma página HTML (${details || 'sem detalhes'}). Verifique se a implantação está como 'Qualquer pessoa' com 'Nova versão' publicada, se a URL termina em /exec e se você fez Redeploy na Vercel após salvar as variáveis.`;
}

async function fetchFollowingAppsScriptRedirects(url, init, signal) {
  let currentUrl = url;
  let currentInit = { ...init, redirect: 'manual', signal };

  for (let hop = 0; hop < 6; hop += 1) {
    const response = await fetch(currentUrl, currentInit);

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      if (!location) return response;

      const nextUrl = new URL(location, currentUrl).toString();
      if (nextUrl.includes('accounts.google.com')) {
        return {
          ok: false,
          status: response.status,
          url: nextUrl,
          text: async () => '<html><title>Sign in - Google Accounts</title>ServiceLogin</html>'
        };
      }

      currentUrl = nextUrl;
      // 301, 302 e 303 redirecionam o POST do Apps Script para GET no script.googleusercontent.com
      if (response.status === 301 || response.status === 302 || response.status === 303) {
        currentInit = {
          method: 'GET',
          headers: { Accept: 'application/json, text/plain, */*' },
          redirect: 'manual',
          signal
        };
      }
      continue;
    }

    return response;
  }

  throw createHttpError(502, 'Excesso de redirecionamentos ao acessar o Google Apps Script.');
}

async function callAppsScript(payload) {
  const url = normalizeAppsScriptUrl();
  if (!url) {
    throw createHttpError(
      503,
      'Integração com a planilha ainda não configurada. Defina GOOGLE_APPS_SCRIPT_URL nas variáveis de ambiente da Vercel e faça Redeploy.'
    );
  }

  if (!url.startsWith('https://')) {
    throw createHttpError(
      500,
      'A variável GOOGLE_APPS_SCRIPT_URL está inválida: precisa começar com https://'
    );
  }

  if (/\/dev(\?.*)?$/i.test(url)) {
    throw createHttpError(
      502,
      "A variável GOOGLE_APPS_SCRIPT_URL está usando a URL de teste (/dev). Implante o App da Web no Apps Script e use a URL terminada em /exec."
    );
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);

  try {
    const response = await fetchFollowingAppsScriptRedirects(
      url,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'text/plain;charset=utf-8',
          Accept: 'application/json, text/plain, */*'
        },
        body: JSON.stringify({
          ...payload,
          secret: (process.env.APPS_SCRIPT_SECRET || '').trim()
        })
      },
      controller.signal
    );

    const rawText = await response.text();
    let data;
    try {
      data = JSON.parse(rawText);
    } catch {
      const trimmed = rawText.trim();
      const looksLikeHtml =
        trimmed.startsWith('<') || trimmed.toLowerCase().includes('<html');
      throw createHttpError(
        502,
        looksLikeHtml
          ? diagnoseHtmlResponse(rawText, response.url, response.status, url)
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

export async function diagnoseAppsScriptConnection() {
  const url = normalizeAppsScriptUrl();
  const secretConfigured = Boolean((process.env.APPS_SCRIPT_SECRET || '').trim());
  const mockEnabled = process.env.USE_LOCAL_MOCK === 'true';

  const checks = {
    modoMock: mockEnabled,
    urlConfigurada: Boolean(url),
    urlFormatoHttps: url.startsWith('https://'),
    terminaEmExec: /\/exec(\?.*)?$/i.test(url),
    secretConfigurado: secretConfigured,
    doGetOk: false,
    doPostOk: false
  };

  if (mockEnabled) {
    return {
      ok: true,
      checks,
      message: 'Modo mock local ativo (USE_LOCAL_MOCK=true).'
    };
  }

  if (!checks.urlConfigurada || !checks.urlFormatoHttps || !checks.terminaEmExec) {
    return {
      ok: false,
      checks,
      error: !checks.urlConfigurada
        ? 'GOOGLE_APPS_SCRIPT_URL não está definida.'
        : !checks.terminaEmExec
        ? 'GOOGLE_APPS_SCRIPT_URL precisa terminar em /exec.'
        : 'GOOGLE_APPS_SCRIPT_URL inválida.'
    };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);
  try {
    const getResp = await fetchFollowingAppsScriptRedirects(
      url,
      { method: 'GET', headers: { Accept: 'application/json' } },
      controller.signal
    );
    const getText = await getResp.text();
    try {
      const getData = JSON.parse(getText);
      checks.doGetOk = Boolean(getData?.ok);
    } catch {
      return {
        ok: false,
        checks,
        error: diagnoseHtmlResponse(getText, getResp.url, getResp.status, url)
      };
    }
  } catch (err) {
    return {
      ok: false,
      checks,
      error: err.message || 'Erro ao testar GET no Apps Script.'
    };
  } finally {
    clearTimeout(timeout);
  }

  try {
    await fetchNumberStatuses();
    checks.doPostOk = true;
    return {
      ok: true,
      checks,
      message: 'Comunicação com a planilha Google Sheets funcionando normalmente.'
    };
  } catch (err) {
    return {
      ok: false,
      checks,
      error: err.message
    };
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
