// /api/admin: for the account owner only (needs the ADMIN_PASSWORD set in Vercel).
// GET  -> the last finished match, its scorers, and how many fans picked it
// POST -> {firstScorer, motm} : calculates every fan's points for that match (motm only from Man Utd on)
import crypto from 'node:crypto';
import { db, currentRound } from './_db.js';
import { scorePick, newRules } from './_score.js';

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
    let picks;
    try { picks = await db(`picks?match_id=eq.${m.id}&select=fan_id,xi,bench,home_goals,away_goals,first_scorer,scorers,motm`); }
    catch (e) { picks = await db(`picks?match_id=eq.${m.id}&select=fan_id,xi,bench,home_goals,away_goals,first_scorer`); }   // before supabase-step5.sql
    const v2 = newRules(m.kickoff);
    const scorers = m.players.filter(p => p.goals > 0).map(p => ({ name: p.name, goals: p.goals }));
    const arsenalGoals = m.arsenalHome ? m.homeGoals : m.awayGoals;

    if (req.method === 'GET') {
      let done;
      try { done = await db(`results?match_id=eq.${m.id}&select=first_scorer,motm,scored_at`); }
      catch (e) { done = await db(`results?match_id=eq.${m.id}&select=first_scorer,scored_at`); }
      // Drop-off funnel for the match fans are picking now (null until supabase-step3.sql has been run)
      let funnel = null;
      try {
        const ev = await db(`events?match_id=eq.${round.match.id}&select=step&limit=100000`);
        const counts = {}; ev.forEach(e => { counts[e.step] = (counts[e.step] || 0) + 1; });
        funnel = { match: `${round.match.home} v ${round.match.away}`, counts };
      } catch (e) { funnel = null; }
      return res.status(200).json({
        match: { id: m.id, home: m.home, away: m.away, homeGoals: m.homeGoals, awayGoals: m.awayGoals, finished: m.finished, kickoff: m.kickoff },
        arsenalGoals, scorers, picks: picks.length, needsMotm: v2,
        played: m.players.filter(p => p.minutes > 0).sort((a, b) => b.bps - a.bps).map(p => p.name),
        starters: m.players.filter(p => p.starts > 0).map(p => p.name),
        subsOn: m.players.filter(p => p.minutes > 0 && !p.starts).map(p => p.name),
        scored: done[0] || null, funnel,
      });
    }

    if (req.method !== 'POST') return res.status(405).json({ error: 'Use GET or POST' });
    const firstScorer = String((req.body || {}).firstScorer || '');
    if (arsenalGoals === 0 && firstScorer !== 'none') return res.status(400).json({ error: 'Arsenal did not score, so the first scorer is "none".' });
    if (arsenalGoals > 0 && !scorers.some(s => s.name === firstScorer)) return res.status(400).json({ error: 'Choose one of the Arsenal goalscorers.' });

    const motm = String((req.body || {}).motm || '');
    if (v2 && !motm) return res.status(400).json({ error: 'Choose the Player of the Match (or "Not an Arsenal player").' });
    if (v2 && motm !== 'other' && !m.players.some(p => p.name === motm)) return res.status(400).json({ error: 'Choose an Arsenal player who played, or "Not an Arsenal player".' });

    const result = { ...m, firstScorer, motm };
    const rows = picks.map(p => ({ fan_id: p.fan_id, match_id: m.id, ...scorePick(p, result) }));
    const resRow = { match_id: m.id, home: m.home, away: m.away, home_goals: m.homeGoals, away_goals: m.awayGoals, kickoff: m.kickoff, first_scorer: firstScorer,
              starters: m.players.filter(p => p.starts > 0).map(p => p.name),
              subs_on: m.players.filter(p => p.minutes > 0 && !p.starts).map(p => p.name), scored_at: new Date().toISOString() };
    const saveResult = body => db('results?on_conflict=match_id', { method: 'POST', prefer: 'resolution=merge-duplicates,return=minimal', body });
    if (v2) {
      try { await saveResult({ ...resRow, motm }); }
      catch (e) { if (e.code !== 'PGRST204' && !/motm/.test(e.message || '')) throw e; await saveResult(resRow); }
    } else await saveResult(resRow);
    if (rows.length) await db('scores?on_conflict=fan_id,match_id', { method: 'POST', prefer: 'resolution=merge-duplicates,return=minimal', body: rows });
    return res.status(200).json({ ok: true, scored: rows.length, top: rows.map(r => r.points).sort((a, b) => b - a).slice(0, 5) });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: 'Something went wrong: ' + e.message });
  }
}
