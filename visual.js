// One snapshot, two teams. Never infer percentages from scores or draw a trend.
function winPercentLabel(value, decided) {
  const rounded = Number(value.toFixed(2));
  if (!decided && rounded === 0) return '<1%';
  if (!decided && rounded === 100) return '>99%';
  return `${rounded}%`;
}

function visualStatus(chance, week, pending) {
  const count = chance?.excludedPlayers?.length || 0;
  const missing = count ? ` · ${count} missing projection${count === 1 ? '' : 's'}` : '';
  if (pending) return 'No confirmed matchup';
  const freshness = weekFreshness(week).state;
  if (freshness === 'unknown') return `Snapshot time unverified${missing}`;
  if (!chance?.available) {
    const reason = chance?.reason || '';
    if (/actual|provenance|verification/i.test(reason)) return `Unverified data${missing}`;
    return `Estimate unavailable${missing}`;
  }
  if (isScoreAwareEstimate(chance)) {
    const held = chance.heldActualPlayers.length;
    return ['Score-aware', 'conditional', held ? `${held} actuals pending` : '', count ? `${count} excluded` : ''].filter(Boolean).join(' · ');
  }
  if (isProjectionOnlyEstimate(chance)) return `Projection-only · conditional · ${count} excluded · actual estimate unverified`;
  if (isConditionalScenario(chance)) return `Conditional · ${count} player${count === 1 ? '' : 's'} excluded`;
  if (chance.decided) return chance.tiePercent === 100 ? 'Final tie · commissioner decision needed' : 'Final result · subject to corrections';
  return 'Experimental model estimate';
}

