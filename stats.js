// ESPN football stat IDs, cross-checked against espn-api's football constants:
// https://github.com/cwendt94/espn-api/blob/master/espn_api/football/constant.py
const statLabels = {
  3: 'Passing yards', 4: 'Passing touchdowns',
  16: '50+ yard passing TD bonus', 17: '300–399 passing yards bonus',
  18: '400+ passing yards bonus', 19: 'Passing two-point conversions',
  20: 'Interceptions thrown', 24: 'Rushing yards', 25: 'Rushing touchdowns',
  26: 'Rushing two-point conversions', 36: '50+ yard rushing TD bonus',
  37: '100–199 rushing yards bonus', 38: '200+ rushing yards bonus',
  42: 'Receiving yards', 43: 'Receiving touchdowns',
  44: 'Receiving two-point conversions', 46: '50+ yard receiving TD bonus',
  53: 'Receptions', 56: '100–199 receiving yards bonus',
  57: '200+ receiving yards bonus', 63: 'Fumbles recovered for touchdowns',
  72: 'Fumbles lost', 77: 'Field goals made: 40–49 yards',
  80: 'Field goals made: under 40 yards', 85: 'Missed field goals',
  86: 'Extra points made', 89: 'Defense: 0 points allowed',
  90: 'Defense: 1–6 points allowed', 91: 'Defense: 7–13 points allowed',
  92: 'Defense: 14–17 points allowed', 93: 'Blocked kicks returned for TDs',
  95: 'Defensive interceptions', 96: 'Defensive fumble recoveries',
  97: 'Blocked kicks', 98: 'Safeties', 99: 'Sacks',
  101: 'Kickoff return touchdowns', 102: 'Punt return touchdowns',
  103: 'Interceptions returned for touchdowns', 104: 'Fumbles returned for touchdowns',
  123: 'Defense: 28–34 points allowed', 124: 'Defense: 35–45 points allowed',
  125: 'Defense: 46+ points allowed', 128: 'Defense: under 100 yards allowed',
  129: 'Defense: 100–199 yards allowed', 130: 'Defense: 200–299 yards allowed',
  132: 'Defense: 350–399 yards allowed', 133: 'Defense: 400–449 yards allowed',
  134: 'Defense: 450–499 yards allowed', 135: 'Defense: 500–549 yards allowed',
  136: 'Defense: 550+ yards allowed', 198: 'Field goals made: 50–59 yards',
  201: 'Field goals made: 60+ yards', 206: 'Two-point conversion returns',
  209: 'One-point safeties'
};
const formatStat = value => Number(value.toFixed(4)).toString();
const statLabel = id => statLabels[id] || `Unmapped ESPN stat ${id}`;

function scoringDetails(player, expanded = false) {
  const details = document.createElement('details');
  details.open = expanded;
  details.className = 'scoring-details';
  details.append(node('summary', 'How the points add up'));
  const list = node('div', '', 'point-calculation');
  for (const stat of player.breakdown) {
    const line = node('div', '', 'calculation-row');
    line.append(node('span', statLabel(stat.statId)));
    const math = node('span', `${formatStat(stat.value)} × ${formatStat(stat.multiplier)} = ${formatStat(stat.points)} pts`);
    if (stat.points < 0) math.className = 'negative';
    line.append(math);
    list.append(line);
  }
  if (!player.breakdown.length) {
    list.append(node('p', verifiedActual(player)
      ? 'No point-scoring stats recorded.' : 'No verified game stats yet. A dash is not a scored zero.'));
  }
  list.append(node('strong', `Fantasy total: ${playerActualText(player)} pts`, 'calculation-total'));
  details.append(list);
  return details;
}

function actualMatchupEstimate(week, ids) {
  if (!isScheduledMatchup(week, ids)) return null;
  const key = [...ids].sort((a, b) => a - b).join(':');
  const chance = scores.weeks[week].winChances?.[key];
  const participants = ids.map(id => scores.weeks[week].teams.find(team => team.id === id));
  const blocked = reason => ({...chance, available: false, reason});
  if (weekFreshness(week).state === 'unknown') return blocked('Snapshot time is unverified — win estimate withheld');
  if (!chance?.available) return chance;
  if (!validWinNumbers(chance, ids)) return blocked('Invalid win estimate — percentages withheld');
  if (participants.some(team => !team || team.missing.length || team.unfilled)) return blocked('Actual stats need verification');
  for (const player of participants.flatMap(team => team.players)) {
    if (!player.eligibleSlots.some(slot => league.slots.includes(slot))) continue;
    if (!gameEvidenceMatches(player, Number(week)) || player.status === 'Needs verification'
        || (['Live', 'Final'].includes(player.status) && !verifiedActual(player))
        || (player.status === 'Not started' && player.gameInfo.state !== 'pre')) {
      return blocked('Game or actual provenance needs verification');
    }
    if (player.status === 'Live' && (!Number.isFinite(player.gameRemaining)
        || player.gameRemaining < 0 || player.gameRemaining > 1)) return blocked('Live game clock needs verification');
    if (player.status !== 'Final' && !knownProjectionForWeek(player, Number(week))) {
      if (player.status === 'Live' || !isConditionalScenario(chance)
          || !chance.excludedPlayers.includes(player.fullName)) return blocked('Incomplete projections — win estimate withheld');
    }
  }
  if (chance.decided && (!scores.weeks[week].gamesFinal
      || participants.some(team => team.players.some(player => player.status !== 'Final' || !verifiedActual(player))))) {
    return blocked('Final result needs verification');
  }
  // Also protect old published snapshots that contain misleading partial odds.
  if (!chance?.decided && chance?.available && chance?.excludedPlayers?.length && !isConditionalScenario(chance)) {
    return {...chance, available: false, reason: 'Incomplete projections — win estimate withheld'};
  }
  return chance;
}

