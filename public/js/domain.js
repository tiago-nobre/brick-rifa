/**
 * Regras de domínio compartilhadas entre cliente (navegador) e servidor (Vercel).
 * Módulo ES puro, sem dependências de DOM ou Node.js.
 */

export function formatRaffleNumber(num) {
  const n = Number(num);
  if (!Number.isInteger(n) || n < 0) return String(num ?? '');
  return n < 100 ? String(n).padStart(2, '0') : String(n);
}

export function formatNumberList(numbers) {
  return [...numbers]
    .map(Number)
    .filter((n) => Number.isInteger(n))
    .sort((a, b) => a - b)
    .map(formatRaffleNumber)
    .join(', ');
}

export function formatCurrencyBRL(value) {
  const amount = Number(value) || 0;
  try {
    return new Intl.NumberFormat('pt-BR', {
      style: 'currency',
      currency: 'BRL'
    }).format(amount);
  } catch {
    return `R$ ${amount.toFixed(2).replace('.', ',')}`;
  }
}

export function normalizePhoneDigits(value) {
  return String(value ?? '').replace(/\D/g, '');
}

export function formatPhoneBR(value) {
  const digits = normalizePhoneDigits(value);
  if (digits.length === 11) {
    return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
  }
  if (digits.length === 10) {
    return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
  }
  return digits;
}

export function normalizeFullName(value) {
  return String(value ?? '')
    .trim()
    .replace(/\s+/g, ' ');
}

export function validateReservationInput(input, config) {
  const errors = {};
  const minNum = config.numeroInicial ?? 1;
  const maxNum = config.numeroFinal ?? 1000;

  // Validação dos números selecionados
  const rawNumeros = Array.isArray(input?.numeros) ? input.numeros : [];
  const validNumeros = Array.from(
    new Set(
      rawNumeros
        .map((n) => Number(n))
        .filter((n) => Number.isInteger(n) && n >= minNum && n <= maxNum)
    )
  ).sort((a, b) => a - b);

  if (validNumeros.length === 0) {
    errors.numeros = 'Selecione pelo menos um número disponível para continuar.';
  } else if (
    config.limitePorCompra != null &&
    validNumeros.length > config.limitePorCompra
  ) {
    errors.numeros = `Você pode selecionar no máximo ${config.limitePorCompra} números por reserva.`;
  }

  // Validação do nome completo (obrigatório, pelo menos duas palavras)
  const nome = normalizeFullName(input?.nome);
  if (!nome) {
    errors.nome = 'Informe seu nome completo para continuar.';
  } else {
    const words = nome.split(' ').filter((w) => /[A-Za-zÀ-ÖØ-öø-ÿ]/.test(w));
    if (words.length < 2) {
      errors.nome = 'Informe seu nome completo (nome e sobrenome) para continuar.';
    }
  }

  // Validação do telefone com DDD (obrigatório, apenas números, 10 ou 11 dígitos)
  const rawContato = String(input?.contato ?? '').trim();
  const hasLetters = /[A-Za-zÀ-ÖØ-öø-ÿ]/.test(rawContato);
  const contatoDigits = normalizePhoneDigits(rawContato);

  if (!rawContato && !contatoDigits) {
    errors.contato = 'Informe seu telefone com DDD para continuar.';
  } else if (hasLetters) {
    errors.contato = 'Digite apenas números no telefone com DDD (10 ou 11 dígitos).';
  } else if (!/^\d{10,11}$/.test(contatoDigits) || /^0/.test(contatoDigits)) {
    errors.contato =
      'Informe um telefone válido com DDD (10 ou 11 dígitos, apenas números).';
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    sanitized: {
      nome,
      contato: contatoDigits,
      numeros: validNumeros
    }
  };
}

export function parseNumbersList(raw, minNum = 1, maxNum = 1000) {
  if (raw == null || raw === '') return [];
  const items = Array.isArray(raw) ? raw : String(raw).split(/[\s,;]+/);
  const result = new Set();
  for (const item of items) {
    const cleaned = String(item).trim();
    if (!cleaned) continue;
    const n = Number.parseInt(cleaned, 10);
    if (Number.isInteger(n) && n >= minNum && n <= maxNum) {
      result.add(n);
    }
  }
  return Array.from(result).sort((a, b) => a - b);
}

