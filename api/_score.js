// The Red Prophet scoring rules, in one place.
// A rating of 8.0+ (AZMM rating = 6 + bonus points / 10) means 20+ bonus points.

const STAR_BPS = 20;

// pick:   one fan's picks (xi, bench, home_goals, away_goals, first_scorer)
// result: what happened (homeGoals, awayGoals, arsenalHome, firstScorer, players[])
export function scorePick(pick, result) {
  const played = new Map(result.players.filter(p => p.minutes > 0).map(p => [p.name, p]));
  const starters = new Set(result.players.filter(p => p.starts > 0).map(p => p.name));
  const subsOn = new Set(result.players.filter(p => p.minutes > 0 && !p.starts).map(p => p.name));
  const conceded = result.arsenalHome ? result.awayGoals : result.homeGoals;
  const sign = n => Math.sign(n);

  const b = {
    starters: pick.xi.filter(n => starters.has(n)).length,                       // 1 point each
    exact: pick.home_goals === result.homeGoals && pick.away_goals === result.awayGoals ? 3 : 0,
    result: 0,
    firstScorer: pick.first_scorer === result.firstScorer ? 2 : 0,
    bench: (pick.bench || []).filter(n => subsOn.has(n)).length,                // 1 point each
    goals: 0, assists: 0, cleanSheets: 0, stars: 0,
  };
  if (!b.exact && sign(pick.home_goals - pick.away_goals) === sign(result.homeGoals - result.awayGoals)) b.result = 1;

  // Performance points: only players in the fan's starting XI who actually played.
  for (const name of pick.xi) {
    const p = played.get(name);
    if (!p) continue;
    b.goals += p.goals * 3;
    b.assists += p.assists * 2;
    if ((p.pos === 'GK' || p.pos === 'DEF') && conceded === 0 && p.starts > 0 && p.minutes >= 90) b.cleanSheets += 1;
    if (p.bps >= STAR_BPS) b.stars += 1;
  }

  const points = b.starters + b.exact + b.result + b.firstScorer + b.bench + b.goals + b.assists + b.cleanSheets + b.stars;
  return { points, breakdown: b };
}