function estimateVisual(teams, week, chance) {
  const pending = !teams[1];
  const valid = !pending && weekFreshness(week).state !== 'unknown'
    && validWinNumbers(chance, teams.map(team => team.id));
  const section = node('section', '', 'estimate-visual');
  const figure = node('figure', '', `win-comparison${valid ? '' : ' is-unavailable'}`);
  figure.dataset.state = valid ? (chance.decided ? 'final' : isScoreAwareEstimate(chance) ? 'score-aware' : isProjectionOnlyEstimate(chance) ? 'projection-only' : isConditionalScenario(chance) ? 'conditional' : 'estimate') : pending ? 'pending' : 'unavailable';
  figure.setAttribute('aria-labelledby', 'win-heading');
  figure.setAttribute('aria-describedby', 'win-status win-asof');
  const caption = node('figcaption', chance?.decided && valid ? 'Final matchup result' : valid && isProjectionOnlyEstimate(chance) ? 'Projection-only win estimate' : valid && isScoreAwareEstimate(chance) ? 'Score-aware win estimate' : 'Win chance');
  caption.id = 'win-heading';
  figure.append(caption);
  const labels = node('div', '', 'win-team-labels');
  const values = node('div', '', 'win-values');
  const accessible = [];
  teams.forEach((team, side) => {
    const name = team ? `#${team.seed} ${team.name}` : 'Opponent to be decided';
    const label = node('h3', name, side ? 'opponent-label' : 'selected-label');
    if (!side) label.id = 'selected-team-heading';
    labels.append(label);
    const text = valid ? winPercentLabel(chance.winPercent[team.id], chance.decided) : '—';
    const value = node('strong', text, side ? 'opponent-percent' : 'selected-percent');
    value.setAttribute('aria-label', `${name}: ${valid ? text + ' win' : 'win estimate unavailable'}`);
    values.append(value);
    accessible.push(`${name}: ${valid ? text + ' win' : 'unavailable'}`);
  });
  figure.append(labels, values);
  const bar = node('div', '', 'win-bar');
  bar.setAttribute('role', 'img');
  if (valid) {
    const parts = [
      {kind: 'selected', value: chance.winPercent[teams[0].id]},
      {kind: 'tie', value: chance.tiePercent},
      {kind: 'opponent', value: chance.winPercent[teams[1].id]}
    ];
    for (const part of parts) {
      if (!part.value) continue;
      const segment = node('span', '', `win-segment ${part.kind}`);
      segment.style.width = `${part.value}%`;
      segment.dataset.share = part.value;
      segment.setAttribute('aria-hidden', 'true');
      bar.append(segment);
    }
    const ties = isProjectionOnlyEstimate(chance) ? 'Exact ties not modeled.' : `tie: ${chance.tiePercent}%.`;
    bar.setAttribute('aria-label', `${accessible.join('; ')}; ${ties} ${isConditionalScenario(chance) ? 'Conditional scenario.' : ''}`);
  } else bar.setAttribute('aria-label', 'Win estimate unavailable: comparison unfilled, not a zero or equal chance');
  figure.append(bar);
  if (valid && chance.tiePercent) figure.append(node('p', `Tie: ${chance.tiePercent}%`, 'tie-label'));
  const state = node('p', visualStatus(chance, week, pending), `estimate-state${!valid || isConditionalScenario(chance) ? ' uncertain' : ''}`);
  state.id = 'win-status';
  figure.append(state, snapshotAsOf(week));
  section.append(figure);

  const details = document.createElement('details');
  details.id = 'win-details';
  const summary = node('summary', 'Details & assumptions');
  summary.id = 'win-details-toggle';
  details.append(summary, snapshotNotice(week));
  details.append(node('p', 'This is the latest available saved estimate, not a live update. Percentages describe the snapshot shown above; age alone does not remove them.'));
  if (pending) details.append(node('p', 'No confirmed matchup for this round. Opponents and advancement follow the verified bracket results.'));
  else if (valid && isConditionalScenario(chance)) {
    details.append(node('p', chance.assumption));
    if (isProjectionOnlyEstimate(chance)) {
      details.append(node('p', `Actual-based estimate blocked: ${chance.actualBasedBlocker}. Actual scores do not enter this fallback and still require verification for advancement.`));
      for (const team of teams) details.append(node('p', `${team.name}: saved projected total ${pointText(chance.projectedTotals[team.id])}; assumed standard deviation ${pointText(chance.assumedSigma[team.id])} points.`));
    }
    if (isScoreAwareEstimate(chance)) {
      if (chance.heldActualPlayers.length) details.append(node('p', `Weekly projections held (actuals unverified): ${chance.heldActualPlayers.join(', ')}.`));
      if (chance.unverifiedActualPlayers.length) details.append(node('p', `Official actuals still need verification: ${chance.unverifiedActualPlayers.join(', ')}.`));
      details.append(node('p', `Strict actual-based estimate unavailable: ${chance.actualBasedBlocker}. This conditional outlook does not finalize scores or advance teams.`));
    }
    details.append(node('p', 'Conditional scenario only—not a full prediction. Excluded players remain eligible for actual best-ball scoring.'));
  } else if (!valid) {
    details.append(node('p', chance?.reason || 'No verified estimate is available. No percentage has been inferred from the scores.'));
    if (chance?.assumption) details.append(node('p', `Stored scenario assumptions: ${chance.assumption}`));
  } else details.append(node('p', chance.decided ? 'Verified final result, subject to stat corrections.' : 'Experimental simulations, not official ESPN odds or a guarantee.'));
  if (chance?.excludedPlayers?.length) {
    const list = document.createElement('ul');
    for (const name of chance.excludedPlayers) {
      const player = teams.filter(Boolean).flatMap(team => team.players).find(item => item.fullName === name);
      const item = node('li', name);
      if (player) item.append(projectionStatusBadge(player));
      list.append(item);
    }
    details.append(list, node('p', 'Latest injury labels do not establish historical availability. Full source and coverage details are available in View matchup & players. Missing projections are not zero.'));
  }
  if (valid && !chance.decided) details.append(node('p', isProjectionOnlyEstimate(chance)
    ? 'Bar widths come from the stated projection-only model applied to saved data—not official odds, live scoring or a historical trend. The continuous model does not estimate exact ties.'
    : 'Bar widths use saved model shares, including ties. Labels use up to two decimals; rounded 0%/100% estimates read <1%/>99% rather than certainty. This is not a historical trend.'));
  section.append(details);
  return section;
}
