import { fetchNumberStatuses } from './_lib/sheets.js';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');

  if (req.method !== 'GET') {
    return res.status(405).json({
      ok: false,
      error: 'Método não permitido. Use GET.'
    });
  }

  try {
    const status = await fetchNumberStatuses();
    return res.status(200).json({
      ok: true,
      ...status
    });
  } catch (err) {
    const statusCode = err.statusCode || 500;
    return res.status(statusCode).json({
      ok: false,
      error: err.message || 'Erro ao carregar os números da planilha.'
    });
  }
}
