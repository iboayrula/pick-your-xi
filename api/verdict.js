// GET /api/verdict: "The Prophets' Verdict" for the current match.
// Fans only ever get the number of Prophets; the full breakdown (most picked XI, scores, scorers)
// is for the admin only (x-admin-password header), to use as Instagram content.
import crypto from 'node:crypto';
import { db, currentRound } from './_db.js';

// FPL lists wingers as midfielders; the app treats these as forwards who can also play midfield.
const POS_FIX = { 'Saka': ['FWD', 'MID'], 'Madueke': ['FWD', 'MID'], 'Eze': ['FWD', 'MID'], 'Tzolis': ['FWD', 'MID'], 'Dowman': ['FWD', 'MID'] };
const LINES = { '433': { GK: 1, DEF: 4, MID: 3, FWD: 3 }, '4231': { GK: 1, DEF: 4, MID: 5, FWD: 1 }, '343': { GK: 1, DEF: 3, MID: 4, FWD: 3 } };

function isAdmin(req) {
  const want = process.env.ADMIN_PASSWORD || '', got = String(req.headers['x-admin-password'] || '');
  return !!want && got.length === want.length && crypto.timingSafeEqual(Buffer.from(got), Buffer.from(want));
}
const pct = (n, total) => Math.round(n / total * 100);
const top = (map, total, k) => [...map].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0]))).slice(0, k).map(([key, n]) => ({ key, n, pct: pct(n, total) }));

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  try {
    const round = await currentRound(req), m = round.match, locked = Date.now() >= round.lock, admin = isAdmin(req);
    let picks;
    try { picks = await db(`picks?match_id=eq.${m.id}&select=formation,xi,home_goals,away_goals,first_scorer,motm&limit=100000`); }
    catch (e) { picks = await db(`picks?match_id=eq.${m.id}&select=formation,xi,home_goals,away_goals,first_scorer&limit=100000`); }
    const total = picks.length;
    const base = { match: { id: m.id, home: m.home, away: m.away, kickoff: m.kickoff, arsenalHome: m.arsenalHome }, locked, total, lock: new Date(round.lock).toISOString() };
    if (!admin) return res.status(200).json(base);                      // fans: the count only, never the picks
    if (!total) return res.status(200).json({ ...base, ready: false });

    // Most picked XI: the most picked formation, filled line by line with the most picked players.
    const forms = new Map(), players = new Map();
    for (const p of picks) {
      forms.set(p.formation, (forms.get(p.formation) || 0) + 1);
      for (const n of p.xi || []) players.set(n, (players.get(n) || 0) + 1);
    }
    const formation = top(forms, total, 1)[0].key, need = LINES[formation] || LINES['433'];
    const pos = new Map(round.players.map(p => [p.name, p.pos]));
    const linesOf = n => POS_FIX[n] || [pos.get(n)];
    const ranked = [...players].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    const xi = { GK: [], DEF: [], MID: [], FWD: [] }, used = new Set();
    for (const pass of [0, 1]) for (const [n, c] of ranked) {          // main position first, then the second one
      const line = linesOf(n)[pass];
      if (used.has(n) || !line || !xi[line] || xi[line].length >= need[line]) continue;
      xi[line].push({ name: n, pct: pct(c, total) }); used.add(n);
    }

    // Scores, result and first scorer
    const scores = new Map(), scorers = new Map(), motms = new Map(); let win = 0, draw = 0, loss = 0;
    for (const p of picks) {
      scores.set(`${p.home_goals}-${p.away_goals}`, (scores.get(`${p.home_goals}-${p.away_goals}`) || 0) + 1);
      const ars = m.arsenalHome ? p.home_goals : p.away_goals, opp = m.arsenalHome ? p.away_goals : p.home_goals;
      if (ars > opp) win++; else if (ars === opp) draw++; else loss++;
      if (p.first_scorer) scorers.set(p.first_scorer, (scorers.get(p.first_scorer) || 0) + 1);
      if (p.motm) motms.set(p.motm, (motms.get(p.motm) || 0) + 1);
    }
    return res.status(200).json({
      ...base, ready: true, preview: true, formation, xi,
      formations: top(forms, total, 3), scores: top(scores, total, 3), scorers: top(scorers, total, 3), motm: top(motms, total, 3),
      result: { win: pct(win, total), draw: pct(draw, total), loss: pct(loss, total) },
    });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: 'Could not load the verdict.' });
  }
}
