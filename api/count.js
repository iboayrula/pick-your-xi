// GET /api/count?match=141: how many fans have locked in picks for a match.
import { db } from './_db.js';

export default async function handler(req, res) {
  const match = Number(req.query.match);
  if (!Number.isInteger(match)) return res.status(400).json({ error: 'Missing match' });
  try {
    const rows = await db(`picks?match_id=eq.${match}&select=id`);
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json({ count: rows.length });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: 'Could not load the count' });
  }
}
