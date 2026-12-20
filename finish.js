// Validate saved score-aware inputs; never reinterpret unknown actuals as zero.
function validatedFinish(team, week) {
  const finish = team?.finish;
  if (!finish?.available || finish.version !== 1 || finish.method !== 'score-aware-mean'
      || finish.season !== 2026 || finish.week !== Number(week) || finish.unfilled !== 0
      || !Number.isFinite(finish.total) || !Array.isArray(finish.inputs)
      || !Array.isArray(finish.excluded) || !Array.isArray(finish.heldActualPlayers)
      || !Array.isArray(finish.lineup) || finish.lineup.length !== league.slots.length) return null;
  const frozen = league.teams.find(item => item.id === team.id);
  if (!frozen || team.players.length !== frozen.players.length
      || new Set(team.players.map(p => p.id)).size !== team.players.length) return null;
  const inputs = new Map();
  const held = [];
  let actualCount = 0;
  for (const item of finish.inputs) {
    const player = team.players.find(p => p.id === item.id);
    if (!player || !player.eligibleSlots.some(slot => league.slots.includes(slot)) || inputs.has(item.id) || !Number.isFinite(item.mean)
        || !Number.isFinite(item.deviation) || item.deviation < 0) return null;
    const projection = knownProjectionForWeek(player, Number(week)) ? player.projectedPoints : null;
    let expected;
    if (item.kind === 'final') {
      if (player.status !== 'Final' || !verifiedActual(player) || !gameEvidenceMatches(player, Number(week)) || item.deviation !== 0) return null;
      expected = player.points;
      actualCount++;
    } else if (item.kind === 'live') {
      const remaining = player.gameRemaining;
      if (player.status !== 'Live' || !verifiedActual(player) || !gameEvidenceMatches(player, Number(week))
          || projection == null || !Number.isFinite(remaining) || remaining < 0 || remaining > 1) return null;
      expected = player.eligibleSlots.includes(16)
        ? projection + (player.points - projection) * (1 - remaining)
        : player.points + projection * remaining;
      actualCount++;
    } else if (item.kind === 'projected') {
      if (projection == null || player.status !== 'Not started' || !gameEvidenceMatches(player, Number(week))
          || player.gameInfo.state !== 'pre') return null;
      expected = projection;
    } else if (item.kind === 'held') {
      if (projection == null || verifiedActual(player)) return null;
      expected = projection;
      held.push(player.fullName);
    } else return null;
    if (Math.abs(item.mean - expected) > 0.0001) return null;
    inputs.set(item.id, item);
  }
  const excluded = new Map();
  for (const item of finish.excluded) {
    if (!team.players.some(p => p.id === item.id) || !Number.isFinite(item.id) || typeof item.name !== 'string' || typeof item.reason !== 'string'
        || excluded.has(item.id) || inputs.has(item.id)) return null;
    excluded.set(item.id, item);
  }
  for (const player of team.players) {
    const original = frozen.players.find(p => p.id === player.id);
    if (!original || JSON.stringify([...original.eligibleSlots].sort()) !== JSON.stringify([...player.eligibleSlots].sort())) return null;
    if (!player.eligibleSlots.some(slot => league.slots.includes(slot))) continue;
    if (!inputs.has(player.id)) {
      if (!excluded.has(player.id) || verifiedActual(player) || knownProjectionForWeek(player, Number(week))) return null;
    }
  }
  if (finish.verifiedActualCount !== actualCount || JSON.stringify(held) !== JSON.stringify(finish.heldActualPlayers)) return null;
  if (finish.conditional !== Boolean(excluded.size || held.length)) return null;
  const slots = new Set(), selected = new Set();
  let total = 0;
  for (const entry of finish.lineup) {
    if (!Array.isArray(entry) || entry.length !== 2) return null;
    const [index, id] = entry;
    const player = team.players.find(p => p.id === id);
    if (!Number.isInteger(index) || index < 0 || index >= league.slots.length || slots.has(index)
        || selected.has(id) || !inputs.has(id) || !player?.eligibleSlots.includes(league.slots[index])) return null;
    slots.add(index); selected.add(id); total += inputs.get(id).mean;
  }
  return Math.abs(total - finish.total) <= 0.011 ? finish : null;
}

function finishText(team, week) {
  const finish = validatedFinish(team, week);
  return finish ? `${pointText(finish.total)}${finish.conditional ? '*' : ''}` : '—';
}

