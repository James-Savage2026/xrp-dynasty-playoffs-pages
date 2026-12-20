// Presentation only: matchup membership comes from the existing bracket.
function selectedMatchup() {
  const week = Number(el('week').value);
  const teamId = Number(el('team').value);
  const card = [...el('bracket').querySelectorAll('.matchup')].find(item => {
    const [round, ...ids] = item.dataset.matchKey.split(':').map(Number);
    return !item.disabled && round === week && ids.includes(teamId);
  });
  if (!card) return null;
  const [, ...ids] = card.dataset.matchKey.split(':').map(Number);
  return {week, ids, chance: matchupChance(week, ids)};
}

function heroTeam(team, selected, week) {
  const section = node('section', '', `hub-team${selected ? ' chosen' : ''}`);
  const name = team ? team.name : 'Opponent TBD';
  section.setAttribute('aria-label', `${name} scores`);
  if (!team) section.classList.add('is-tbd');
  const nameplate = node('div', '', 'score-nameplate');
  const seed = node('span', team ? `#${team.seed}` : 'TBD', 'score-seed');
  seed.setAttribute('aria-label', team ? `Seed ${team.seed}` : 'Seed not determined');
  nameplate.append(seed, node('h3', name));
  section.append(nameplate);
  const metrics = node('div', '', 'hub-metrics');
  const actual = team ? actualSummary(team.players, team.total) : {label: 'Matchup pending', value: '—'};
  for (const [kind, label, value] of [
    ['actual', actual.label, actual.value],
    ['projected', 'Estimated finish', team ? finishText(team, week) : '—']
  ]) {
    const item = node('div', '', `score-${kind}`);
    item.append(node('span', label), node('strong', value));
    metrics.append(item);
  }
  section.append(metrics);
  if (team) {
    section.append(node('p', `Weekly baseline ${projectionText(team)}`, 'score-baseline'));
    const finish = validatedFinish(team, week);
    const note = finish ? `${finish.verifiedActualCount} verified live/final inputs${finish.conditional ? ' · conditional*' : ''}` : 'Finish estimate unavailable · see details';
    section.append(node('p', note, 'coverage-note'), finishDetails(team, week));
  }
  return section;
}

function renderTeamHub() {
  const week = Number(el('week').value);
  const team = scores.weeks[week].teams.find(item => item.id === Number(el('team').value));
  const match = selectedMatchup();
  const content = el('selected-matchup');
  const key = `${week}:${team.id}`;
  const openDetails = new Set(content.dataset.selectionKey === key
    ? [...content.querySelectorAll('details[open][id]')].map(item => item.id) : []);
  const focusedId = content.contains(document.activeElement) ? document.activeElement.id : null;
  content.dataset.selectionKey = key;
  content.replaceChildren();
  const pair = node('div', '', 'hub-pair');
  pair.append(heroTeam(team, true, week));
  const participants = [team];
  if (match) {
    const opponent = scores.weeks[week].teams.find(item => match.ids.includes(item.id) && item.id !== team.id);
    participants.push(opponent);
    pair.append(heroTeam(opponent, false, week));
  } else pair.append(heroTeam(null, false, week));
  content.append(estimateVisual([team, participants[1] || null], week, match?.chance), pair);
  for (const id of openDetails) if (el(id)) el(id).open = true;
  if (participants.some(projectionIncomplete)) el('win-details').append(node('p', '* Projected scores use known players only. Full slots do not resolve missing contributions; see matchup coverage.'));
  if (focusedId) el(focusedId)?.focus({preventScroll: true});
  el('open-selected-matchup').disabled = !match;
  el('open-selected-matchup').textContent = match ? 'View matchup & players' : 'Matchup not confirmed';
  el('roster-context').textContent = `#${team.seed} ${team.name} · Week ${week} · Frozen roster`;
}

function selectTeamView() {
  if (!scores) return;
  renderBracket();
  renderRoster();
}

function openSelectedMatchup() {
  const match = selectedMatchup();
  if (match) openComparison(match.week, match.ids);
}
