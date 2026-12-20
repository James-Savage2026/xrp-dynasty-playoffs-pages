const STALE_AFTER_MS = 30 * 60 * 1000;

function snapshotFreshness(timestamp, now = Date.now()) {
  const parsed = typeof timestamp === 'string' ? Date.parse(timestamp) : NaN;
  if (!Number.isFinite(parsed) || parsed > now + 60000) {
    return {state: 'unknown', message: 'Snapshot time unknown — freshness cannot be verified'};
  }
  const age = Math.max(0, now - parsed);
  const minutes = Math.floor(age / 60000);
  const state = age >= STALE_AFTER_MS ? 'stale' : 'fresh';
  const time = new Date(parsed).toLocaleString(undefined, {timeZoneName: 'short'});
  const label = state === 'stale' ? 'STALE — 30+ minutes old' : 'Fresh — under 30 minutes';
  return {state, age, message: `Snapshot fetched ${time} · ${minutes} min ago · ${label}`};
}

function snapshotTimestamp(week) {
  // Legacy snapshots keep their original publication time; never use reload time.
  return scores.weeks[week].fetchedAt ?? scores.updatedAt;
}

function weekFreshness(week) {
  return snapshotFreshness(snapshotTimestamp(week));
}

function snapshotAsOf(week) {
  const timestamp = snapshotTimestamp(week);
  const known = weekFreshness(week).state !== 'unknown';
  const time = known ? new Date(timestamp).toLocaleString(undefined, {
    year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short'
  }) : null;
  const notice = node(known ? 'time' : 'p', known ? `As of ${time}` : 'As-of time unverified', 'estimate-asof');
  notice.id = 'win-asof';
  if (known) notice.dateTime = timestamp;
  notice.title = 'Saved snapshot, not a live forecast. Age alone does not invalidate a verified estimate.';
  return notice;
}

function snapshotNotice(week) {
  const freshness = weekFreshness(week);
  const notice = node('small', freshness.message, `snapshot-age ${freshness.state}`);
  notice.title = snapshotTimestamp(week) ?? 'Unknown';
  return notice;
}

function gameEvidenceMatches(player, week) {
  const game = player?.gameInfo;
  return Number.isInteger(week) && game?.season === 2026 && game.week === week
    && Boolean(game.gameId) && ['pre', 'in', 'post'].includes(game.state)
    && typeof game.source === 'string' && Boolean(game.source.trim());
}

function verifiedActual(player) {
  const info = player?.actualInfo;
  const game = player?.gameInfo;
  return Boolean(player && ['Live', 'Final'].includes(player.status) && Number.isFinite(player.points)
    && info?.verified === true && info.playerId === player.id && info.season === 2026
    && gameEvidenceMatches(player, info.week) && info.gameId === game.gameId
    && info.state === game.state && info.state === (player.status === 'Final' ? 'post' : 'in')
    && typeof info.source === 'string' && info.source.trim()
    && player.stats && Object.keys(player.stats).length > 0
    && Object.values(player.stats).every(Number.isFinite));
}

function weekUnavailable(player) {
  const report = player?.weekAvailability;
  return report?.verified === true && report.status === 'unavailable'
    && report.playerId === player.id && report.season === 2026
    && gameEvidenceMatches(player, report.week) && report.gameId === player.gameInfo.gameId
    && typeof report.source === 'string' && Boolean(report.source.trim());
}

function playerProjectionText(player) {
  return weekUnavailable(player) ? '—' : pointText(player?.projectedPoints);
}

function playerActualText(player) {
  return verifiedActual(player) ? player.points.toFixed(2) : '—';
}

function actualSummary(players, total) {
  if (!players.length) return {value: '—', label: 'No players'};
  if (players.some(player => ['Live', 'Final'].includes(player.status) && !verifiedActual(player))) {
    return {value: '—', label: 'Actual provenance unverified'};
  }
  if (players.every(player => player.status === 'Not started')) {
    return {value: '—', label: 'Not started'};
  }
  if (!players.some(verifiedActual)) return {value: '—', label: 'Awaiting stats'};
  const incomplete = players.some(player => player.status === 'Needs verification');
  const final = players.every(player => player.status === 'Final');
  return {value: total.toFixed(2), label: incomplete ? 'Actual · incomplete' : final ? 'Actual · final' : 'Actual · provisional'};
}

function actualSummaryText(players, total) {
  const result = actualSummary(players, total);
  return `${result.value} · ${result.label}`;
}

function validWinNumbers(chance, ids) {
  if (chance?.available !== true || !chance.winPercent || ids.length !== 2) return false;
  const keys = Object.keys(chance.winPercent);
  const values = ids.map(id => chance.winPercent[id]);
  return keys.length === 2 && ids.every(id => keys.includes(String(id)))
    && values.every(value => Number.isFinite(value) && value >= 0 && value <= 100)
    && Number.isFinite(chance.tiePercent) && chance.tiePercent >= 0 && chance.tiePercent <= 100
    && Math.abs(values[0] + values[1] + chance.tiePercent - 100) < 0.001;
}

