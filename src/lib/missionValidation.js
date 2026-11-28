const topologyKeys = ['employee', 'unknown', 'switch', 'dc1', 'dc2'];
const logLevels = new Set(['INFO', 'WARN', 'CRIT', 'NOISE']);

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isText(value, maxLength) {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= maxLength;
}

function isTopology(value, required = false) {
  if (!isObject(value)) return !required && value === undefined;
  const keys = Object.keys(value);
  return keys.length <= topologyKeys.length &&
    keys.every((key) => topologyKeys.includes(key) && isText(value[key], 180)) &&
    (!required || topologyKeys.every((key) => isText(value[key], 180)));
}

export function getCustomMissionValidationError(mission) {
  if (!isObject(mission) || mission.custom !== true ||
      typeof mission.id !== 'string' || !/^custom-[a-zA-Z0-9-]{1,80}$/.test(mission.id)) {
    return 'Le format de la mission personnalisée est invalide.';
  }
  if (!isText(mission.title, 90) || !isText(mission.category, 60) ||
      !isText(mission.difficulty, 40) || !isText(mission.duration, 40) ||
      !isText(mission.objective, 240) || !isText(mission.situation, 900) ||
      !isText(mission.debrief, 1400)) {
    return 'Le titre, le contexte ou les objectifs de la mission sont invalides.';
  }
  if (!isObject(mission.telemetry) ||
      !Number.isInteger(mission.telemetry.risk) || mission.telemetry.risk < 0 || mission.telemetry.risk > 100 ||
      !Number.isInteger(mission.telemetry.availability) || mission.telemetry.availability < 0 || mission.telemetry.availability > 100 ||
      typeof mission.telemetry.rpoLost !== 'boolean' ||
      !Number.isInteger(mission.vlan) || mission.vlan < 1 || mission.vlan > 4094 ||
      !isTopology(mission.topology, true)) {
    return 'La télémétrie ou la topologie de la mission est invalide.';
  }
  if (!Array.isArray(mission.logs) || mission.logs.length < 1 || mission.logs.length > 10 ||
      mission.logs.some((log) => !isObject(log) ||
        !logLevels.has(log.level) || !isText(log.source, 60) || !isText(log.text, 500))) {
    return 'Les journaux de la mission sont invalides.';
  }
  if (!Array.isArray(mission.hypotheses) || mission.hypotheses.length !== 3 ||
      mission.hypotheses.filter((item) => item?.correct === true).length !== 1 ||
      mission.hypotheses.some((item) => !isObject(item) ||
        !isText(item.id, 80) || !isText(item.label, 150) ||
        !isText(item.detail, 240) || !isText(item.feedback, 500) ||
        typeof item.correct !== 'boolean')) {
    return 'La mission doit proposer exactement trois hypothèses avec une seule réponse de référence.';
  }
  if (!Array.isArray(mission.stages) || mission.stages.length < 1 || mission.stages.length > 4 ||
      mission.stages.some((stage) => !isObject(stage) ||
        !isText(stage.prompt, 300) ||
        !Array.isArray(stage.actions) || stage.actions.length !== 3 ||
        stage.actions.filter((action) => action?.correct === true).length !== 1 ||
        stage.actions.some((action) => !isObject(action) ||
          !isText(action.id, 80) || !isText(action.label, 180) ||
          typeof action.correct !== 'boolean' ||
          !Number.isInteger(action.risk) || action.risk < -60 || action.risk > 60 ||
          !Number.isInteger(action.availability) || action.availability < -60 || action.availability > 60 ||
          (action.rpoLost !== undefined && typeof action.rpoLost !== 'boolean') ||
          (action.vlan !== undefined && (!Number.isInteger(action.vlan) || action.vlan < 1 || action.vlan > 4094)) ||
          !isTopology(action.topology) ||
          !isText(action.log, 500) || !isText(action.consequence, 600)))) {
    return 'Chaque étape doit proposer trois actions, une seule recommandée et des conséquences mesurables.';
  }
  if (!Array.isArray(mission.biases) || mission.biases.length < 1 || mission.biases.length > 5 ||
      mission.biases.some((bias) => !isText(bias, 240))) {
    return 'Les biais pédagogiques de la mission sont invalides.';
  }

  const allIds = [
    ...mission.hypotheses.map((item) => item.id),
    ...mission.stages.flatMap((stage) => stage.actions.map((action) => action.id)),
  ];
  if (new Set(allIds).size !== allIds.length) {
    return 'Les identifiants des choix de la mission doivent être uniques.';
  }
  const expectedPath = [
    mission.hypotheses.find((item) => item.correct).id,
    ...mission.stages.map((stage) => stage.actions.find((action) => action.correct).id),
  ];
  if (!Array.isArray(mission.optimalPath) ||
      mission.optimalPath.length !== expectedPath.length ||
      mission.optimalPath.some((id, index) => id !== expectedPath[index])) {
    return 'Le parcours de référence ne correspond pas aux choix recommandés.';
  }

  return null;
}
