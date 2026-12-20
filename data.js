// Validate a complete incoming snapshot before replacing the last usable view.
// This checks rendering/data integrity, not scoring or advancement policy.
function validateSnapshot(config, snapshot) {
  const fail = () => { throw new Error('Invalid snapshot format; previous data retained'); };
  const array = Array.isArray;
  const number = Number.isFinite;
  const strings = value => array(value) && value.every(item => typeof item === 'string');
  if (!array(config?.teams) || config.teams.length !== 8 || !array(config.slots) || !config.slots.length) fail();
  const expectedIds = new Set(config.teams.map(team => team.id));
  if (expectedIds.size !== 8 || !config.teams.every(team => number(team.id) && typeof team.name === 'string')) fail();
  const seeds = new Set(config.teams.map(team => team.seed));
  if (seeds.size !== 8 || !config.teams.every(team => Number.isInteger(team.seed) && team.seed >= 1 && team.seed <= 8)) fail();
  if (!snapshot?.weeks) fail();
  for (const week of [15, 16, 17]) {
    const data = snapshot.weeks[week];
    if (!array(data?.teams) || data.teams.length !== expectedIds.size || !array(data.games) || typeof data.gamesFinal !== 'boolean') fail();
    if (new Set(data.teams.map(team => team.id)).size !== expectedIds.size) fail();
    if (!data.games.every(game => typeof game.name === 'string' && typeof game.status === 'string')) fail();
    for (const team of data.teams) {
      if (!expectedIds.has(team.id) || typeof team.name !== 'string' || !number(team.total) || !number(team.seed)
          || !strings(team.missing) || !Number.isInteger(team.unfilled) || !array(team.players)) fail();
      if (team.seed !== config.teams.find(item => item.id === team.id).seed) fail();
      const ids = new Set(team.players.map(player => player.id));
      if (ids.size !== team.players.length) fail();
      for (const player of team.players) {
        if (!number(player.id) || typeof player.fullName !== 'string' || !number(player.points)
            || (player.projectedPoints != null && !number(player.projectedPoints))
            || !['Final', 'Live', 'Not started', 'Needs verification'].includes(player.status)
            || !array(player.breakdown) || !array(player.eligibleSlots)) fail();
        if (!player.breakdown.every(stat => number(stat.value) && number(stat.multiplier) && number(stat.points))) fail();
        const info = player.projectionInfo;
        if (player.projectedPoints != null && (info?.season !== 2026 || info.week !== week)) fail();
        if (player.actualInfo?.verified === true && (player.actualInfo.season !== 2026
            || player.actualInfo.week !== week || !verifiedActual(player))) fail();
        if (info?.statusSources != null && (!array(info.statusSources)
            || !info.statusSources.every(source => typeof source.source === 'string' && typeof source.status === 'string'))) fail();
      }
      const validLineup = lineup => array(lineup) && lineup.every(entry => array(entry)
        && entry.length === 2 && Number.isInteger(entry[0]) && entry[0] >= 0 && entry[0] < config.slots.length
        && ids.has(entry[1])) && new Set(lineup.map(entry => entry[0])).size === lineup.length
        && new Set(lineup.map(entry => entry[1])).size === lineup.length;
      if (!validLineup(team.lineup)) fail();
      if (team.projected && (!number(team.projected.total) || !validLineup(team.projected.lineup))) fail();
      if (team.projectionMissing != null && !strings(team.projectionMissing)) fail();
      if (team.finish != null) {
        const finish = team.finish;
        if (finish.season !== 2026 || finish.week !== week || finish.version !== 1 || typeof finish.available !== 'boolean') fail();
        if (finish.available && (!number(finish.total) || !validLineup(finish.lineup)
            || !array(finish.inputs) || !array(finish.excluded) || !strings(finish.heldActualPlayers)
            || !finish.inputs.every(input => ids.has(input.id) && number(input.mean) && number(input.deviation)
              && input.deviation >= 0 && ['final','live','projected','held'].includes(input.kind))
            || !finish.excluded.every(item => ids.has(item.id) && typeof item.name === 'string' && typeof item.reason === 'string'))) fail();
      }
      const assessment = team.projected;
      if (assessment?.assessmentVersion === 1) {
        if (assessment.week !== week || assessment.season !== 2026
            || assessment.filled !== assessment.lineup.length || assessment.required !== config.slots.length
            || assessment.unfilled !== assessment.required - assessment.filled
            || !['complete', 'conditional', 'unresolved'].includes(assessment.status)
            || !array(assessment.materialMissing) || !array(assessment.irrelevantMissing)) fail();
        for (const missing of assessment.materialMissing) {
          if (!ids.has(missing.playerId) || typeof missing.name !== 'string' || !array(missing.coveredBy)
              || (missing.breakEvenProjection != null && !number(missing.breakEvenProjection))
              || !missing.coveredBy.every(cover => ids.has(cover.playerId) && typeof cover.name === 'string' && number(cover.slotId))) fail();
        }
        if (!assessment.irrelevantMissing.every(missing => ids.has(missing.playerId)
            && typeof missing.name === 'string' && typeof missing.reason === 'string')) fail();
      }
    }
    for (const chance of [...Object.values(data.winChances || {}), ...Object.values(data.scoreAwareChances || {})]) {
      if (chance.excludedPlayers != null && !strings(chance.excludedPlayers)) fail();
      if (chance.conditional === true) {
        const original = chance.modelVersion === 2 && chance.scenario === 'known-players-only' && chance.excludedPlayers?.length > 0;
        const aware = chance.modelVersion === 4 && chance.method === 'score-aware' && chance.scenario === 'verified-scores-and-projections'
          && strings(chance.heldActualPlayers) && strings(chance.unverifiedActualPlayers)
          && number(chance.verifiedActualCount) && chance.verifiedActualCount > 0 && chance.forecastBasis;
        if ((!original && !aware) || !strings(chance.excludedPlayers) || typeof chance.assumption !== 'string' || !chance.assumption.length) fail();
      }
      if (chance.available) {
        const values = Object.values(chance.winPercent || {});
        if (values.length !== 2 || !values.every(value => number(value) && value >= 0 && value <= 100)
            || !number(chance.tiePercent) || chance.tiePercent < 0 || chance.tiePercent > 100
            || Math.abs(values.reduce((sum, value) => sum + value, chance.tiePercent) - 100) > 0.01) fail();
      }
    }
  }
}
