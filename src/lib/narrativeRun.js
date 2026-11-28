export function createInitialMissionState(mission, previousState = null) {
  if (!previousState) {
    return {
      risk: mission.telemetry.risk,
      availability: mission.telemetry.availability,
      rpoLost: mission.telemetry.rpoLost,
      vlan: mission.vlan,
      topology: { ...mission.topology },
      recoveryUsed: false,
      cumulativeMissteps: 0,
    };
  }

  return {
    risk: previousState.risk ?? mission.telemetry.risk,
    availability: previousState.availability ?? mission.telemetry.availability,
    rpoLost: previousState.rpoLost ?? mission.telemetry.rpoLost,
    vlan: previousState.vlan ?? mission.vlan,
    topology: {
      ...mission.topology,
      ...(previousState.topology || {}),
    },
    recoveryUsed: previousState.recoveryUsed ?? false,
    cumulativeMissteps: previousState.cumulativeMissteps ?? 0,
  };
}

export function applyChoiceState(state, choice) {
  const topologyChanges = choice.topology || (choice.label
    ? { switch: `${choice.correct ? 'Mesure appliquée' : 'Action à surveiller'} · ${choice.label}` }
    : null);
  const nextTopology = topologyChanges
    ? { ...state.topology, ...topologyChanges }
    : state.topology;

  return {
    ...state,
    risk: Math.max(0, Math.min(100, state.risk + (choice.risk || 0))),
    availability: Math.max(0, Math.min(100, state.availability + (choice.availability || 0))),
    rpoLost: state.rpoLost || Boolean(choice.rpoLost),
    vlan: choice.vlan ?? state.vlan,
    topology: nextTopology,
  };
}

export function calculateNarrativeScore(mission, diagnosisHistory, decisions, resolvedSeconds) {
  const diagnosisMatches = diagnosisHistory.filter((entry) => entry.referenceCorrect).length;
  const actionMatches = decisions.filter((entry) => entry.referenceCorrect).length;
  const referenceCount = mission.optimalPath.length;
  const routeScore = referenceCount
    ? Math.round(((diagnosisMatches + actionMatches) / referenceCount) * 100)
    : 100;
  const missteps = diagnosisHistory.filter((entry) => !entry.referenceCorrect).length
    + decisions.filter((entry) => !entry.referenceCorrect).length;
  const recoveryPenalty = decisions.filter((entry) => entry.recovery).length * 5;
  const rtoPenalty = Number.isFinite(resolvedSeconds) && resolvedSeconds >= 60 ? 10 : 0;
  return Math.max(0, Math.min(100, routeScore - missteps * 7 - recoveryPenalty - rtoPenalty));
}
