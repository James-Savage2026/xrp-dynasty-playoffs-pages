let league;
let scores;
let loadError = null;
let refreshRequest = null;
const names = {0: 'QB', 2: 'RB', 4: 'WR', 6: 'TE', 16: 'D/ST', 17: 'K', 23: 'FLEX'};
const el = id => document.getElementById(id);
const node = (tag, text, className) => {
  const result = document.createElement(tag);
  result.textContent = text;
  if (className) result.className = className;
  return result;
};

function matchup(parent, week, ids) {
  const data = scores.weeks[week];
  const teams = ids.map(id => data.teams.find(t => t.id === id));
  const chance = matchupChance(week, ids);
  const card = node('button', '', 'matchup');
  card.type = 'button';
  card.dataset.matchKey = `${week}:${ids.join(':')}`;
  card.disabled = !teams.every(Boolean);
  card.setAttribute('aria-haspopup', 'dialog');
  card.setAttribute('aria-controls', 'comparison');
  card.setAttribute('aria-label', teams.every(Boolean)
    ? `Week ${week}: ${teams[0].name} versus ${teams[1].name}. View player stats.`
    : `Week ${week}: awaiting previous round winners`);
  card.addEventListener('click', () => openComparison(week, ids));
  card.append(snapshotNotice(week));
  let qualityWarning = null;
  if (teams.every(Boolean) && !chance?.available) {
    const warning = node('span', '', 'quality-warning');
    warning.append(node('span', compactChanceNote(chance)));
    qualityWarning = warning;
  }
  for (const team of teams) {
    const row = node('span', '', 'team-row');
    row.append(node('span', team ? `#${team.seed}  ${team.name}` : 'Awaiting winner'));
    const values = node('span', '', 'card-points');
    const actual = team ? actualSummary(team.players, team.total) : null;
    values.append(node('strong', actual ? actual.value : '—'));
    if (actual) values.append(node('small', actual.label));
    if (team) {
      values.append(node('small', `${finishText(team, week)} est. finish`));
      values.append(node('small', projectionCoverageText(team, true), 'coverage-note'));
      if (chance?.available) {
        const badge = node('span', winChanceText(chance, team.id), `win-chance${isConditionalScenario(chance) ? ' unavailable' : ''}`);
        badge.title = chanceNote(chance);
        values.append(badge);
      }
    }
    row.append(values);
    card.append(row);
  }
  if (qualityWarning) card.append(qualityWarning);
  let winner = null;
  let note = 'Awaiting previous round';
  if (teams.every(Boolean)) {
    const verified = teams.every(t => !t.missing.length && !t.unfilled);
    if (data.gamesFinal && verified && teams.every(team => team.players.every(player => player.status === 'Final' && verifiedActual(player)))) {
      if (teams[0].total === teams[1].total) note = 'Tied · commissioner decision needed';
      else {
        winner = teams[0].total > teams[1].total ? teams[0].id : teams[1].id;
        note = 'Final · subject to stat corrections';
      }
    } else if (teams.every(team => team.players.every(p => p.status === 'Not started'))) {
      note = 'Games not started';
    } else note = verified ? 'Provisional' : 'Provisional · stats need verification';
  }
  card.append(node('small', note));
  if (!card.disabled) {
    if (chance?.available) card.append(node('small', compactChanceNote(chance), 'chance-note'));
    card.setAttribute('aria-label', `${card.getAttribute('aria-label')} ${teams.map(team => `${team.name}: ${winChanceText(chance, team.id)}`).join('. ')}. ${weekFreshness(week).message}`);
  }
  if (!card.disabled) card.append(node('span', 'Projected vs actual →', 'card-action'));
  parent.append(card);
  return winner;
}

function renderBracket() {
  const bracket = el('bracket');
  const focusedKey = document.activeElement?.dataset.matchKey;
  bracket.replaceChildren();
  for (const round of playoffRounds()) {
    const {week, title} = round;
    const column = node('section', '', 'round');
    column.append(node('h2', title), node('p', `WEEK ${week}`, 'eyebrow'));
    for (const entry of round.entries) {
      matchup(column, week, entry.ids);
      column.lastElementChild.append(node('small', entry.path, 'bracket-path'));
    }
    bracket.append(column);
    if (week === 17) {
      const winner = resolvedWinner(17, round.entries[0].ids);
      if (winner != null) column.append(node('h3', `🏆 ${league.teams.find(team => team.id === winner).name}`));
    }
  }
  if (focusedKey) {
    [...bracket.querySelectorAll('.matchup')].find(card => card.dataset.matchKey === focusedKey)?.focus({preventScroll: true});
  }
}

