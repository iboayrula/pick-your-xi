// POST /api/pick: saves a fan's picks for the current match.
// First time: creates the username and returns a secret token for that phone.
// Later: the same phone sends its token, so only it can change that username's picks.
import { db, currentRound, hash, newToken, cleanName, eqText } from './_db.js';

const FORMATIONS = ['433', '4231', '343'];

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Use POST' });
  try {
    const b = req.body || {};
    const round = await currentRound(req);

    // 1. Is this round still open?
    if (Number(b.matchId) !== round.match.id) return res.status(409).json({ error: 'This round has changed. Please refresh the page.' });
    if (Date.now() >= round.lock) return res.status(403).json({ error: 'Picks are locked for this match.' });

    // 2. Check the picks make sense.
    const names = new Set(round.players.filter(p => p.status === 'a' || p.status === 'd').map(p => p.name));
    const xi = Array.isArray(b.xi) ? b.xi : [], bench = Array.isArray(b.bench) ? b.bench.filter(Boolean) : [];
    const all = [...xi, ...bench];
    if (!FORMATIONS.includes(b.formation)) return res.status(400).json({ error: 'Unknown formation.' });
    if (xi.length !== 11 || xi.some(n => !names.has(n))) return res.status(400).json({ error: 'Your XI needs 11 available players.' });
    if (bench.length > 9 || bench.some(n => !names.has(n))) return res.status(400).json({ error: 'Your bench has an unknown player.' });
    if (new Set(all).size !== all.length) return res.status(400).json({ error: 'A player is picked twice.' });
    const hg = Number(b.homeGoals), ag = Number(b.awayGoals);
    if (![hg, ag].every(g => Number.isInteger(g) && g >= 0 && g <= 15)) return res.status(400).json({ error: 'Check your score prediction.' });
    // New picks (from Man Utd on): a scorer for each Arsenal goal (optional, goal 1 = first scorer) and a Player of the Match.
    const arsGoals = round.match.arsenalHome ? hg : ag;
    const scorers = Array.isArray(b.scorers) ? b.scorers.slice(0, arsGoals).map(n => (n ? String(n) : '')) : [];
    if (scorers.some(n => n && !names.has(n))) return res.status(400).json({ error: 'One of your scorers is not in the squad.' });
    const motm = String(b.motm || '');
    if (Array.isArray(b.scorers) && !names.has(motm)) return res.status(400).json({ error: 'Pick your Player of the Match.' });
    let firstScorer = String(b.firstScorer || '');
    if (Array.isArray(b.scorers)) firstScorer = arsGoals === 0 ? 'none' : (scorers[0] || '');
    if (firstScorer && firstScorer !== 'none' && !names.has(firstScorer)) return res.status(400).json({ error: 'Choose a first goalscorer.' });

    // 3. Who is this fan?
    let username = String(b.username || '').trim();
    let fanId, token = null;
    if (b.token) {
      const found = await db(`fans?username=${eqText(username)}&select=id,token_hash`);
      if (!found.length) return res.status(410).json({ error: 'Your Prophet name was removed. Choose a new one.', reset: true });
      if (found[0].token_hash !== hash(String(b.token))) {
        return res.status(401).json({ error: 'This username belongs to another phone.' });
      }
      fanId = found[0].id;
    } else {
      const c = cleanName(username);
      if (c.error) return res.status(400).json({ error: c.error });
      username = c.name;
      token = newToken();
      try {
        const created = await db('fans?select=id', { method: 'POST', body: { username, token_hash: hash(token) }, prefer: 'return=representation' });
        fanId = created[0].id;
      } catch (e) {
        if (e.code === '23505') return res.status(409).json({ error: 'That name is taken. Try another one.' });
        if (e.code === '23514') return res.status(400).json({ error: 'That name isn’t allowed yet. Try one with only letters and numbers.' });
        throw e;
      }
    }

    // 4. Save (or update) the picks for this match.
    const row = { fan_id: fanId, match_id: round.match.id, formation: b.formation, xi, bench,
                  home_goals: hg, away_goals: ag, first_scorer: firstScorer, scorers, motm, updated_at: new Date().toISOString() };
    const upsert = body => db('picks?on_conflict=fan_id,match_id', { method: 'POST', prefer: 'resolution=merge-duplicates,return=minimal', body });
    try { await upsert(row); }
    catch (e) {
      // supabase-step5.sql not run yet: the scorers/motm columns don't exist. Save the rest so fans are never blocked.
      if (e.code !== 'PGRST204' && !/scorers|motm/.test(e.message || '')) throw e;
      console.error('Run supabase-step5.sql: saving picks without scorers/motm', e.message);
      const { scorers: _s, motm: _m, ...old } = row; await upsert(old);
    }

    return res.status(200).json({ ok: true, username, token });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: 'Could not save your picks. Please try again.' });
  }
}