function finishInput(team, player, week) {
  if (player.status === 'Final' && verifiedActual(player) && gameEvidenceMatches(player, Number(week))) {
    return {id: player.id, kind: 'final', mean: player.points};
  }
  if (player.status === 'Not started' && gameEvidenceMatches(player, Number(week))
      && player.gameInfo.state === 'pre' && knownProjectionForWeek(player, Number(week))) {
    return {id: player.id, kind: 'projected', mean: player.projectedPoints};
  }
  return validatedFinish(team, week)?.inputs.find(item => item.id === player.id);
}

function scoreAwareEstimate(week, ids) {
  if (!isScheduledMatchup(week, ids) || weekFreshness(week).state === 'unknown') return null;
  const key = [...ids].sort((a,b) => a-b).join(':');
  const chance = scores.weeks[week].scoreAwareChances?.[key];
  if (!isScoreAwareEstimate(chance) || !validWinNumbers(chance, ids)) return null;
  const teams = ids.map(id => scores.weeks[week].teams.find(team => team.id === id));
  const finishes = teams.map(team => validatedFinish(team, week));
  if (finishes.some(finish => !finish)) return null;
  const actualCount = finishes.reduce((sum, finish) => sum + finish.verifiedActualCount, 0);
  if (!actualCount || chance.verifiedActualCount !== actualCount) return null;
  const excluded = finishes.flatMap(finish => finish.excluded.map(item => item.name)).sort();
  const held = finishes.flatMap(finish => finish.heldActualPlayers).sort();
  const pendingActual = [...held, ...finishes.flatMap(finish => finish.excluded.filter(item => item.reason.startsWith('Actual')).map(item => item.name))].sort();
  if (!Array.isArray(chance.excludedPlayers) || !Array.isArray(chance.heldActualPlayers)
      || !Array.isArray(chance.unverifiedActualPlayers)
      || JSON.stringify([...chance.excludedPlayers].sort()) !== JSON.stringify(excluded)
      || JSON.stringify([...chance.heldActualPlayers].sort()) !== JSON.stringify(held)
      || JSON.stringify([...chance.unverifiedActualPlayers].sort()) !== JSON.stringify(pendingActual)) return null;
  if (!teams.every((team,index) => {
    const basis = chance.forecastBasis?.[team.id];
    const inputs = finishes[index].inputs;
    return Array.isArray(basis) && basis.length === inputs.length && inputs.every((input, i) =>
      basis[i].id === input.id && basis[i].kind === input.kind
      && Number.isFinite(basis[i].mean) && Number.isFinite(basis[i].deviation)
      && Math.abs(basis[i].mean - input.mean) < 1e-8 && Math.abs(basis[i].deviation - input.deviation) < 1e-8);
  })) return null;
  return chance;
}

function finishDetails(team, week, scope = 'hub') {
  const details = document.createElement('details');
  details.id = `finish-details-${scope}-${team.id}`;
  const summary = node('summary', 'How the finish estimate moves');
  summary.id = `finish-toggle-${scope}-${team.id}`;
  details.append(summary);
  const finish = validatedFinish(team, week);
  if (!finish) {
    details.append(node('p', team.finish?.reason || 'Score-aware finish inputs are not verified yet. The weekly baseline below is not a live finish.'));
    return details;
  }
  details.append(node('p', 'Final player scores replace projections exactly. Live estimates use verified points plus projected remaining production; defense uses a separate blend. Best-ball slots are reselected from the whole roster, so a bench player can replace an underperformer.'));
  const list = document.createElement('ul');
  for (const item of finish.inputs.filter(input => input.kind !== 'projected')) {
    const player = team.players.find(p => p.id === item.id);
    const kind = {final:'Final score locked',live:'Live pace estimate',held:'Weekly projection held: actual unverified'}[item.kind];
    list.append(node('li', `${player.fullName}: ${pointText(item.mean)} · ${kind}. Weekly baseline: ${playerProjectionText(player)}.`));
  }
  for (const item of finish.excluded) list.append(node('li', `${item.name}: excluded from this estimate (${item.reason}); not an actual zero or confirmed absence.`));
  details.append(list, node('p', 'This is the best lineup of modeled finish values, not a guaranteed result. Win percentages also simulate uncertainty and bench replacements. Same data gives the same numbers; rounding or an unaffected bench player can leave the percentage unchanged.'));
  return details;
}