function matchupChance(week, ids) {
  if (!isScheduledMatchup(week, ids)) return null;
  const actualBased = actualMatchupEstimate(week, ids);
  if (actualBased?.available || weekFreshness(week).state === 'unknown') return actualBased;
  const scoreAware = scoreAwareEstimate(week, ids);
  if (scoreAware) return {...scoreAware, actualBasedBlocker: actualBased?.reason};
  const projected = projectionOnlyEstimate(week, ids, actualBased?.reason);
  if (projected) return projected;
  return {...actualBased, available: false,
    reason: `${actualBased?.reason || 'Actual-based estimate unavailable'}. Projection-only fallback also needs a complete, consistent and verified weekly projected lineup.`};
}

function winChanceText(chance, teamId) {
  if (!chance?.available) return chance?.excludedPlayers?.length
    ? 'Estimate incomplete' : 'Win chance unavailable';
  if (chance.decided && chance.tiePercent === 100) return 'Final · tied';
  const value = chance.winPercent[teamId];
  if (chance.decided) return `${value}% · final result`;
  const percent = value === 0 ? '<1' : value === 100 ? '>99' : value;
  return `${isProjectionOnlyEstimate(chance) ? 'Projection-only' : isScoreAwareEstimate(chance) ? 'Score-aware' : isConditionalScenario(chance) ? 'Conditional' : 'Est.'} ${percent}% win`;
}

function chanceNote(chance) {
  if (!chance?.available) return chance?.reason || 'Estimate not available yet';
  if (chance.decided) return 'Final scores · subject to corrections';
  if (isProjectionOnlyEstimate(chance)) return 'Projection-only · conditional · actual scores ignored';
  if (isScoreAwareEstimate(chance)) return 'Score-aware · conditional · uncertain actuals disclosed';
  const tie = chance.tiePercent ? ` · ${chance.tiePercent}% tie` : '';
  return `${isConditionalScenario(chance) ? 'Conditional known-player scenario' : 'Experimental estimate'}, not calibrated or official ESPN odds${tie}`;
}

const pointText = value => value == null ? '—' : value.toFixed(2);
const projectionIncomplete = team => !team.projected || team.projected.unfilled > 0
  || (team.projected.assessmentVersion === 1 ? team.projected.status !== 'complete' : team.projectionMissing?.length > 0);
const projectionText = team => team.projected && !team.projected.unfilled
  ? `${pointText(team.projected.total)}${projectionIncomplete(team) ? '*' : ''}` : '—';

function pointsTable(team, entries, caption, week) {
  const table = node('table', '', 'points-table');
  table.append(node('caption', caption));
  table.setAttribute('aria-label', `${caption}: ${team.name}`);
  const head = document.createElement('thead');
  const headings = document.createElement('tr');
  for (const label of ['Player', 'Est. finish', 'Actual']) {
    const cell = node('th', label);
    cell.scope = 'col';
    headings.append(cell);
  }
  head.append(headings);
  const body = document.createElement('tbody');
  const actualStarters = new Set(team.lineup.map(([, id]) => id));
  for (const {player, slot} of entries) {
    const row = document.createElement('tr');
    const name = document.createElement('td');
    name.append(node('span', slot, 'position-label'), node('span', player?.fullName || 'Projection unavailable', 'player-name'));
    if (player) {
      name.append(node('small', player.status, 'row-status'));
      if (actualStarters.has(player.id) && verifiedActual(player)) {
        name.append(node('small', 'Best-ball now', 'best-ball-tag'));
      }
    }
    const input = player ? finishInput(team, player, week) : null;
    const projected = node('td', input ? pointText(input.mean) : '—', 'projected-cell');
    if (player && playerProjectionText(player) !== '—' && (!input || Math.abs(player.projectedPoints - input.mean) > 0.005)) {
      projected.append(node('small', `Week ${playerProjectionText(player)}`, 'weekly-baseline'));
    }
    if (input?.kind === 'held') projected.append(node('small', 'Actual unverified', 'projection-warning'));
    if (weekUnavailable(player)) name.append(node('small', 'Week-specific unavailable report · forecast not used', 'projection-warning'));
    if (player?.projectedPoints == null && player) {
      projected.title = missingProjectionText(player);
      name.append(node('small', 'Projection unavailable', 'projection-warning'));
      name.append(projectionStatusBadge(player));
    } else if (player?.projectionInfo?.fallbackStatus === 'used') {
      name.append(node('small', 'ESPN player-card fallback', 'row-status'));
    }
    const actual = node('td', playerActualText(player), 'actual-cell');
    row.append(name, projected, actual);
    body.append(row);
  }
  table.append(head, body);
  return table;
}

