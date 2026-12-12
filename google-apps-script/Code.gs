/**
 * Brick Rifa — Google Apps Script API (Banco de Dados Google Sheets)
 *
 * Planilha esperada (aba "Reservas"):
 * Coluna A: id_reserva
 * Coluna B: data_hora
 * Coluna C: nome
 * Coluna D: contato
 * Coluna E: numeros
 * Coluna F: quantidade
 * Coluna G: valor_total
 * Coluna H: status (reservado, pago, expirado, cancelado)
 * Coluna I: data_pagamento
 *
 * Passo a passo de publicação no README.md.
 */

var SHEET_NAME = 'Reservas';
var TIMEZONE = 'America/Sao_Paulo';
var HEADERS = [
  'id_reserva',
  'data_hora',
  'nome',
  'contato',
  'numeros',
  'quantidade',
  'valor_total',
  'status',
  'data_pagamento'
];

var DEFAULT_EXPIRATION_HOURS = 2;
var DEFAULT_PRICE_PER_NUMBER = 25;
var DEFAULT_MIN_NUMBER = 1;
var DEFAULT_MAX_NUMBER = 1000;

/**
 * Executa a criação/formatação inicial da aba "Reservas".
 * Pode ser executada manualmente uma vez pelo editor do Apps Script.
 */
function setupSheet() {
  var sheet = getOrCreateSheet_();
  sheet.setFrozenRows(1);

  var headerRange = sheet.getRange(1, 1, 1, HEADERS.length);
  headerRange.setValues([HEADERS]);
  headerRange.setFontWeight('bold');
  headerRange.setBackground('#7C3A23');
  headerRange.setFontColor('#FFF8F0');

  // Formatos adequados para evitar perda de zeros à esquerda e datas confusas
  sheet.getRange('A:A').setNumberFormat('@');
  sheet.getRange('B:B').setNumberFormat('dd/MM/yyyy HH:mm:ss');
  sheet.getRange('D:E').setNumberFormat('@');
  sheet.getRange('F:F').setNumberFormat('0');
  sheet.getRange('G:G').setNumberFormat('R$ #,##0.00');
  sheet.getRange('I:I').setNumberFormat('dd/MM/yyyy HH:mm:ss');

  sheet.setColumnWidth(1, 170);
  sheet.setColumnWidth(2, 165);
  sheet.setColumnWidth(3, 230);
  sheet.setColumnWidth(4, 140);
  sheet.setColumnWidth(5, 220);
  sheet.setColumnWidth(6, 100);
  sheet.setColumnWidth(7, 120);
  sheet.setColumnWidth(8, 120);
  sheet.setColumnWidth(9, 165);
}

/**
 * Trigger simples do Google Sheets: ao administrador alterar status para "pago",
 * preenche automaticamente data_pagamento se estiver vazia.
 */
function onEdit(e) {
  if (!e || !e.range) return;
  var sheet = e.range.getSheet();
  if (sheet.getName() !== SHEET_NAME) return;

  var row = e.range.getRow();
  var col = e.range.getColumn();
  if (row <= 1 || col !== 8) return; // Coluna H = status

  var statusVal = String(e.range.getValue() || '').trim().toLowerCase();
  if (statusVal === 'pago') {
    if (String(e.range.getValue()) !== 'pago') {
      e.range.setValue('pago');
    }
    var paymentDateCell = sheet.getRange(row, 9); // Coluna I = data_pagamento
    if (!paymentDateCell.getValue()) {
      paymentDateCell.setValue(new Date());
      paymentDateCell.setNumberFormat('dd/MM/yyyy HH:mm:ss');
    }
  }
}

/**
 * Health check simples via GET (não expõe nenhum dado da planilha).
 */
function doGet() {
  return jsonResponse_({
    ok: true,
    service: 'brick-rifa-sheets-api',
    message: 'API ativa. Utilize requisições POST autenticadas.'
  });
}

/**
 * Endpoint principal chamado exclusivamente pela rota serverless da Vercel.
 */