function renderRoster() {
  if (!scores) return;
  renderTeamHub();
  const data = scores.weeks[el('week').value];
  const team = data.teams.find(t => t.id === Number(el('team').value));
  const selected = new Map(team.lineup.map(([slot, id]) => [id, names[league.slots[slot]]]));
  el('team-status').textContent = [actualSummaryText(team.players, team.total),
    team.missing.length ? `${team.missing.length} actuals to verify` : '',
    team.unfilled ? `${team.unfilled} unfilled slots` : ''].filter(Boolean).join(' · ');
  const body = el('players');
  const selectionKey = `${el('week').value}:${team.id}`;
  const openPlayers = new Set(body.dataset.selectionKey === selectionKey
    ? [...body.querySelectorAll('details[open]')].map(details => details.closest('tr').dataset.playerId) : []);
  const focusedPlayer = body.contains(document.activeElement)
    ? document.activeElement.closest('tr')?.dataset.playerId : null;
  body.dataset.selectionKey = selectionKey;
  body.replaceChildren();
  const players = [...team.players].sort((a, b) => Number(selected.has(b.id)) - Number(selected.has(a.id)) || b.points - a.points);
  for (const player of players) {
    const row = document.createElement('tr');
    row.dataset.playerId = player.id;
    row.setAttribute('role', 'row');
    if (selected.has(player.id)) row.className = 'starter';
    row.append(node('td', selected.get(player.id) || 'Bench'));
    const name = node('td', player.fullName);
    if (player.projectedPoints == null) name.append(projectionStatusBadge(player));
    if (player.breakdown.length) {
      const details = scoringDetails(player);
      details.open = openPlayers.has(String(player.id));
      name.append(details);
    }
    const input = finishInput(team, player, Number(el('week').value));
    const forecast = node('td', input ? pointText(input.mean) : '—');
    if (playerProjectionText(player) !== '—' && (!input || Math.abs(player.projectedPoints - input.mean) > 0.005)) {
      forecast.append(node('small', `Week ${playerProjectionText(player)}`, 'weekly-baseline'));
    }
    if (input?.kind === 'held') forecast.append(node('small', 'Actual unverified', 'projection-warning'));
    row.append(name, node('td', player.status), forecast, node('td', playerActualText(player)));
    ['Slot', 'Player', 'Status', 'Est. finish', 'Actual'].forEach((label, index) => {
      row.cells[index].dataset.label = label;
      row.cells[index].setAttribute('role', 'cell');
    });
    body.append(row);
  }
  if (focusedPlayer) {
    const row = [...body.rows].find(item => item.dataset.playerId === focusedPlayer);
    (row?.querySelector('summary') || el('team')).focus({preventScroll: true});
  }
  el('games').replaceChildren(...data.games.map(g => node('p', `${g.name} · ${g.status}`)));
  if (!data.games.length) el('games').append(node('p', 'Schedule not available.'));
}

function refreshSnapshotViews() {
  if (!scores) return;
  const error = loadError ? `Reload failed: ${loadError}. Showing previous snapshot. ` : '';
  el('status').textContent = `${error}${snapshotFreshness(scores.updatedAt).message}.`;
  renderBracket();
  renderRoster();
  if (el('comparison').open && activeMatchup) {
    const key = `${activeMatchup.week}:${activeMatchup.ids.join(':')}`;
    const card = [...el('bracket').querySelectorAll('.matchup')].find(item => item.dataset.matchKey === key);
    if (card && !card.disabled) renderComparison();
    else {
      closeComparison();
      el('status').textContent += ' Matchup changed after an update. Please reopen it from the bracket.';
    }
  }
}

async function loadSnapshot() {
  const restoreRefreshFocus = document.activeElement === el('refresh');
  el('refresh').disabled = true;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  try {
    const responses = await Promise.all(['league.json', 'scores.json'].map(path => fetch(path, {cache: 'no-store', signal: controller.signal})));
    if (responses.some(r => !r.ok)) throw new Error('Snapshot unavailable');
    const [nextLeague, nextScores] = await Promise.all(responses.map(r => r.json()));
    validateSnapshot(nextLeague, nextScores);
    league = nextLeague;
    scores = nextScores;
    if (!el('team').options.length) {
      for (const team of league.teams) {
        const option = node('option', `#${team.seed} ${team.name}`);
        option.value = team.id;
        el('team').append(option);
      }
    }
    el('week').disabled = false;
    el('team').disabled = false;
    loadError = null;
    refreshSnapshotViews();
  } catch (error) {
    loadError = error.name === 'AbortError' ? 'Request timed out. Try reloading.' : error.message;
    el('status').textContent = `Could not update scores: ${loadError}.`;
    refreshSnapshotViews();
  } finally {
    clearTimeout(timeout);
    controller.abort();
    el('refresh').disabled = false;
    if (restoreRefreshFocus && document.activeElement === document.body && !el('comparison').open) {
      el('refresh').focus({preventScroll: true});
    }
  }
}

function load() {
  if (!refreshRequest) refreshRequest = loadSnapshot().finally(() => { refreshRequest = null; });
  return refreshRequest;
}

el('comparison').addEventListener('close', () => { if (!el('comparison').open) restoreMatchupFocus(); });
el('comparison').addEventListener('cancel', event => { event.preventDefault(); closeComparison(); });
el('close-comparison').addEventListener('click', closeComparison);
el('refresh').addEventListener('click', load);
el('week').addEventListener('change', selectTeamView);
el('team').addEventListener('change', selectTeamView);
el('open-selected-matchup').addEventListener('click', openSelectedMatchup);
load();
setInterval(load, 120000);
// Age the existing snapshot even when offline or a reload fails.
setInterval(refreshSnapshotViews, 60000);
