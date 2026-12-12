/**
 * Cliente HTTP para as rotas serverless do Brick Rifa.
 */

export async function fetchNumbersStatus() {
  let response;
  try {
    response = await fetch('/api/numeros', {
      method: 'GET',
      cache: 'no-store',
      headers: {
        Accept: 'application/json'
      }
    });
  } catch {
    throw new Error(
      'Sem conexão com o servidor. Verifique sua internet e tente atualizar.'
    );
  }

  let data;
  try {
    data = await response.json();
  } catch {
    throw new Error(
      'Não foi possível interpretar a resposta da planilha. Tente novamente.'
    );
  }

  if (!response.ok || !data?.ok) {
    throw new Error(
      data?.error || 'Não foi possível carregar os números da planilha.'
    );
  }

  return data;
}

export async function submitReservation({ nome, contato, numeros }) {
  let response;
  try {
    response = await fetch('/api/reservas', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json'
      },
      body: JSON.stringify({ nome, contato, numeros })
    });
  } catch {
    throw new Error(
      'Falha de conexão ao tentar gravar sua reserva. Verifique sua internet e tente novamente.'
    );
  }

  let data;
  try {
    data = await response.json();
  } catch {
    throw new Error(
      'O servidor retornou uma resposta inesperada ao gravar na planilha. Tente novamente.'
    );
  }

  if (!response.ok || !data?.ok) {
    const err = new Error(
      data?.error || 'Não foi possível gravar sua reserva na planilha.'
    );
    err.status = response.status;
    err.code = data?.code;
    err.conflicts = data?.conflicts;
    err.reserved = data?.reserved;
    err.paid = data?.paid;
    err.errors = data?.errors;
    throw err;
  }

  return data;
}

export async function fetchReservationStatus(idReserva) {
  const response = await fetch(
    `/api/reservas?id=${encodeURIComponent(idReserva)}`,
    {
      method: 'GET',
      cache: 'no-store',
      headers: {
        Accept: 'application/json'
      }
    }
  );
  const data = await response.json();
  if (!response.ok || !data?.ok) {
    throw new Error(data?.error || 'Não foi possível consultar a reserva.');
  }
  return data;
}