function doPost(e) {
  try {
    var rawBody = e && e.postData && e.postData.contents ? e.postData.contents : '{}';
    var payload = JSON.parse(rawBody);

    var expectedSecret = PropertiesService.getScriptProperties().getProperty('API_SECRET') || '';
    if (expectedSecret && payload.secret !== expectedSecret) {
      return jsonResponse_({
        ok: false,
        code: 'UNAUTHORIZED',
        error: 'Segredo de autenticação inválido.'
      });
    }

    var action = String(payload.action || '');
    if (action === 'getStatus') {
      return handleGetStatus_(payload);
    }
    if (action === 'createReservation') {
      return handleCreateReservation_(payload);
    }
    if (action === 'listPendingReservations') {
      return handleListPendingReservations_(payload);
    }
    if (action === 'updateReservationStatus') {
      return handleUpdateReservationStatus_(payload);
    }
    if (action === 'getReservationStatus') {
      return handleGetReservationStatus_(payload);
    }

    return jsonResponse_({
      ok: false,
      code: 'UNKNOWN_ACTION',
      error: 'Ação não reconhecida.'
    });
  } catch (err) {
    return jsonResponse_({
      ok: false,
      code: 'INTERNAL_ERROR',
      error: err && err.message ? err.message : 'Erro interno no Apps Script.'
    });
  }
}

function handleGetStatus_(payload) {
  var minNum = Number(payload.minNumber) || DEFAULT_MIN_NUMBER;
  var maxNum = Number(payload.maxNumber) || DEFAULT_MAX_NUMBER;
  var expirationHours = Number(payload.expirationHours) || DEFAULT_EXPIRATION_HOURS;

  var sheet = getOrCreateSheet_();
  var now = new Date();
  var lock = LockService.getScriptLock();
  var hasLock = lock.tryLock(500);

  try {
    var snapshot = readAndMaybeExpireRows_(sheet, now, expirationHours, minNum, maxNum, hasLock);
    return jsonResponse_({
      ok: true,
      reserved: snapshot.reserved,
      paid: snapshot.paid,
      updatedAt: now.toISOString()
    });
  } finally {
    if (hasLock) {
      lock.releaseLock();
    }
  }
}

function handleCreateReservation_(payload) {
  var minNum = Number(payload.minNumber) || DEFAULT_MIN_NUMBER;
  var maxNum = Number(payload.maxNumber) || DEFAULT_MAX_NUMBER;
  var expirationHours = Number(payload.expirationHours) || DEFAULT_EXPIRATION_HOURS;
  var pricePerNumber = Number(payload.pricePerNumber) || DEFAULT_PRICE_PER_NUMBER;

  var nome = String(payload.nome || '').trim().replace(/\s+/g, ' ');
  var contato = String(payload.contato || '').replace(/\D/g, '');
  var requestedNums = normalizeNumberArray_(payload.numeros, minNum, maxNum);

  if (!nome || nome.split(' ').length < 2) {
    return jsonResponse_({
      ok: false,
      code: 'VALIDATION_ERROR',
      field: 'nome',
      error: 'Informe seu nome completo (nome e sobrenome) para continuar.'
    });
  }
  if (!/^\d{10,11}$/.test(contato)) {
    return jsonResponse_({
      ok: false,
      code: 'VALIDATION_ERROR',
      field: 'contato',
      error: 'Informe seu telefone com DDD para continuar.'
    });
  }
  if (!requestedNums.length) {
    return jsonResponse_({
      ok: false,
      code: 'VALIDATION_ERROR',
      field: 'numeros',
      error: 'Selecione pelo menos um número disponível para continuar.'
    });
  }

  var lock = LockService.getScriptLock();
  lock.waitLock(15000);

  try {
    var sheet = getOrCreateSheet_();
    var now = new Date();
    var snapshot = readAndMaybeExpireRows_(sheet, now, expirationHours, minNum, maxNum, true);

    var occupied = {};
    for (var i = 0; i < snapshot.paid.length; i++) {
      occupied[snapshot.paid[i]] = true;
    }
    for (var j = 0; j < snapshot.reserved.length; j++) {
      occupied[snapshot.reserved[j]] = true;
    }

    var conflicts = [];
    for (var k = 0; k < requestedNums.length; k++) {
      if (occupied[requestedNums[k]]) {
        conflicts.push(requestedNums[k]);
      }
    }

    if (conflicts.length > 0) {
      return jsonResponse_({
        ok: false,
        code: 'NUMBERS_UNAVAILABLE',
        conflicts: conflicts,
        reserved: snapshot.reserved,
        paid: snapshot.paid,
        error:
          conflicts.length === 1
            ? 'O número ' + formatNumber_(conflicts[0]) + ' acabou de ser reservado por outra pessoa. Escolha outro.'
            : 'Os números ' + formatNumberList_(conflicts) + ' acabaram de ser reservados por outra pessoa. Escolha outros.'
      });
    }

    var idReserva = generateReservationId_(now);
    var numerosTexto = formatNumberList_(requestedNums);
    var quantidade = requestedNums.length;
    var valorTotal = quantidade * pricePerNumber;

    var nextRow = sheet.getLastRow() + 1;
    var rowRange = sheet.getRange(nextRow, 1, 1, HEADERS.length);

    // Garante formatação texto nas colunas sensíveis antes de gravar
    sheet.getRange(nextRow, 1).setNumberFormat('@');
    sheet.getRange(nextRow, 2).setNumberFormat('dd/MM/yyyy HH:mm:ss');
    sheet.getRange(nextRow, 4, 1, 2).setNumberFormat('@');
    sheet.getRange(nextRow, 7).setNumberFormat('R$ #,##0.00');

    rowRange.setValues([[
      idReserva,
      now,
      nome,
      contato,
      numerosTexto,
      quantidade,
      valorTotal,
      'reservado',
      ''
    ]]);

    SpreadsheetApp.flush();

    var expiresAt = new Date(now.getTime() + expirationHours * 60 * 60 * 1000);
    var updatedReserved = snapshot.reserved.concat(requestedNums).sort(function (a, b) {
      return a - b;
    });

    return jsonResponse_({
      ok: true,
      reservation: {
        idReserva: idReserva,
        dataHoraIso: now.toISOString(),
        dataHoraTexto: Utilities.formatDate(now, TIMEZONE, 'dd/MM/yyyy HH:mm'),
        expiresAtIso: expiresAt.toISOString(),
        nome: nome,
        contato: contato,
        numeros: requestedNums,
        numerosTexto: numerosTexto,
        quantidade: quantidade,
        valorTotal: valorTotal,
        status: 'reservado'
      },
      reserved: updatedReserved,
      paid: snapshot.paid,
      updatedAt: now.toISOString()
    });
  } finally {
    lock.releaseLock();
  }
}

