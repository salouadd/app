import assert from 'node:assert/strict';
import test from 'node:test';
import { createCustomMission, missions } from '../src/data/missions.js';
import { applyChoiceState, createInitialMissionState } from '../src/lib/narrativeRun.js';

test('chaque mission dispose de trois hypothèses crédibles avec une cause racine unique', () => {
  assert.equal(missions.length, 3);

  for (const mission of missions) {
    assert.equal(mission.hypotheses.length, 3, mission.id);
    assert.equal(mission.hypotheses.filter((hypothesis) => hypothesis.correct).length, 1, mission.id);
    assert.equal(mission.optimalPath[0], mission.hypotheses.find((hypothesis) => hypothesis.correct).id);
  }
});

test('le chemin optimal traverse une action de résolution correcte par étape', () => {
  for (const mission of missions) {
    const optimalActions = mission.stages.map((stage) => stage.actions.find((action) => action.correct));

    assert.equal(optimalActions.every(Boolean), true, mission.id);
    assert.deepEqual(mission.optimalPath.slice(1), optimalActions.map((action) => action.id), mission.id);
    assert.equal(mission.stages.every((stage) => stage.actions.filter((action) => action.correct).length === 1), true, mission.id);
  }
});

test('une mission personnalisée est jouable et exige les trois champs', () => {
  const mission = createCustomMission({
    title: 'Panne du site distant',
    situation: 'La liaison réseau est intermittente.',
    objective: 'Confirmer la cause et restaurer le service.',
  });

  assert.equal(mission.custom, true);
  assert.equal(mission.hypotheses.find((hypothesis) => hypothesis.correct).id, mission.optimalPath[0]);
  assert.equal(mission.stages[0].actions.find((action) => action.correct).id, mission.optimalPath[1]);
  assert.throws(() => createCustomMission({ title: '', situation: '', objective: '' }), /Renseignez/);
});

test('chaque choix applique une conséquence et le risque reste borné', () => {
  const mission = missions[0];
  const state = createInitialMissionState(mission);
  const worse = applyChoiceState(state, { risk: 18, availability: -12, vlan: 666 });

  assert.equal(worse.risk, 94);
  assert.equal(worse.availability, 88);
  assert.equal(worse.vlan, 666);

  const bounded = applyChoiceState(worse, { risk: 100, availability: -100 });
  assert.equal(bounded.risk, 100);
  assert.equal(bounded.availability, 0);
});

test('un choix sans mise à jour réseau explicite apparaît tout de même dans la topologie', () => {
  const state = createInitialMissionState(missions[0]);
  const next = applyChoiceState(state, {
    label: 'Redémarrer DHCP et renouveler le bail',
    correct: false,
    risk: 2,
  });

  assert.match(next.topology.switch, /Action à surveiller · Redémarrer DHCP/);
  assert.equal(state.topology.switch, 'Apprentissage MAC seul');
});

test('les conséquences sont reportées intégralement à la mission suivante', () => {
  const first = missions[0];
  const second = missions[1];
  const state = createInitialMissionState(first);
  const changed = applyChoiceState(state, { risk: 20, availability: -15, rpoLost: true, vlan: 99 });
  const nextState = createInitialMissionState(second, changed);

  assert.equal(nextState.risk, changed.risk);
  assert.equal(nextState.availability, changed.availability);
  assert.equal(nextState.rpoLost, true);
  assert.equal(nextState.vlan, 99);
});
