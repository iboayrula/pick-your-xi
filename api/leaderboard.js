// GET /api/leaderboard: Prophet of the week (last match), the month, and the season.
import { db } from './_db.js';

const monthKey = iso => iso.slice(0, 7);                         // "2026-12"
const monthName = iso => new Date(iso).toLocaleString('en-GB', { month: 'long', year: 'numeric', timeZone: 'Europe/London' });

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  try {
    const results = await db('results?select=match_id,home,away,home_goals,away_goals,first_scorer,kickoff&order=kickoff.desc');
    if (!results.length) return res.status(200).json({ last: null, month: null, season: [] });
    const [fans, scores] = await Promise.all([
      db('fans?select=id,username,created_at'),
      db('scores?select=fan_id,match_id,points,breakdown'),
    ]);
    const fan = new Map(fans.map(f => [f.id, f]));
    const last = results[0];
    const month = monthKey(last.kickoff);
    const monthMatches = new Set(results.filter(r => monthKey(r.kickoff) === month).map(r => r.match_id));

    // Add up points for the matches we want. Ties: most correct starters, then most exact scores, then who joined first.
    const table = keep => {
      const totals = new Map();
      for (const s of scores) {
        if (!keep(s.match_id) || !fan.has(s.fan_id)) continue;
        const f = fan.get(s.fan_id);
        const t = totals.get(s.fan_id) || { username: f.username, points: 0, played: 0, starters: 0, exact: 0, joined: f.created_at };
        t.points += s.points; t.played += 1; t.starters += s.breakdown.starters || 0; t.exact += s.breakdown.exact ? 1 : 0;
        totals.set(s.fan_id, t);
      }
      return [...totals.values()]
        .sort((a, b) => b.points - a.points || b.starters - a.starters || b.exact - a.exact || a.joined.localeCompare(b.joined))
        .slice(0, 50).map(t => ({ username: t.username, points: t.points, played: t.played }));
    };

    return res.status(200).json({
      last: { match: { home: last.home, away: last.away, homeGoals: last.home_goals, awayGoals: last.away_goals, firstScorer: last.first_scorer },
              rows: table(id => id === last.match_id) },
      month: { name: monthName(last.kickoff), matches: monthMatches.size, rows: table(id => monthMatches.has(id)) },
      season: table(() => true),
    });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: 'Could not load the leaderboard' });
  }
}