function handleGetReservationStatus_(payload) {
  var idReserva = String(payload.idReserva || '').trim().toUpperCase();
  if (!idReserva) {
    return jsonResponse_({
      ok: false,
      code: 'VALIDATION_ERROR',
      error: 'Informe o idReserva.'
    });
  }

  var expirationHours = Number(payload.expirationHours) || DEFAULT_EXPIRATION_HOURS;
  var sheet = getOrCreateSheet_();
  var lastRow = sheet.getLastRow();
  if (lastRow <= 1) {
    return jsonResponse_({ ok: false, code: 'NOT_FOUND', error: 'Reserva não encontrada.' });
  }

  var nowMs = new Date().getTime();
  var expirationMs = expirationHours * 60 * 60 * 1000;
  var values = sheet.getRange(2, 1, lastRow - 1, HEADERS.length).getValues();

  for (var i = values.length - 1; i >= 0; i--) {
    var row = values[i];
    if (String(row[0] || '').trim().toUpperCase() !== idReserva) continue;

    var status = String(row[7] || '').trim().toLowerCase();
    if (status === 'reservado') {
      var createdMs = parseSheetDateMs_(row[1]);
      if (isNaN(createdMs) || nowMs >= createdMs + expirationMs) {
        status = 'expirado';
      }
    }

    var dataPagamentoTexto = '';
    if (row[8]) {
      dataPagamentoTexto = Object.prototype.toString.call(row[8]) === '[object Date]'
        ? Utilities.formatDate(row[8], TIMEZONE, 'dd/MM/yyyy HH:mm:ss')
        : String(row[8]);
    }

    return jsonResponse_({
      ok: true,
      idReserva: String(row[0]),
      status: status,
      dataPagamento: dataPagamentoTexto
    });
  }

  return jsonResponse_({ ok: false, code: 'NOT_FOUND', error: 'Reserva não encontrada.' });
}

