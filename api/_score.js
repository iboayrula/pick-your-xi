// The Red Prophet scoring rules, in one place.
// A rating of 8.0+ (AZMM rating = 6 + bonus points / 10) means 20+ bonus points.

const STAR_BPS = 20;

// From Arsenal v Man Utd (20 Dec 2026) the game uses FPL-style points and the new picks
// (a scorer for each Arsenal goal + Player of the Match, no bench). Earlier matches keep the old rules,
// so their points on the leaderboard never change.
export const NEW_RULES_FROM = '2026-12-19T00:00:00Z';
export const newRules = kickoff => String(kickoff || '') >= NEW_RULES_FROM;

// pick:   one fan's picks (xi, bench, home_goals, away_goals, first_scorer, scorers, motm)
// result: what happened (homeGoals, awayGoals, arsenalHome, kickoff, firstScorer, motm, players[])
export function scorePick(pick, result) {
  const played = new Map(result.players.filter(p => p.minutes > 0).map(p => [p.name, p]));
  const starters = new Set(result.players.filter(p => p.starts > 0).map(p => p.name));
  const subsOn = new Set(result.players.filter(p => p.minutes > 0 && !p.starts).map(p => p.name));
  const conceded = result.arsenalHome ? result.awayGoals : result.homeGoals;
  const sign = n => Math.sign(n);
  const v2 = newRules(result.kickoff);

  const b = {
    starters: pick.xi.filter(n => starters.has(n)).length,                       // 1 point each
    exact: pick.home_goals === result.homeGoals && pick.away_goals === result.awayGoals ? 3 : 0,
    result: 0,
    firstScorer: pick.first_scorer && pick.first_scorer === result.firstScorer ? (v2 ? 1 : 2) : 0,
    bench: v2 ? 0 : (pick.bench || []).filter(n => subsOn.has(n)).length,      // old rules only: 1 point each
    scorers: 0,                                                                 // new rules: 1 per Arsenal goal called right
    motm: 0,                                                                    // new rules: 2 for Player of the Match
    goals: 0, assists: 0, cleanSheets: 0, stars: 0,
  };
  if (!b.exact && sign(pick.home_goals - pick.away_goals) === sign(result.homeGoals - result.awayGoals)) b.result = 1;

  if (v2) {
    // Each Arsenal goal the fan gave a scorer to: 1 point for every goal that player really scored, up to the number called.
    const called = new Map();
    for (const n of Array.isArray(pick.scorers) ? pick.scorers : []) if (n) called.set(n, (called.get(n) || 0) + 1);
    for (const [n, c] of called) { const p = played.get(n); if (p) b.scorers += Math.min(c, p.goals || 0); }
    if (pick.motm && result.motm && pick.motm === result.motm) b.motm = 2;
  }

  // Performance points: only players in the fan's starting XI who actually played.
  for (const name of pick.xi) {
    const p = played.get(name);
    if (!p) continue;
    b.goals += p.goals * (v2 ? 1 : 3);
    b.assists += p.assists * (v2 ? 1 : 2);
    if ((p.pos === 'GK' || p.pos === 'DEF') && conceded === 0 && p.starts > 0 && p.minutes >= 90) b.cleanSheets += 1;
    if (p.bps >= STAR_BPS) b.stars += 1;
  }

  const points = b.starters + b.exact + b.result + b.firstScorer + b.bench + b.scorers + b.motm + b.goals + b.assists + b.cleanSheets + b.stars;
  return { points, breakdown: b };
}
