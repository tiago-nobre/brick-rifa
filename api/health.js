import { getNotificationDiagnostics } from './_lib/notifications.js';
import { diagnoseAppsScriptConnection } from './_lib/sheets.js';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');

  if (req.method !== 'GET') {
    return res.status(405).json({ ok: false, error: 'Use GET.' });
  }

  const report = await diagnoseAppsScriptConnection();
  return res.status(report.ok ? 200 : 502).json({
    ...report,
    notifications: getNotificationDiagnostics()
  });
}
