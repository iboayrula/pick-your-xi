// POST /api/join {username}: claims a Prophet name from the welcome screen.
// Returns a secret token for this phone (same as the first save in /api/pick).
import { db, hash, newToken, cleanName } from './_db.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Use POST' });
  const { name: username, error } = cleanName((req.body || {}).username);
  if (error) return res.status(400).json({ error });
  try {
    const token = newToken();
    await db('fans', { method: 'POST', body: { username, token_hash: hash(token) }, prefer: 'return=minimal' });
    return res.status(200).json({ ok: true, username, token });
  } catch (e) {
    if (e.code === '23505') return res.status(409).json({ error: 'That name is taken. Try another one.' });
    if (e.code === '23514') return res.status(400).json({ error: 'That name isn’t allowed yet. Try one with only letters and numbers.' });
    console.error(e);
    return res.status(500).json({ error: 'Could not save your name. Please try again.' });
  }
}