export function parseDateTimeMs(value) {
  if (value == null || value === '') return Number.NaN;
  if (value instanceof Date) return value.getTime();
  if (typeof value === 'number') return Number.isFinite(value) ? value : Number.NaN;

  const str = String(value).trim();
  if (!str) return Number.NaN;

  // Formato brasileiro: dd/MM/yyyy HH:mm[:ss] (considera fuso -03:00 Brasília)
  const brMatch = str.match(
    /^(\d{2})\/(\d{2})\/(\d{4})(?:[,\s]+(\d{2}):(\d{2})(?::(\d{2}))?)?$/
  );
  if (brMatch) {
    const [, dd, mm, yyyy, hh = '00', mi = '00', ss = '00'] = brMatch;
    const iso = `${yyyy}-${mm}-${dd}T${hh}:${mi}:${ss}-03:00`;
    const parsed = Date.parse(iso);
    return Number.isNaN(parsed) ? Number.NaN : parsed;
  }

  const parsed = Date.parse(str);
  return Number.isNaN(parsed) ? Number.NaN : parsed;
}

export function isReservationActive(row, nowMs, expirationHours = 2) {
  const status = String(row?.status ?? '').trim().toLowerCase();
  if (status === 'pago') return true;
  if (status !== 'reservado') return false;

  const createdMs = parseDateTimeMs(row?.data_hora);
  if (Number.isNaN(createdMs)) return false;

  const expirationMs = expirationHours * 60 * 60 * 1000;
  return nowMs < createdMs + expirationMs;
}

export function deriveNumberStatuses(rows, config, nowMs = Date.now()) {
  const minNum = config.numeroInicial ?? 1;
  const maxNum = config.numeroFinal ?? 1000;
  const expirationHours = config.expiracaoHoras ?? 2;
  const expirationMs = expirationHours * 60 * 60 * 1000;

  const paidSet = new Set();
  const reservedSet = new Set();

  for (const row of rows || []) {
    const status = String(row?.status ?? '').trim().toLowerCase();
    if (status !== 'pago' && status !== 'reservado') continue;

    if (status === 'reservado') {
      const createdMs = parseDateTimeMs(row?.data_hora);
      if (Number.isNaN(createdMs) || nowMs >= createdMs + expirationMs) {
        continue;
      }
    }

    const nums = parseNumbersList(row?.numeros, minNum, maxNum);
    for (const num of nums) {
      if (status === 'pago') {
        paidSet.add(num);
        reservedSet.delete(num);
      } else if (!paidSet.has(num)) {
        reservedSet.add(num);
      }
    }
  }

  const reserved = Array.from(reservedSet).sort((a, b) => a - b);
  const paid = Array.from(paidSet).sort((a, b) => a - b);
  const total = maxNum - minNum + 1;

  return {
    reserved,
    paid,
    counts: {
      total,
      disponiveis: total - reserved.length - paid.length,
      reservados: reserved.length,
      vendidos: paid.length
    }
  };
}

export function pickRandomAvailableNumbers(availableNumbers, requestedCount) {
  const pool = [...availableNumbers];
  const requested = Math.max(0, Math.floor(Number(requestedCount) || 0));
  const targetCount = Math.min(requested, pool.length);

  for (let i = 0; i < targetCount; i += 1) {
    const j = i + Math.floor(Math.random() * (pool.length - i));
    const tmp = pool[i];
    pool[i] = pool[j];
    pool[j] = tmp;
  }

  return {
    selected: pool.slice(0, targetCount).sort((a, b) => a - b),
    requestedCount: requested,
    actualCount: targetCount,
    capped: requested > pool.length
  };
}

