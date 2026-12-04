import { RIFA_CONFIG } from '../public/config/rifa.config.js';
import {
  buildWhatsAppMessage,
  buildWhatsAppUrl,
  deriveNumberStatuses,
  formatCurrencyBRL,
  formatNumberList,
  formatPhoneBR,
  formatRaffleNumber,
  formatRemainingTime,
  parseDateTimeMs,
  pickRandomAvailableNumbers,
  validateReservationInput
} from '../public/js/domain.js';

function assert(condition, message) {
  if (!condition) {
    throw new Error(`FALHA NO TESTE: ${message}`);
  }
}

function assertEqual(actual, expected, message) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) {
    throw new Error(`FALHA NO TESTE (${message}): esperado ${e}, obtido ${a}`);
  }
}

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  print(`✓ ${name}`);
}

// Em Node.js, define print como console.log se necessário
if (typeof print !== 'function') {
  globalThis.print = (...args) => console.log(...args);
}

test('formatação de números 01..1000', () => {
  assertEqual(formatRaffleNumber(1), '01', '1 -> 01');
  assertEqual(formatRaffleNumber(9), '09', '9 -> 09');
  assertEqual(formatRaffleNumber(10), '10', '10 -> 10');
  assertEqual(formatRaffleNumber(99), '99', '99 -> 99');
  assertEqual(formatRaffleNumber(100), '100', '100 -> 100');
  assertEqual(formatRaffleNumber(1000), '1000', '1000 -> 1000');
  assertEqual(
    formatNumberList([250, 3, 17, 1000]),
    '03, 17, 250, 1000',
    'lista ordenada crescente'
  );
});

test('formatação monetária e telefone', () => {
  assert(formatCurrencyBRL(75).includes('75,00'), 'valor 75 em BRL');
  assertEqual(formatPhoneBR('27997317564'), '(27) 99731-7564', 'celular 11 dígitos');
  assertEqual(formatPhoneBR('2732221234'), '(27) 3222-1234', 'fixo 10 dígitos');
});

test('validação de nome completo, telefone e números', () => {
  const emptyRes = validateReservationInput(
    { nome: '', contato: '', numeros: [] },
    RIFA_CONFIG
  );
  assert(!emptyRes.valid, 'vazio inválido');
  assert(Boolean(emptyRes.errors.nome), 'erro de nome presente');
  assert(Boolean(emptyRes.errors.contato), 'erro de contato presente');
  assert(Boolean(emptyRes.errors.numeros), 'erro de números presente');

  const singleWordName = validateReservationInput(
    { nome: 'Maria', contato: '27997317564', numeros: [3] },
    RIFA_CONFIG
  );
  assert(!singleWordName.valid, 'nome com uma palavra deve falhar');
  assert(
    singleWordName.errors.nome.includes('nome e sobrenome'),
    'mensagem clara para nome incompleto'
  );

  const lettersPhone = validateReservationInput(
    { nome: 'Maria Silva', contato: '2799abc7564', numeros: [3] },
    RIFA_CONFIG
  );
  assert(!lettersPhone.valid, 'telefone com letras deve falhar');

  const shortPhone = validateReservationInput(
    { nome: 'Maria Silva', contato: '279973175', numeros: [3] },
    RIFA_CONFIG
  );
  assert(!shortPhone.valid, 'telefone com 9 dígitos deve falhar');

  const validRes = validateReservationInput(
    { nome: '  João   da Silva ', contato: '27997317564', numeros: [17, 3, 17, 250] },
    RIFA_CONFIG
  );
  assert(validRes.valid, 'entrada válida deve passar');
  assertEqual(validRes.sanitized.nome, 'João da Silva', 'nome normalizado');
  assertEqual(validRes.sanitized.contato, '27997317564', 'telefone normalizado');
  assertEqual(validRes.sanitized.numeros, [3, 17, 250], 'números ordenados e únicos');
});

