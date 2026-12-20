// Explain a full legal baseline separately from uncertainty about its players.
function projectionCoverageText(team, compact = false) {
  const count = team.projected?.lineup?.length || 0;
  return compact ? `${count}/${league.slots.length} slots filled`
    : `${count}/${league.slots.length} projected slots filled · whole frozen roster considered`;
}

function projectionWarningText(team) {
  if (!team.projected || team.projected.unfilled) {
    return 'No full projected lineup: eligible replacements with usable weekly projections are missing. Any known subtotal is not a team forecast.';
  }
  return '* Full known-player lineup, conditional on omitted players not contributing. Their projections and week-specific availability remain unknown; they may improve this lineup.';
}

function coverageDetails(team) {
  const assessment = team.projected;
  if (assessment?.assessmentVersion !== 1) return null;
  if (!assessment.materialMissing.length && !assessment.irrelevantMissing.length) return null;
  const details = document.createElement('details');
  details.id = `coverage-details-${team.id}`;
  const summary = node('summary', 'Bench coverage & projection assumptions');
  summary.id = `coverage-toggle-${team.id}`;
  details.append(summary);
  if (assessment.unfilled) details.append(node('p', `Known projected subtotal: ${pointText(assessment.total)}. ${assessment.unfilled} slot(s) remain unfilled; no replacement or zero is invented.`));
  const list = document.createElement('ul');
  for (const missing of assessment.materialMissing) {
    const item = document.createElement('li');
    item.append(node('strong', `${missing.name} — projection unknown`));
    const coverage = missing.coveredBy.map(player => `${names[player.slotId] || player.slotId}: ${player.name}`).join('; ');
    item.append(node('p', coverage ? `Slots currently covered by ${coverage}.` : 'No known projected coverage for this player’s eligible slots.'));
    if (Number.isFinite(missing.breakEvenProjection)) {
      item.append(node('p', `A projection above approximately ${pointText(missing.breakEvenProjection)} could improve the known lineup after re-optimizing all positions and FLEX. This threshold is not a forecast for this player.`));
    }
    const player = team.players.find(p => p.id === missing.playerId);
    item.append(node('p', player?.status === 'Final'
      ? 'The win model uses this player’s verified final actual score; it does not need a missing projection for a finished game.'
      : 'A filled slot does not prove this player is irrelevant or unavailable. Any scenario omitting them is an assumption, not historical IR confirmation.'));
    list.append(item);
  }
  for (const missing of assessment.irrelevantMissing) {
    list.append(node('li', `${missing.name}: ${missing.reason}. No starting-slot impact; this does not claim they were injured or inactive.`));
  }
  details.append(list);
  return details;
}
