// Latest owner-approved format: all eight standings seeds, no byes or reseeding.
// The ESPN export configured zero playoff teams, so it is not the pairing source.
function teamAtSeed(seed) {
  return league.teams.find(team => team.seed === seed)?.id ?? null;
}

function resolvedWinner(week, ids) {
  if (ids.some(id => id == null)) return null;
  const data = scores.weeks[week];
  const teams = ids.map(id => data.teams.find(team => team.id === id));
  if (!data.gamesFinal || teams.some(team => !team || team.missing.length || team.unfilled
      || team.players.some(player => player.status !== 'Final' || !gameEvidenceMatches(player, Number(week)) || !verifiedActual(player)))) return null;
  if (teams[0].total === teams[1].total) return null;
  return teams[0].total > teams[1].total ? teams[0].id : teams[1].id;
}

function playoffRounds() {
  const opening = [[1,8],[4,5],[2,7],[3,6]].map(seeds => seeds.map(teamAtSeed));
  const semiUpper = [resolvedWinner(15, opening[0]), resolvedWinner(15, opening[1])];
  const semiLower = [resolvedWinner(15, opening[2]), resolvedWinner(15, opening[3])];
  return [
    {week: 15, title: 'Quarterfinals', entries: opening.map(ids => ({type: 'match', ids, path: 'Winner advances to Week 16'}))},
    {week: 16, title: 'Semifinals', entries: [
      {type: 'match', ids: semiUpper, path: 'Winners of 1/8 and 4/5'},
      {type: 'match', ids: semiLower, path: 'Winners of 2/7 and 3/6'}
    ]},
    {week: 17, title: 'Championship', entries: [
      {type: 'match', ids: [resolvedWinner(16, semiUpper), resolvedWinner(16, semiLower)], path: 'Semifinal winners'}
    ]}
  ];
}

function isScheduledMatchup(week, ids) {
  if (ids.length !== 2 || ids.some(id => id == null) || ids[0] === ids[1]) return false;
  return playoffRounds().find(round => round.week === Number(week))?.entries.some(entry =>
    entry.ids.every(id => id != null) && ids.every(id => entry.ids.includes(id))) || false;
}
