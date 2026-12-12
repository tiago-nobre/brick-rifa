// Polyfill mínimo de process.env para execução direta em JavaScriptCore (jsc)
if (typeof globalThis.process === 'undefined') {
  globalThis.process = { env: {} };
}
globalThis.process.env.USE_LOCAL_MOCK = 'true';

if (typeof print !== 'function') {
  globalThis.print = (...args) => console.log(...args);
}

const { default: numerosHandler } = await import('../api/numeros.js');
const { default: reservasHandler } = await import('../api/reservas.js');
const { default: healthHandler } = await import('../api/health.js');
const {
  listPendingReservations,
  updateReservationStatus
} = await import('../api/_lib/sheets.js');

function createMockRes() {
  const res = {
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
  return res;
}

function assert(cond, msg) {
  if (!cond) throw new Error(`FALHA API TEST: ${msg}`);
}

// 1. GET /api/numeros inicial
{
  const res = createMockRes();
  await numerosHandler({ method: 'GET' }, res);
  assert(res.statusCode === 200, 'GET /api/numeros retorna 200');
  assert(res.body.ok === true, 'GET ok=true');
  assert(res.body.counts.total === 1000, 'total = 1000');
  assert(res.body.counts.disponiveis === 1000, '1000 disponíveis inicialmente');
  assert(!('rows' in res.body), 'não expõe linhas/dados pessoais');
  print('✓ GET /api/numeros inicial sem vazar dados pessoais');
}

// 2. POST /api/reservas inválido retorna 400 com mensagem específica
{
  const res = createMockRes();
  await reservasHandler(
    {
      method: 'POST',
      body: { nome: 'Maria', contato: '', numeros: [3] }
    },
    res
  );
  assert(res.statusCode === 400, 'validação retorna 400');
  assert(res.body.code === 'VALIDATION_ERROR', 'code VALIDATION_ERROR');
  assert(Boolean(res.body.errors.nome), 'erro de nome específico');
  assert(Boolean(res.body.errors.contato), 'erro de contato específico');
  print('✓ POST /api/reservas rejeita dados incompletos com 400');
}

// 3. POST /api/reservas válido cria reserva (201)
let createdId = '';
{
  const res = createMockRes();
  await reservasHandler(
    {
      method: 'POST',
      body: { nome: 'Maria Silva', contato: '27997317564', numeros: [250, 3, 17] }
    },
    res
  );
  assert(res.statusCode === 201, 'criação retorna 201');
  assert(res.body.ok === true, 'criação ok=true');
  assert(res.body.reservation.valorTotal === 75, '3 x 25 = 75');
  assert(res.body.reservation.status === 'reservado', 'status reservado');
  assert(!('notifications' in res.body), 'não expõe notificações internas ao comprador');
  assert(
    JSON.stringify(res.body.reserved) === JSON.stringify([3, 17, 250]),
    'números reservados atualizados'
  );
  createdId = res.body.reservation.idReserva;
  print('✓ POST /api/reservas cria reserva e calcula valor total');
}

// 4. Concorrência: tentar reservar número já reservado retorna 409
{
  const res = createMockRes();
  await reservasHandler(
    {
      method: 'POST',
      body: { nome: 'João Carlos', contato: '27999990000', numeros: [17, 99] }
    },
    res
  );
  assert(res.statusCode === 409, 'conflito retorna 409');
  assert(res.body.code === 'NUMBERS_UNAVAILABLE', 'code NUMBERS_UNAVAILABLE');
  assert(
    JSON.stringify(res.body.conflicts) === JSON.stringify([17]),
    'conflito aponta exatamente o número 17'
  );
  print('✓ POST /api/reservas bloqueia reserva concorrente com 409');
}

// 5. GET /api/numeros após reserva reflete 3 reservados e zero dados pessoais
{
  const res = createMockRes();
  await numerosHandler({ method: 'GET' }, res);
  assert(res.statusCode === 200, 'GET após reserva retorna 200');
  assert(res.body.counts.reservados === 3, '3 reservados');
  assert(res.body.counts.disponiveis === 997, '997 disponíveis');
  const serialized = JSON.stringify(res.body);
  assert(!serialized.includes('Maria Silva'), 'não vaza nome do comprador');
  assert(!serialized.includes('27997317564'), 'não vaza telefone do comprador');
  print('✓ GET /api/numeros mantém privacidade após gravação');
}

// 6. GET /api/health funciona sem vazar segredos
{
  const res = createMockRes();
  await healthHandler({ method: 'GET' }, res);
  assert(res.statusCode === 200, 'GET /api/health retorna 200 em modo mock');
  assert(res.body.ok === true, 'health ok=true');
  assert(res.body.checks.modoMock === true, 'reporta checks');
  assert(Boolean(res.body.notifications), 'reporta diagnóstico de notificações');
  print('✓ GET /api/health retorna diagnóstico seguro');
}

// 7. Consulta de status por ID, listagem de pendentes e confirmação como PAGO
{
  const statusBefore = createMockRes();
  await reservasHandler({ method: 'GET', query: { id: createdId } }, statusBefore);
  assert(statusBefore.statusCode === 200, 'GET /api/reservas?id retorna 200');
  assert(statusBefore.body.status === 'reservado', 'status inicial reservado');
  assert(!('nome' in statusBefore.body), 'consulta por id não vaza dados pessoais');

  const pending = await listPendingReservations();
  assert(pending.reservations.length === 1, '1 reserva pendente listada');
  assert(pending.reservations[0].idReserva === createdId, 'reserva correta na lista');

  const paidResult = await updateReservationStatus(createdId, 'pago');
  assert(paidResult.reservation.status === 'pago', 'status atualizado para pago');
  assert(
    JSON.stringify(paidResult.paid) === JSON.stringify([3, 17, 250]),
    'números migrados para paid'
  );
  assert(paidResult.reserved.length === 0, 'nenhum número restante em reserved');

  const statusAfter = createMockRes();
  await reservasHandler({ method: 'GET', query: { id: createdId } }, statusAfter);
  assert(statusAfter.body.status === 'pago', 'GET /api/reservas?id reflete pago');

  const numsRes = createMockRes();
  await numerosHandler({ method: 'GET' }, numsRes);
  assert(numsRes.body.counts.vendidos === 3, '3 vendidos na grade');
  assert(numsRes.body.counts.reservados === 0, '0 reservados na grade');
  print('✓ Fluxo de listagem e confirmação PAGO atualiza a grade corretamente');
}

print('\nTodos os 7 testes de integração da API passaram com sucesso!');
