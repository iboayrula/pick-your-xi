// GET /api/me?username=ibo_89: one fan's latest points (with breakdown), season total and rank.
// Points are public on the leaderboard anyway, so no secret code is needed to read them.
import { db } from './_db.js';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const username = String(req.query.username || '');
  if (!/^[A-Za-z0-9_.]{3,20}$/.test(username)) return res.status(400).json({ error: 'Unknown username' });
  try {
    const [f] = await db(`fans?username=eq.${encodeURIComponent(username)}&select=id,username`);
    if (!f) return res.status(404).json({ error: 'Unknown username' });
    const [mine, results, all] = await Promise.all([
      db(`scores?fan_id=eq.${f.id}&select=match_id,points,breakdown`),
      db('results?select=match_id,home,away,home_goals,away_goals,kickoff&order=kickoff.desc'),
      db('scores?select=fan_id,points'),
    ]);
    const byMatch = new Map(mine.map(s => [s.match_id, s]));
    const lastResult = results.find(r => byMatch.has(r.match_id));
    const totals = new Map();
    for (const s of all) totals.set(s.fan_id, (totals.get(s.fan_id) || 0) + s.points);
    const myTotal = totals.get(f.id) || 0;
    const rank = mine.length ? 1 + [...totals.values()].filter(t => t > myTotal).length : null;
    return res.status(200).json({
      username: f.username,
      last: lastResult ? {
        match: { home: lastResult.home, away: lastResult.away, homeGoals: lastResult.home_goals, awayGoals: lastResult.away_goals },
        points: byMatch.get(lastResult.match_id).points,
        breakdown: byMatch.get(lastResult.match_id).breakdown,
      } : null,
      season: { points: myTotal, played: mine.length, rank, of: totals.size },
    });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: 'Could not load your points' });
  }
}