test('derivação de status e expiração de 2 horas', () => {
  const nowMs = Date.parse('2026-12-04T15:00:00-03:00');
  const rows = [
    // Reservado há 1h59m -> ainda reservado
    {
      id_reserva: 'BR-1',
      data_hora: '2026-12-04T13:01:00-03:00',
      numeros: '03, 17',
      status: 'reservado'
    },
    // Reservado há exatamente 2h -> expirado (disponível)
    {
      id_reserva: 'BR-2',
      data_hora: '2026-12-04T13:00:00-03:00',
      numeros: '05, 06',
      status: 'reservado'
    },
    // Pago há 10h -> continua vendido
    {
      id_reserva: 'BR-3',
      data_hora: '04/12/2026 05:00:00',
      numeros: '250, 1000',
      status: 'pago'
    },
    // Cancelado e expirado -> disponíveis
    {
      id_reserva: 'BR-4',
      data_hora: '2026-12-04T14:30:00-03:00',
      numeros: '08',
      status: 'cancelado'
    },
    {
      id_reserva: 'BR-5',
      data_hora: '2026-12-04T14:30:00-03:00',
      numeros: '09',
      status: 'expirado'
    }
  ];

  const derived = deriveNumberStatuses(rows, RIFA_CONFIG, nowMs);
  assertEqual(derived.reserved, [3, 17], 'somente reservas dentro de 2h');
  assertEqual(derived.paid, [250, 1000], 'somente pagos');
  assertEqual(derived.counts.total, 1000, 'total 1000');
  assertEqual(derived.counts.disponiveis, 996, '996 disponíveis');
  assert(!Number.isNaN(parseDateTimeMs('04/12/2026 05:00:00')), 'data BR parseável');
});

test('seleção aleatória respeita disponibilidade e limite máximo', () => {
  const pool = [10, 20, 30, 40];
  const exact = pickRandomAvailableNumbers(pool, 2);
  assertEqual(exact.actualCount, 2, '2 números escolhidos');
  assert(!exact.capped, 'não limitado');
  assertEqual(new Set(exact.selected).size, 2, 'números únicos');

  const capped = pickRandomAvailableNumbers(pool, 10);
  assertEqual(capped.actualCount, 4, 'máximo possível = 4');
  assert(capped.capped, 'marcado como capped');
  assertEqual(capped.selected, [10, 20, 30, 40], 'todos disponíveis escolhidos');
});

test('mensagem e link do WhatsApp com URL encoding', () => {
  const reservation = {
    idReserva: 'BR-20261204-AB12',
    nome: 'Maria Silva',
    contato: '27999998888',
    numeros: [250, 3, 17],
    quantidade: 3,
    valorTotal: 75,
    dataHoraTexto: '04/12/2026 00:15'
  };

  const msg = buildWhatsAppMessage(reservation, RIFA_CONFIG);
  assert(msg.includes('Maria Silva'), 'contém nome');
  assert(msg.includes('(27) 99999-8888'), 'contém contato');
  assert(msg.includes('03, 17, 250'), 'contém números em ordem crescente');
  assert(msg.includes('75,00'), 'contém valor total');
  assert(msg.includes('04/12/2026 00:15'), 'contém data e hora');
  assert(msg.includes('BR-20261204-AB12'), 'contém id_reserva');
  assert(msg.includes('Já fiz o Pix. Podem confirmar?'), 'contém pergunta');

  const url = buildWhatsAppUrl(reservation, RIFA_CONFIG);
  assert(
    url.startsWith('https://wa.me/5527997317564?text='),
    'URL aponta para WhatsApp do administrador'
  );
  const decoded = decodeURIComponent(url.split('?text=')[1]);
  assertEqual(decoded, msg, 'payload decodificado bate com a mensagem');
});

test('contagem regressiva de 2 horas', () => {
  assertEqual(
    formatRemainingTime(2 * 60 * 60 * 1000),
    { expired: false, formatted: '02h 00m 00s' },
    '2 horas exatas'
  );
  assertEqual(
    formatRemainingTime(-1000),
    { expired: true, formatted: '00h 00m 00s' },
    'expirado'
  );
});

print(`\nTodos os ${passed} testes passaram com sucesso!`);
