// A deliberately simple conditional model, not odds uniquely implied by totals.
const PROJECTION_SIGMA_FRACTION = 0.25;
const PROJECTION_SIGMA_FLOOR = 15;

function validProjectedBaseline(team, week) {
  const frozen = league.teams.find(item => item.id === team.id);
  if (!frozen || !team.projected || team.projected.unfilled !== 0
      || !Number.isFinite(team.projected.total) || !Array.isArray(team.projected.lineup)) return null;
  const frozenIds = new Set(frozen.players.map(player => player.id));
  if (team.players.length !== frozenIds.size || new Set(team.players.map(p => p.id)).size !== frozenIds.size
      || team.players.some(player => !frozenIds.has(player.id))) return null;
  const known = [], excluded = [];
  for (const player of team.players) {
    const original = frozen.players.find(item => item.id === player.id);
    if (!Array.isArray(player.eligibleSlots)) return null;
    if (JSON.stringify([...player.eligibleSlots].sort()) !== JSON.stringify([...original.eligibleSlots].sort())) return null;
    if (!player.eligibleSlots.some(slot => league.slots.includes(slot))) continue;
    if (player.projectedPoints != null && (!Number.isFinite(player.projectedPoints)
        || player.projectionInfo?.season !== 2026 || player.projectionInfo.week !== Number(week))) return null;
    if (!knownProjectionForWeek(player, Number(week))) excluded.push(player.fullName);
    else known.push(player);
  }
  // Re-optimize all known rostered players, including bench and FLEX. Actuals
  // and medical guesses are deliberately not inputs to this calculation.
  let states = new Map([[0, 0]]);
  for (const player of known) {
    const updated = new Map(states);
    for (const [mask, total] of states) {
      league.slots.forEach((slot, index) => {
        if ((mask & (1 << index)) || !player.eligibleSlots.includes(slot)) return;
        const next = mask | (1 << index);
        const value = total + player.projectedPoints;
        if (!updated.has(next) || value > updated.get(next)) updated.set(next, value);
      });
    }
    states = updated;
  }
  const best = states.get((1 << league.slots.length) - 1);
  if (!Number.isFinite(best)) return null;
  const lineup = team.projected.lineup;
  if (lineup.length !== league.slots.length || !lineup.every(entry => Array.isArray(entry) && entry.length === 2)
      || new Set(lineup.map(([slot]) => slot)).size !== lineup.length
      || new Set(lineup.map(([, id]) => id)).size !== lineup.length) return null;
  let sum = 0;
  for (const [index, id] of lineup) {
    const player = known.find(item => item.id === id);
    if (!player || !Number.isInteger(index) || index < 0 || index >= league.slots.length
        || !player.eligibleSlots.includes(league.slots[index])) return null;
    sum += player.projectedPoints;
  }
  if (!Number.isFinite(sum) || Math.abs(sum - best) > 0.011
      || Math.abs(sum - team.projected.total) > 0.011) return null;
  return {total: team.projected.total, excluded};
}

function normalCDF(z) {
  // Standard erf approximation; numerical error is negligible at displayed precision.
  const x = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * x);
  const erf = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t
    - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
  return 0.5 * (1 + Math.sign(z) * erf);
}

function projectionOnlyEstimate(week, ids, blockedReason) {
  if (!isScheduledMatchup(week, ids) || weekFreshness(week).state === 'unknown') return null;
  ids = [...ids].sort((a, b) => a - b); // Stable rounding in either viewing orientation.
  const teams = ids.map(id => scores.weeks[week].teams.find(team => team.id === id));
  if (teams.some(team => !team)) return null;
  const inputs = teams.map(team => validProjectedBaseline(team, week));
  if (inputs.some(input => !input)) return null;
  const sigma = inputs.map(input => Math.max(PROJECTION_SIGMA_FLOOR, PROJECTION_SIGMA_FRACTION * Math.abs(input.total)));
  const z = (inputs[0].total - inputs[1].total) / Math.hypot(...sigma);
  if (!Number.isFinite(z)) return null;
  const left = Math.round(normalCDF(z) * 1000) / 10;
  const right = Math.round((100 - left) * 10) / 10;
  const excluded = [...new Set(inputs.flatMap(input => input.excluded))];
  return {
    available: true, decided: false, conditional: true, method: 'projection-only',
    modelVersion: 3, scenario: 'projection-only-normal',
    winPercent: {[ids[0]]: left, [ids[1]]: right}, tiePercent: 0,
    excludedPlayers: excluded, actualBasedBlocker: blockedReason || 'Actual-based estimate unavailable',
    projectedTotals: Object.fromEntries(ids.map((id, index) => [id, inputs[index].total])),
    assumedSigma: Object.fromEntries(ids.map((id, index) => [id, sigma[index]])),
    assumption: 'Projection-only conditional model: independent normal team totals centered on the saved best known legal projected lineups. '
      + 'Assumed standard deviation per team = max(15 points, 25% of its absolute projected total). '
      + 'This uncalibrated uncertainty scale is a modeling choice, not a fact determined by projected totals. '
      + 'Player correlations and stochastic bench upside are not explicitly modeled. '
      + 'All actual/live scores are ignored, not replaced with zero. Missing projections are excluded, not zero or confirmed out. '
      + 'Continuous-score approximation: exact ties are not modeled; actual tie and advancement rules are unchanged.'
  };
}
