// GET /api/health: checks each part of the backend and reports what works.
// It never shows the keys themselves, only whether they are set and what kind they are.
import { db } from './_db.js';

export default async function handler(req, res) {
  const url = process.env.SUPABASE_URL || '';
  const key = process.env.SUPABASE_SECRET_KEY || '';
  const report = {
    supabaseUrlSet: Boolean(url),
    supabaseUrlLooksRight: /^https:\/\/[a-z0-9]+\.supabase\.co\/?$/.test(url),
    secretKeySet: Boolean(key),
    secretKeyType: key.startsWith('sb_secret_') ? 'new secret key' : key.startsWith('sb_publishable_') ? 'WRONG: publishable key' : key.startsWith('ey') ? 'legacy key' : key ? 'unknown' : 'missing',
  };
  for (const table of ['fans', 'picks']) {
    try {
      await db(`${table}?select=id&limit=1`);
      report[table] = 'ok';
    } catch (e) {
      report[table] = `error ${e.status || ''} ${e.code || ''}: ${e.message}`.trim();
    }
  }
  res.setHeader('Cache-Control', 'no-store');
  return res.status(200).json(report);
}