export function formatDateTimeBR(msOrIso) {
  const ms = typeof msOrIso === 'number' ? msOrIso : parseDateTimeMs(msOrIso);
  if (Number.isNaN(ms)) return String(msOrIso ?? '');
  try {
    return new Intl.DateTimeFormat('pt-BR', {
      timeZone: 'America/Sao_Paulo',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    }).format(new Date(ms));
  } catch {
    const d = new Date(ms);
    const pad = (v) => String(v).padStart(2, '0');
    return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(
      d.getHours()
    )}:${pad(d.getMinutes())}`;
  }
}

export function formatRemainingTime(remainingMs) {
  if (remainingMs <= 0) {
    return { expired: true, formatted: '00h 00m 00s' };
  }
  const totalSeconds = Math.floor(remainingMs / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const pad = (v) => String(v).padStart(2, '0');
  return {
    expired: false,
    formatted: `${pad(hours)}h ${pad(minutes)}m ${pad(seconds)}s`
  };
}

export function buildWhatsAppMessage(reservation, config) {
  const numerosOrdenados = formatNumberList(reservation.numeros || []);
  const valorFormatado = formatCurrencyBRL(reservation.valorTotal);
  const contatoFormatado = formatPhoneBR(reservation.contato);
  const dataHoraTexto =
    reservation.dataHoraTexto || formatDateTimeBR(reservation.dataHoraIso);

  const lines = [
    `Olá! Fiz uma reserva na ${config.tituloCabecalho} (${config.appName}):`,
    '',
    `*Reserva:* ${reservation.idReserva}`,
    `*Nome:* ${reservation.nome}`,
    `*Contato:* ${contatoFormatado}`,
    `*Números:* ${numerosOrdenados}`,
    `*Quantidade:* ${reservation.quantidade}`,
    `*Valor total:* ${valorFormatado}`,
    `*Data e hora:* ${dataHoraTexto}`,
    '',
    config.whatsapp.perguntaConfirmacao
  ];

  return lines.join('\n');
}

export function buildWhatsAppUrl(reservation, config, adminTarget = null) {
  const message = buildWhatsAppMessage(reservation, config);
  const codigoPais = adminTarget?.whatsappCodigoPais || config.whatsapp.codigoPais;
  const numero = adminTarget?.whatsappNumero || config.whatsapp.numero;
  const phone = `${codigoPais}${normalizePhoneDigits(numero)}`;
  return `https://wa.me/${phone}?text=${encodeURIComponent(message)}`;
}

export function getAdminWhatsAppPhones(config) {
  const admins = Array.isArray(config?.administradores) ? config.administradores : [];
  const phones = admins
    .map((adm) => {
      const cc = adm.whatsappCodigoPais || config?.whatsapp?.codigoPais || '55';
      const num = normalizePhoneDigits(adm.whatsappNumero);
      return num ? `${cc}${num}` : '';
    })
    .filter(Boolean);

  if (phones.length > 0) return Array.from(new Set(phones));

  const fallback = `${config?.whatsapp?.codigoPais || '55'}${normalizePhoneDigits(
    config?.whatsapp?.numero
  )}`;
  return fallback ? [fallback] : [];
}

export function buildAdminNotificationMessage(reservation, config) {
  const numerosOrdenados = formatNumberList(reservation.numeros || []);
  const valorFormatado = formatCurrencyBRL(reservation.valorTotal);
  const contatoFormatado = formatPhoneBR(reservation.contato);
  const dataHoraTexto =
    reservation.dataHoraTexto || formatDateTimeBR(reservation.dataHoraIso);

  return [
    `🧱 Nova reserva na ${config.tituloCabecalho} (${config.appName})`,
    '',
    `ID da reserva: ${reservation.idReserva}`,
    `Nome: ${reservation.nome}`,
    `Contato: ${contatoFormatado}`,
    `Números selecionados: ${numerosOrdenados}`,
    `Quantidade: ${reservation.quantidade} | Valor: ${valorFormatado}`,
    `Data/hora: ${dataHoraTexto}`,
    '',
    'Lembrete: após conferir o Pix, lembre-se de alterar o status na planilha ou confirmar como PAGO via bot do Telegram.'
  ].join('\n');
}

function formatTlvField(tag, value) {
  const str = String(value ?? '');
  const len = String(str.length).padStart(2, '0');
  return `${tag}${len}${str}`;
}

