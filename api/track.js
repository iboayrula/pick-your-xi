// POST /api/track {visitor, match, step}: anonymous drop-off counts.
// "visitor" is a random id made on the phone: no name, no IP, nothing personal is stored.
// Each phone counts once per step per match.
import { db } from './_db.js';

export const STEPS = ['open', 'wshown', 'name', 'skip', 'wclose', 'lastxi', 'first', 'xi', 'lock', 'saved', 'share'];

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Use POST' });
  const b = req.body || {};
  const visitor = String(b.visitor || ''), match = Number(b.match), step = String(b.step || '');
  if (!/^[a-f0-9]{16,32}$/.test(visitor) || !Number.isInteger(match) || !STEPS.includes(step)) {
    return res.status(400).json({ error: 'Bad event' });
  }
  try {
    await db('events?on_conflict=visitor,match_id,step', {
      method: 'POST', prefer: 'resolution=ignore-duplicates,return=minimal',
      body: { visitor, match_id: match, step },
    });
  } catch (e) { console.error('track', e.message); }   // never bother the fan if tracking fails
  return res.status(200).json({ ok: true });
}