function jumpLink(text, targetId, label) {
  const link = node('a', text, 'team-jump');
  link.href = `#${targetId}`;
  if (label) link.setAttribute('aria-label', label);
  link.addEventListener('click', event => {
    event.preventDefault();
    const target = el(targetId);
    target?.scrollIntoView({block: 'start'});
    target?.focus({preventScroll: true});
  });
  return link;
}

function teamComparison(team, chance, week) {
  const section = node('section', '', 'team-comparison');
  section.id = `comparison-team-${team.id}`;
  section.tabIndex = -1;
  const heading = node('h3', `#${team.seed} ${team.name}`);
  heading.id = `comparison-heading-${team.id}`;
  section.setAttribute('aria-labelledby', heading.id);
  section.append(heading);
  const benchLink = jumpLink('Jump to bench', `comparison-bench-${team.id}`, `${team.name}: jump to bench`);
  benchLink.id = `jump-bench-${team.id}`;
  section.append(benchLink);
  section.append(node('span', winChanceText(chance, team.id), `win-chance${chance?.available && !isConditionalScenario(chance) ? '' : ' unavailable'}`));
  const totals = node('div', '', 'matchup-totals');
  const actual = actualSummary(team.players, team.total);
  for (const [label, value] of [['Estimated finish', finishText(team, week)], [`Best-ball · ${actual.label}`, actual.value]]) {
    const item = document.createElement('div');
    item.append(node('small', label), node('strong', value));
    totals.append(item);
  }
  section.append(totals, node('p', `Weekly baseline: ${projectionText(team)}`, 'weekly-baseline'), finishDetails(team, week, 'dialog'));
  section.append(node('p', projectionCoverageText(team), 'coverage-note'));
  if (projectionIncomplete(team)) section.append(node('p', team.projected?.unfilled
    ? `No full projected lineup · ${team.projected.unfilled} unfilled slots`
    : '* Known projections only · coverage details below.', 'projection-warning'));
  const coverage = coverageDetails(team);
  if (coverage) section.append(coverage);
  const projected = validatedFinish(team, week)?.lineup || team.projected?.lineup || [];
  const starters = new Map(projected);
  const order = [0, 2, 4, 6, 23, 16, 17];
  const entries = league.slots.map((slot, index) => ({
    slot: names[slot], index, order: order.indexOf(slot),
    player: team.players.find(p => p.id === starters.get(index))
  })).sort((a, b) => a.order - b.order || a.index - b.index);
  section.append(pointsTable(team, entries, 'Estimated finish lineup', week));
  const selected = new Set(projected.map(([, id]) => id));
  const starterActual = entries.reduce((sum, entry) => sum + (entry.player?.points || 0), 0);
  section.append(node('p', `Shown starters: ${actualSummaryText(entries.map(entry => entry.player).filter(Boolean), starterActual)}`, 'subtotal'));
  const bench = team.players.filter(p => !selected.has(p.id)).sort((a, b) =>
    (b.projectedPoints ?? -Infinity) - (a.projectedPoints ?? -Infinity));
  const benchProjected = bench.reduce((sum, p) => sum + (p.projectedPoints ?? 0), 0);
  const benchActual = bench.reduce((sum, p) => sum + p.points, 0);
  const benchIncomplete = bench.some(p => p.projectedPoints == null);
  const benchTable = pointsTable(team, bench.map(player => ({player, slot: 'BE'})), 'Bench potential', week);
  benchTable.id = `comparison-bench-${team.id}`;
  benchTable.tabIndex = -1;
  section.append(benchTable);
  section.append(node('p', `Bench raw totals · Weekly baseline ${pointText(benchProjected)}${benchIncomplete ? '*' : ''} · ${actualSummaryText(bench, benchActual)}. Not added to the lineup total.`, 'subtotal'));
  return section;
}

let activeMatchup = null;