function handleListPendingReservations_(payload) {
  var minNum = Number(payload.minNumber) || DEFAULT_MIN_NUMBER;
  var maxNum = Number(payload.maxNumber) || DEFAULT_MAX_NUMBER;
  var expirationHours = Number(payload.expirationHours) || DEFAULT_EXPIRATION_HOURS;

  var sheet = getOrCreateSheet_();
  var now = new Date();
  var lock = LockService.getScriptLock();
  var hasLock = lock.tryLock(500);

  try {
    readAndMaybeExpireRows_(sheet, now, expirationHours, minNum, maxNum, hasLock);

    var lastRow = sheet.getLastRow();
    var reservations = [];
    if (lastRow > 1) {
      var values = sheet.getRange(2, 1, lastRow - 1, HEADERS.length).getValues();
      var expirationMs = expirationHours * 60 * 60 * 1000;
      var nowMs = now.getTime();

      for (var i = values.length - 1; i >= 0; i--) {
        var row = values[i];
        var status = String(row[7] || '').trim().toLowerCase();
        if (status !== 'reservado') continue;

        var createdMs = parseSheetDateMs_(row[1]);
        if (isNaN(createdMs) || nowMs >= createdMs + expirationMs) continue;

        var nums = parseNumbersFromCell_(row[4], minNum, maxNum);
        var dataHoraTexto = Object.prototype.toString.call(row[1]) === '[object Date]'
          ? Utilities.formatDate(row[1], TIMEZONE, 'dd/MM/yyyy HH:mm')
          : String(row[1] || '');

        reservations.push({
          idReserva: String(row[0] || ''),
          dataHoraTexto: dataHoraTexto,
          nome: String(row[2] || ''),
          contato: String(row[3] || ''),
          numeros: nums,
          numerosTexto: formatNumberList_(nums),
          quantidade: Number(row[5]) || nums.length,
          valorTotal: Number(row[6]) || 0,
          status: 'reservado'
        });
      }
    }

    return jsonResponse_({
      ok: true,
      reservations: reservations,
      updatedAt: now.toISOString()
    });
  } finally {
    if (hasLock) {
      lock.releaseLock();
    }
  }
}

function handleUpdateReservationStatus_(payload) {
  var idReserva = String(payload.idReserva || '').trim().toUpperCase();
  var nextStatus = String(payload.nextStatus || '').trim().toLowerCase();
  var minNum = Number(payload.minNumber) || DEFAULT_MIN_NUMBER;
  var maxNum = Number(payload.maxNumber) || DEFAULT_MAX_NUMBER;
  var expirationHours = Number(payload.expirationHours) || DEFAULT_EXPIRATION_HOURS;

  if (!idReserva) {
    return jsonResponse_({
      ok: false,
      code: 'VALIDATION_ERROR',
      error: 'Informe o ID da reserva.'
    });
  }
  if (nextStatus !== 'pago' && nextStatus !== 'cancelado') {
    return jsonResponse_({
      ok: false,
      code: 'VALIDATION_ERROR',
      error: 'Status permitido apenas para "pago" ou "cancelado".'
    });
  }

  var lock = LockService.getScriptLock();
  lock.waitLock(15000);

  try {
    var sheet = getOrCreateSheet_();
    var lastRow = sheet.getLastRow();
    if (lastRow <= 1) {
      return jsonResponse_({
        ok: false,
        code: 'NOT_FOUND',
        error: 'Reserva não encontrada na planilha.'
      });
    }

    var values = sheet.getRange(2, 1, lastRow - 1, HEADERS.length).getValues();
    var targetIndex = -1;
    for (var i = values.length - 1; i >= 0; i--) {
      if (String(values[i][0] || '').trim().toUpperCase() === idReserva) {
        targetIndex = i;
        break;
      }
    }

    if (targetIndex === -1) {
      return jsonResponse_({
        ok: false,
        code: 'NOT_FOUND',
        error: 'Reserva ' + idReserva + ' não encontrada na planilha.'
      });
    }

    var row = values[targetIndex];
    var sheetRow = targetIndex + 2;
    var previousStatus = String(row[7] || '').trim().toLowerCase();
    var now = new Date();
    var alreadyUpdated = previousStatus === nextStatus;

    if (!alreadyUpdated) {
      sheet.getRange(sheetRow, 8).setValue(nextStatus);
      if (nextStatus === 'pago') {
        var paymentCell = sheet.getRange(sheetRow, 9);
        if (!paymentCell.getValue()) {
          paymentCell.setValue(now);
          paymentCell.setNumberFormat('dd/MM/yyyy HH:mm:ss');
        }
      }
      SpreadsheetApp.flush();
    }

    var snapshot = readAndMaybeExpireRows_(sheet, now, expirationHours, minNum, maxNum, true);
    var nums = parseNumbersFromCell_(row[4], minNum, maxNum);
    var paymentCellValue = sheet.getRange(sheetRow, 9).getValue();
    var dataPagamentoTexto = paymentCellValue
      ? (Object.prototype.toString.call(paymentCellValue) === '[object Date]'
          ? Utilities.formatDate(paymentCellValue, TIMEZONE, 'dd/MM/yyyy HH:mm:ss')
          : String(paymentCellValue))
      : '';

    return jsonResponse_({
      ok: true,
      alreadyUpdated: alreadyUpdated,
      previousStatus: previousStatus,
      reservation: {
        idReserva: String(row[0] || ''),
        nome: String(row[2] || ''),
        contato: String(row[3] || ''),
        numeros: nums,
        numerosTexto: formatNumberList_(nums),
        quantidade: Number(row[5]) || nums.length,
        valorTotal: Number(row[6]) || 0,
        status: nextStatus,
        dataPagamentoTexto: dataPagamentoTexto
      },
      reserved: snapshot.reserved,
      paid: snapshot.paid,
      updatedAt: now.toISOString()
    });
  } finally {
    lock.releaseLock();
  }
}

function getOrCreateSheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(SHEET_NAME);
  }
  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS]);
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function readAndMaybeExpireRows_(sheet, now, expirationHours, minNum, maxNum, canUpdateExpired) {
  var lastRow = sheet.getLastRow();
  var reservedMap = {};
  var paidMap = {};

  if (lastRow <= 1) {
    return { reserved: [], paid: [] };
  }

  var values = sheet.getRange(2, 1, lastRow - 1, HEADERS.length).getValues();
  var expirationMs = expirationHours * 60 * 60 * 1000;
  var nowMs = now.getTime();
  var expiredRowIndices = [];

  for (var i = 0; i < values.length; i++) {
    var row = values[i];
    var status = String(row[7] || '').trim().toLowerCase();
    if (status !== 'pago' && status !== 'reservado') continue;

    if (status === 'reservado') {
      var createdMs = parseSheetDateMs_(row[1]);
      if (isNaN(createdMs) || nowMs >= createdMs + expirationMs) {
        expiredRowIndices.push(i + 2);
        continue;
      }
    }

    var nums = parseNumbersFromCell_(row[4], minNum, maxNum);
    for (var nIdx = 0; nIdx < nums.length; nIdx++) {
      var num = nums[nIdx];
      if (status === 'pago') {
        paidMap[num] = true;
        delete reservedMap[num];
      } else if (!paidMap[num]) {
        reservedMap[num] = true;
      }
    }
  }

  if (canUpdateExpired && expiredRowIndices.length > 0) {
    for (var eIdx = 0; eIdx < expiredRowIndices.length; eIdx++) {
      sheet.getRange(expiredRowIndices[eIdx], 8).setValue('expirado');
    }
    SpreadsheetApp.flush();
  }

  var reserved = Object.keys(reservedMap)
    .map(Number)
    .sort(function (a, b) {
      return a - b;
    });
  var paid = Object.keys(paidMap)
    .map(Number)
    .sort(function (a, b) {
      return a - b;
    });

  return { reserved: reserved, paid: paid };
}

function parseSheetDateMs_(value) {
  if (!value) return NaN;
  if (Object.prototype.toString.call(value) === '[object Date]') {
    return value.getTime();
  }
  var str = String(value).trim();
  if (!str) return NaN;

  var match = str.match(/^(\d{2})\/(\d{2})\/(\d{4})(?:[,\s]+(\d{2}):(\d{2})(?::(\d{2}))?)?$/);
  if (match) {
    var iso = match[3] + '-' + match[2] + '-' + match[1] + 'T' +
      (match[4] || '00') + ':' + (match[5] || '00') + ':' + (match[6] || '00') + '-03:00';
    return Date.parse(iso);
  }
  return Date.parse(str);
}

function parseNumbersFromCell_(cellValue, minNum, maxNum) {
  if (cellValue === null || cellValue === undefined || cellValue === '') return [];
  return normalizeNumberArray_(String(cellValue).split(/[\s,;]+/), minNum, maxNum);
}

function normalizeNumberArray_(items, minNum, maxNum) {
  if (!items || !items.length) return [];
  var seen = {};
  var out = [];
  for (var i = 0; i < items.length; i++) {
    var n = parseInt(String(items[i]).trim(), 10);
    if (!isNaN(n) && n >= minNum && n <= maxNum && !seen[n]) {
      seen[n] = true;
      out.push(n);
    }
  }
  out.sort(function (a, b) {
    return a - b;
  });
  return out;
}

function formatNumber_(n) {
  return n < 100 ? ('0' + n).slice(-2) : String(n);
}

function formatNumberList_(nums) {
  return nums.map(formatNumber_).join(', ');
}

function generateReservationId_(now) {
  var datePart = Utilities.formatDate(now, TIMEZONE, 'yyyyMMdd-HHmm');
  var chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  var suffix = '';
  for (var i = 0; i < 4; i++) {
    suffix += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return 'BR-' + datePart + '-' + suffix;
}

function jsonResponse_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
