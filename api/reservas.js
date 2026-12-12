import { RIFA_CONFIG } from './_lib/config.js';
import { notifyAdminOnNewReservation } from './_lib/notifications.js';
import {
  createSheetReservation,
  getReservationStatusById
} from './_lib/sheets.js';
import { validateReservationInput } from '../public/js/domain.js';

function parseRequestBody(req) {
  if (!req.body) return {};
  if (typeof req.body === 'string') {
    try {
      return JSON.parse(req.body);
    } catch {
      return null;
    }
  }
  return req.body;
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');

  if (req.method === 'GET') {
    const id = req.query?.id || '';
    if (!String(id).trim()) {
      return res.status(400).json({
        ok: false,
        error: 'Informe o parâmetro id da reserva.'
      });
    }
    try {
      const status = await getReservationStatusById(id);
      return res.status(200).json({
        ok: true,
        ...status
      });
    } catch (err) {
      return res.status(err.statusCode || 500).json({
        ok: false,
        code: err.code || 'SERVER_ERROR',
        error: err.message || 'Não foi possível consultar o status da reserva.'
      });
    }
  }

  if (req.method !== 'POST') {
    return res.status(405).json({
      ok: false,
      error: 'Método não permitido. Use POST.'
    });
  }

  const body = parseRequestBody(req);
  if (body === null) {
    return res.status(400).json({
      ok: false,
      error: 'Corpo da requisição inválido.'
    });
  }

  const validation = validateReservationInput(body, RIFA_CONFIG);
  if (!validation.valid) {
    const firstMessage =
      validation.errors.numeros ||
      validation.errors.nome ||
      validation.errors.contato ||
      'Verifique os dados informados para continuar.';

    return res.status(400).json({
      ok: false,
      code: 'VALIDATION_ERROR',
      errors: validation.errors,
      error: firstMessage
    });
  }

  try {
    const created = await createSheetReservation(validation.sanitized);
    // Notifica administradores silenciosamente em servidor no momento da confirmação
    try {
      await notifyAdminOnNewReservation(created.reservation);
    } catch (notifyErr) {
      if (typeof console !== 'undefined' && typeof console.warn === 'function') {
        console.warn('[reservas] Falha ao notificar administradores:', notifyErr);
      }
    }

    return res.status(201).json({
      ok: true,
      ...created
    });
  } catch (err) {
    const statusCode = err.statusCode || 500;
    return res.status(statusCode).json({
      ok: false,
      code: err.code || 'SERVER_ERROR',
      conflicts: err.conflicts,
      reserved: err.reserved,
      paid: err.paid,
      error: err.message || 'Não foi possível concluir a reserva.'
    });
  }
}
