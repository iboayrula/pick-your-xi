// /api/admin: for the account owner only (needs the ADMIN_PASSWORD set in Vercel).
// GET  -> the last finished match, its scorers, and how many fans picked it
// POST -> {firstScorer} : calculates every fan's points for that match
import crypto from 'node:crypto';
import { db, currentRound } from './_db.js';
import { scorePick } from './_score.js';

function allowed(req) {
  const want = process.env.ADMIN_PASSWORD || '';
  const got = String(req.headers['x-admin-password'] || '');
  if (!want || got.length !== want.length) return false;
  return crypto.timingSafeEqual(Buffer.from(got), Buffer.from(want));
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (!allowed(req)) return res.status(401).json({ error: 'Wrong admin password.' });
  try {
    const round = await currentRound(req);
    const m = round.lastMatch;
    if (!m) return res.status(404).json({ error: 'No finished Arsenal match found yet.' });
    const picks = await db(`picks?match_id=eq.${m.id}&select=fan_id,xi,bench,home_goals,away_goals,first_scorer`);
    const scorers = m.players.filter(p => p.goals > 0).map(p => ({ name: p.name, goals: p.goals }));
    const arsenalGoals = m.arsenalHome ? m.homeGoals : m.awayGoals;

    if (req.method === 'GET') {
      const done = await db(`results?match_id=eq.${m.id}&select=first_scorer,scored_at`);
      // Drop-off funnel for the match fans are picking now (null until supabase-step3.sql has been run)
      let funnel = null;
      try {
        const ev = await db(`events?match_id=eq.${round.match.id}&select=step&limit=100000`);
        const counts = {}; ev.forEach(e => { counts[e.step] = (counts[e.step] || 0) + 1; });
        funnel = { match: `${round.match.home} v ${round.match.away}`, counts };
      } catch (e) { funnel = null; }
      return res.status(200).json({
        match: { id: m.id, home: m.home, away: m.away, homeGoals: m.homeGoals, awayGoals: m.awayGoals, finished: m.finished, kickoff: m.kickoff },
        arsenalGoals, scorers, picks: picks.length,
        starters: m.players.filter(p => p.starts > 0).map(p => p.name),
        subsOn: m.players.filter(p => p.minutes > 0 && !p.starts).map(p => p.name),
        scored: done[0] || null, funnel,
      });
    }

    if (req.method !== 'POST') return res.status(405).json({ error: 'Use GET or POST' });
    const firstScorer = String((req.body || {}).firstScorer || '');
    if (arsenalGoals === 0 && firstScorer !== 'none') return res.status(400).json({ error: 'Arsenal did not score, so the first scorer is "none".' });
    if (arsenalGoals > 0 && !scorers.some(s => s.name === firstScorer)) return res.status(400).json({ error: 'Choose one of the Arsenal goalscorers.' });

    const result = { ...m, firstScorer };
    const rows = picks.map(p => ({ fan_id: p.fan_id, match_id: m.id, ...scorePick(p, result) }));
    await db('results?on_conflict=match_id', {
      method: 'POST', prefer: 'resolution=merge-duplicates,return=minimal',
      body: { match_id: m.id, home: m.home, away: m.away, home_goals: m.homeGoals, away_goals: m.awayGoals, kickoff: m.kickoff, first_scorer: firstScorer,
              starters: m.players.filter(p => p.starts > 0).map(p => p.name),
              subs_on: m.players.filter(p => p.minutes > 0 && !p.starts).map(p => p.name), scored_at: new Date().toISOString() },
    });
    if (rows.length) await db('scores?on_conflict=fan_id,match_id', { method: 'POST', prefer: 'resolution=merge-duplicates,return=minimal', body: rows });
    return res.status(200).json({ ok: true, scored: rows.length, top: rows.map(r => r.points).sort((a, b) => b - a).slice(0, 5) });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: 'Something went wrong: ' + e.message });
  }
}