export function normalizePixAscii(value, maxLength = 25) {
  const ascii = String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\x20-\x7E]/g, '')
    .trim()
    .replace(/\s+/g, ' ');
  if (!ascii) return '';
  return maxLength > 0 ? ascii.slice(0, maxLength).trim() : ascii;
}

export function sanitizePixKey(chave, tipoChave = '') {
  const raw = String(chave ?? '').trim();
  if (!raw) return '';
  const tipo = String(tipoChave ?? '').trim().toUpperCase();
  if (tipo === 'CPF' || tipo === 'CNPJ') {
    return raw.replace(/\D/g, '');
  }
  if (tipo === 'TELEFONE' || tipo === 'PHONE' || tipo === 'CELULAR') {
    const digits = raw.replace(/\D/g, '');
    if (!digits) return '';
    if (raw.startsWith('+')) return `+${digits}`;
    if (digits.length === 10 || digits.length === 11) return `+55${digits}`;
    if ((digits.length === 12 || digits.length === 13) && digits.startsWith('55')) {
      return `+${digits}`;
    }
    return `+${digits}`;
  }
  return raw;
}

export function sanitizePixTxid(txid) {
  const cleaned = String(txid ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9]/g, '')
    .slice(0, 25);
  return cleaned || '***';
}

export function computeCrc16Ccitt(payload) {
  const str = String(payload ?? '');
  let crc = 0xffff;
  for (let i = 0; i < str.length; i += 1) {
    crc ^= (str.charCodeAt(i) & 0xff) << 8;
    for (let bit = 0; bit < 8; bit += 1) {
      if ((crc & 0x8000) !== 0) {
        crc = ((crc << 1) ^ 0x1021) & 0xffff;
      } else {
        crc = (crc << 1) & 0xffff;
      }
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

/**
 * Gera o código BR Code EMV (Pix Copia e Cola) estático conforme padrão do Banco Central.
 */
export function buildPixCopyPastePayload({
  chave,
  tipoChave = '',
  beneficiario = '',
  cidade = 'BRASIL',
  valor = 0,
  txid = '',
  descricao = ''
} = {}) {
  const pixKey = sanitizePixKey(chave, tipoChave);
  if (!pixKey) return '';

  const guiField = formatTlvField('00', 'br.gov.bcb.pix');
  const keyField = formatTlvField('01', pixKey);
  const maxDescLen = Math.max(0, 99 - guiField.length - keyField.length - 4);
  const cleanDesc = maxDescLen > 0 ? normalizePixAscii(descricao, maxDescLen) : '';
  const descField = cleanDesc ? formatTlvField('02', cleanDesc) : '';

  const merchantAccountInfo = formatTlvField('26', `${guiField}${keyField}${descField}`);
  const merchantName = normalizePixAscii(beneficiario, 25) || 'RECEBEDOR';
  const merchantCity = normalizePixAscii(cidade, 15) || 'BRASIL';
  const referenceLabel = sanitizePixTxid(txid);
  const amountNum = Number(valor);

  const segments = [
    formatTlvField('00', '01'),
    merchantAccountInfo,
    formatTlvField('52', '0000'),
    formatTlvField('53', '986')
  ];

  if (Number.isFinite(amountNum) && amountNum > 0) {
    segments.push(formatTlvField('54', amountNum.toFixed(2)));
  }

  segments.push(
    formatTlvField('58', 'BR'),
    formatTlvField('59', merchantName),
    formatTlvField('60', merchantCity),
    formatTlvField('62', formatTlvField('05', referenceLabel))
  );

  const payloadWithoutCrc = `${segments.join('')}6304`;
  return `${payloadWithoutCrc}${computeCrc16Ccitt(payloadWithoutCrc)}`;
}

export function buildPixCopyPasteForReservation(reservation, config) {
  return buildPixCopyPastePayload({
    chave: config?.pix?.chave,
    tipoChave: config?.pix?.tipoChave,
    beneficiario: config?.pix?.beneficiario,
    cidade: config?.pix?.cidade || 'BRASIL',
    valor: reservation?.valorTotal,
    txid: reservation?.idReserva
  });
}