function renderComparison() {
  if (!activeMatchup) return;
  const {week, ids} = activeMatchup;
  const teams = ids.map(id => scores.weeks[week].teams.find(t => t.id === id));
  el('comparison-title').textContent = `Week ${week} · Projected vs actual`;
  const content = el('comparison-content');
  const focusedId = content.contains(document.activeElement) ? document.activeElement.id : null;
  const scrollPosition = el('comparison').scrollTop;
  const openDetails = new Set(content.dataset.matchKey === `${week}:${ids.join(':')}`
    ? [...content.querySelectorAll('details[open][id]')].map(item => item.id) : []);
  const detailsOpen = openDetails.has('projection-details');
  const navigation = el('comparison-nav');
  const key = `${week}:${ids.join(':')}`;
  if (navigation.dataset.matchKey !== key) {
    navigation.replaceChildren(...teams.map(team => jumpLink(`#${team.seed} lineup`,
      `comparison-team-${team.id}`, `Jump to ${team.name} lineup`)));
    navigation.dataset.matchKey = key;
  }
  content.dataset.matchKey = key;
  content.replaceChildren();
  content.append(snapshotNotice(week));
  content.append(node('p', 'Estimated finishes update with verified scores and remaining projections. Actual best-ball scores—not forecasts—decide the matchup.', 'comparison-explainer'));
  const chance = matchupChance(week, ids);
  if (!chance?.excludedPlayers?.length) content.append(node('p', compactChanceNote(chance), 'chance-note'));
  if (chance?.excludedPlayers?.length || isScoreAwareEstimate(chance)) {
    const warning = node('section', '', 'quality-warning');
    const details = document.createElement('details');
    details.id = 'projection-details';
    details.open = Boolean(detailsOpen);
    const scenario = chance.available && isConditionalScenario(chance);
    const summary = node('summary', isScoreAwareEstimate(chance)
      ? `SCORE-AWARE CONDITIONAL · ${chance.unverifiedActualPlayers.length} actuals pending. Data & status details`
      : `${scenario ? 'CONDITIONAL SCENARIO' : 'WIN ESTIMATE WITHHELD'} · ${chance.excludedPlayers.length} missing projections. Data & status details`);
    summary.id = 'projection-details-toggle';
    details.append(summary);
    details.append(node('p', scenario ? chance.assumption
      : `No percentage is shown: ${chance.reason || 'uncertain player data'}. Filling slots does not resolve every missing projection or actual score.`));
    if (isScoreAwareEstimate(chance) && chance.heldActualPlayers.length) details.append(node('p', `Weekly projections held, actuals unverified: ${chance.heldActualPlayers.join(', ')}.`));
    details.append(node('p', 'The model uses only known players in a conditional scenario. Omitted players remain eligible for actual best-ball scoring; they have not been assigned zero projections or declared unavailable for this week.'));
    const list = document.createElement('ul');
    for (const team of teams) {
      for (const player of team.players.filter(p => chance.excludedPlayers.includes(p.fullName))) {
        list.append(node('li', `${player.fullName}: ${missingProjectionText(player)}`));
      }
    }
    details.append(list);
    details.append(node('p', 'Injury status is ESPN’s latest fetched designation, not necessarily the status during this game week. It does not prove why a projection was omitted. Missing projections remain unknown, not zero.'));
    warning.append(details);
    content.append(warning);
  }
  const row = node('div', '', 'comparison-row');
  for (const team of teams) row.append(teamComparison(team, chance, week));
  content.append(row, node('p', '— means no projection or no verified actual score yet. “Best-ball now” marks players currently counting toward the official provisional score. Projections may change on refresh; they never lock the official lineup.', 'comparison-explainer'));
  for (const id of openDetails) if (el(id)) el(id).open = true;
  if (focusedId) (el(focusedId) || el('close-comparison')).focus({preventScroll: true});
  el('comparison').scrollTop = scrollPosition;
}

function openComparison(week, ids) {
  if (!isScheduledMatchup(week, ids)) return;
  activeMatchup = {week, ids, triggerId: document.activeElement?.id || null};
  renderComparison();
  if (!el('comparison').open) el('comparison').showModal();
  el('comparison').scrollTop = 0;
}

function closeComparison() {
  if (el('comparison').open) el('comparison').close();
  restoreMatchupFocus();
}

function restoreMatchupFocus() {
  if (!activeMatchup) return;
  const key = `${activeMatchup.week}:${activeMatchup.ids.join(':')}`;
  const card = [...el('bracket').querySelectorAll('.matchup')]
    .find(item => item.dataset.matchKey === key && !item.disabled);
  const trigger = activeMatchup.triggerId ? el(activeMatchup.triggerId) : null;
  (trigger && !trigger.disabled ? trigger : card || el('bracket')).focus({preventScroll: true});
  activeMatchup = null;
}