function knownProjectionForWeek(player, week) {
  return player.projectionInfo?.season === 2026 && player.projectionInfo.week === week
    && Number.isFinite(player.projectedPoints) && !weekUnavailable(player);
}

function isProjectionOnlyEstimate(chance) {
  return chance?.method === 'projection-only' && chance.modelVersion === 3
    && chance.scenario === 'projection-only-normal' && chance.conditional === true
    && typeof chance.assumption === 'string' && Boolean(chance.assumption);
}

function isScoreAwareEstimate(chance) {
  return chance?.available === true && chance.method === 'score-aware' && chance.modelVersion === 4
    && chance.scenario === 'verified-scores-and-projections' && chance.conditional === true
    && typeof chance.assumption === 'string' && chance.assumption.length > 0;
}

function isConditionalScenario(chance) {
  if (isProjectionOnlyEstimate(chance) || isScoreAwareEstimate(chance)) return true;
  return chance?.modelVersion === 2 && chance.conditional === true
    && chance.scenario === 'known-players-only' && chance.excludedPlayers?.length > 0
    && typeof chance.assumption === 'string' && chance.assumption.length > 0;
}

function compactChanceNote(chance) {
  if (isScoreAwareEstimate(chance)) return `SCORE-AWARE · conditional · ${chance.unverifiedActualPlayers.length} actuals pending`;
  if (chance?.available && isProjectionOnlyEstimate(chance)) return 'PROJECTION-ONLY · conditional · no actual scores used';
  if (chance?.available && isConditionalScenario(chance)) return `CONDITIONAL · ${chance.excludedPlayers.length} players excluded · assumptions inside`;
  if (chance?.excludedPlayers?.length) {
    const reason = chance.reason?.includes('Actual stats') ? 'Actual data needs verification'
      : chance.reason?.includes('Stale') ? 'Stale or unverified snapshot'
      : chance.reason?.includes('Not enough') ? 'No complete modeled lineup' : 'Uncertain player contributions';
    return `WIN ESTIMATE WITHHELD · ${chance.excludedPlayers.length} missing projections · ${reason}`;
  }
  if (!chance?.available) return chance?.reason || 'Win estimate unavailable until data is verified.';
  return chance.decided ? 'Final scores · subject to corrections' : 'Experimental estimate · not ESPN odds';
}

function projectionStatus(player) {
  const info = player.projectionInfo || {};
  if (info.statusConflict) {
    return {kind: 'conflict', label: 'ESPN statuses disagree',
      explanation: `Conflicting reports: ${(info.statusSources || []).map(item => `${item.source}: ${item.status}`).join('; ')}. IR cannot be confirmed from this snapshot.`};
  }
  if (info.injuryStatus === 'INJURY_RESERVE') {
    return {kind: 'ir', label: 'ESPN: IR — injured reserve',
      explanation: 'IR is a likely explanation for the missing projection, but ESPN has not confirmed the reason for its feed omission. This latest label does not establish availability for the requested historical week.'};
  }
  const labels = {ACTIVE: 'Active', NORMAL: 'No injury designation', OUT: 'Out',
    QUESTIONABLE: 'Questionable', DOUBTFUL: 'Doubtful', SUSPENSION: 'Suspended',
    SUSPENDED: 'Suspended', PHYSICALLY_UNABLE_TO_PERFORM: 'Physically unable to perform'};
  if (labels[info.injuryStatus]) {
    return {kind: 'other', label: `ESPN: ${labels[info.injuryStatus]}`,
      explanation: 'This is not an IR designation. The reason for the missing projection is unconfirmed.'};
  }
  return {kind: 'unknown', label: 'ESPN injury status unknown',
    explanation: info.injuryStatus
      ? `Unrecognized ESPN status: ${info.injuryStatus}. Do not infer IR or a zero projection.`
      : 'No injury designation was supplied. Do not infer IR or a zero projection.'};
}

function projectionStatusBadge(player) {
  const status = projectionStatus(player);
  const badge = node('small', status.label, `projection-status ${status.kind}`);
  badge.title = missingProjectionText(player);
  return badge;
}

function missingProjectionText(player) {
  const info = player.projectionInfo || {};
  const status = projectionStatus(player);
  const fallback = info.fallbackStatus === 'request-failed'
    ? 'Alternate ESPN lookup failed.' : 'No populated same-week fallback found.';
  const provenance = info.statusFetchedAt
    ? `Status checked: ${snapshotFreshness(info.statusFetchedAt).message}.`
    : 'Status check time unavailable; this is snapshot data, not a live confirmation.';
  return `${info.reason || 'Projection unavailable'}. ${status.label}. ${status.explanation} ${fallback} ${provenance}`;
}
