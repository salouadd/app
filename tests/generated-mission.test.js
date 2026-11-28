import assert from 'node:assert/strict';
import test from 'node:test';
import generateMissionHandler from '../api/generate-mission.js';
import { getCustomMissionValidationError } from '../src/lib/missionValidation.js';
import { createCustomMission } from '../src/data/missions.js';

function createResponse() {
  return {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(value) {
      this.body = value;
      return this;
    },
  };
}

function validGeneratedMission() {
  return {
    title: 'Panne contrôlée du service RADIUS',
    category: 'CONTINUITÉ RÉSEAU',
    objective: 'Maintenir les sessions tout en rétablissant l’authentification.',
    situation: 'Le service primaire ne répond plus aux requêtes d’authentification.',
    telemetry: { risk: 45, availability: 80, rpoLost: false },
    vlan: 11,
    topology: {
      employee: 'Sessions actives · VLAN 11',
      unknown: 'Nouveaux accès en attente',
      switch: 'Authentification requise',
      dc1: 'Service primaire indisponible',
      dc2: 'Secours local prêt',
    },
    logs: [
      { level: 'WARN', source: 'radius', text: 'Timeout sur le service primaire.' },
      { level: 'INFO', source: 'icmp', text: 'Le serveur primaire répond au ping.' },
      { level: 'CRIT', source: 'monitor', text: 'Les nouvelles authentifications échouent.' },
    ],
    hypotheses: [
      { label: 'Panne complète du serveur', detail: 'Le ping répond.', correct: false, feedback: 'Le service applicatif reste à vérifier.' },
      { label: 'Saturation du service d’authentification', detail: 'Les requêtes expirent.', correct: true, feedback: 'Les journaux confirment les délais.' },
      { label: 'Perte des sessions actives', detail: 'Les sessions existantes continuent.', correct: false, feedback: 'Les métriques indiquent que les sessions tiennent.' },
    ],
    stages: [
      {
        prompt: 'Quelle mesure maintient les accès de façon contrôlée ?',
        actions: [
          { label: 'Ouvrir tous les ports sans authentification', correct: false, risk: 30, availability: 10, log: 'Accès général ouvert.', consequence: 'Le risque augmente fortement.' },
          { label: 'Préserver les sessions et basculer les nouveaux accès vers le secours', correct: true, risk: -20, availability: 12, log: 'Secours activé après contrôle.', consequence: 'La continuité est maintenue sans ouverture globale.' },
          { label: 'Redémarrer immédiatement tout le réseau', correct: false, risk: 5, availability: -25, rpoLost: true, log: 'Redémarrage global.', consequence: 'Les utilisateurs subissent une interruption évitable.' },
        ],
      },
      {
        prompt: 'Quel contrôle confirme que le service primaire peut reprendre ?',
        actions: [
          { label: 'Basculer immédiatement tous les clients', correct: false, risk: 10, availability: -10, log: 'Retour prématuré déclenché.', consequence: 'La panne peut se reproduire sur les utilisateurs.' },
          { label: 'Effectuer une requête de test puis rétablir progressivement', correct: true, risk: -10, availability: 5, log: 'Test réussi avant retour contrôlé.', consequence: 'La reprise est vérifiée et progressive.' },
          { label: 'Désactiver le secours sans vérifier le primaire', correct: false, risk: 15, availability: -20, log: 'Secours coupé avant contrôle.', consequence: 'Les nouveaux accès restent indisponibles.' },
        ],
      },
    ],
    biases: ['Confondre disponibilité réseau et disponibilité applicative.'],
    debrief: 'Vérifier le service, préserver les sessions puis tester le secours.',
  };
}

test('les missions manuelles existantes restent valides pour le partage Audience', () => {
  const mission = createCustomMission({
    title: 'Panne sur un site',
    situation: 'Des utilisateurs ne peuvent plus se connecter.',
    objective: 'Diagnostiquer et rétablir les accès.',
  });
  assert.equal(getCustomMissionValidationError(mission), null);
});

test('la génération IA refuse les demandes sans code organisateur valide', async () => {
  const previousOrganizerCode = process.env.ORGANIZER_CODE;
  process.env.ORGANIZER_CODE = 'organizer-test-code';
  try {
    const response = createResponse();
    await generateMissionHandler({ method: 'POST', headers: {}, body: {} }, response);
    assert.equal(response.statusCode, 401);
  } finally {
    if (previousOrganizerCode === undefined) delete process.env.ORGANIZER_CODE;
    else process.env.ORGANIZER_CODE = previousOrganizerCode;
  }
});

test('la génération IA transforme et valide une mission jouable sans exposer la clé', async () => {
  const previousOrganizerCode = process.env.ORGANIZER_CODE;
  const previousGroqKey = process.env.GROQ_API_KEY;
  const previousFetch = globalThis.fetch;
  process.env.ORGANIZER_CODE = 'organizer-test-code';
  process.env.GROQ_API_KEY = 'groq-test-key';
  globalThis.fetch = async (url, options) => {
    assert.equal(url, 'https://api.groq.com/openai/v1/chat/completions');
    assert.equal(options.headers.authorization, 'Bearer groq-test-key');
    return {
      ok: true,
      status: 200,
      json: async () => ({ choices: [{ message: { content: JSON.stringify(validGeneratedMission()) } }] }),
    };
  };

  try {
    const response = createResponse();
    await generateMissionHandler({
      method: 'POST',
      headers: { 'x-organizer-code': 'organizer-test-code' },
      body: {
        profile: 'Administrateur réseau débutant',
        needs: 'Apprendre à gérer une panne du service RADIUS.',
        context: '',
        difficulty: 'Débutant',
      },
    }, response);

    assert.equal(response.statusCode, 200);
    assert.equal(response.body.mission.custom, true);
    assert.equal(response.body.mission.stages.length, 2);
    assert.equal(getCustomMissionValidationError(response.body.mission), null);
  } finally {
    if (previousOrganizerCode === undefined) delete process.env.ORGANIZER_CODE;
    else process.env.ORGANIZER_CODE = previousOrganizerCode;
    if (previousGroqKey === undefined) delete process.env.GROQ_API_KEY;
    else process.env.GROQ_API_KEY = previousGroqKey;
    globalThis.fetch = previousFetch;
  }
});

test('la génération IA corrige automatiquement une première réponse invalide', async () => {
  const previousOrganizerCode = process.env.ORGANIZER_CODE;
  const previousGroqKey = process.env.GROQ_API_KEY;
  const previousFetch = globalThis.fetch;
  let requestCount = 0;
  process.env.ORGANIZER_CODE = 'organizer-test-code';
  process.env.GROQ_API_KEY = 'groq-test-key';
  globalThis.fetch = async (url, options) => {
    requestCount += 1;
    const requestBody = JSON.parse(options.body);
    if (requestCount === 1) {
      return {
        ok: true,
        status: 200,
        json: async () => ({ choices: [{ message: { content: JSON.stringify({ title: 'Mission incomplète' }) } }] }),
      };
    }
    assert.equal(requestBody.messages[2].role, 'assistant');
    assert.equal(requestBody.messages[3].role, 'user');
    return {
      ok: true,
      status: 200,
      json: async () => ({ choices: [{ message: { content: JSON.stringify(validGeneratedMission()) } }] }),
    };
  };

  try {
    const response = createResponse();
    await generateMissionHandler({
      method: 'POST',
      headers: { 'x-organizer-code': 'organizer-test-code' },
      body: {
        profile: 'Administrateur réseau débutant',
        needs: 'Apprendre à gérer une panne du service RADIUS.',
        context: '',
        difficulty: 'Débutant',
      },
    }, response);

    assert.equal(requestCount, 2);
    assert.equal(response.statusCode, 200);
    assert.equal(getCustomMissionValidationError(response.body.mission), null);
  } finally {
    if (previousOrganizerCode === undefined) delete process.env.ORGANIZER_CODE;
    else process.env.ORGANIZER_CODE = previousOrganizerCode;
    if (previousGroqKey === undefined) delete process.env.GROQ_API_KEY;
    else process.env.GROQ_API_KEY = previousGroqKey;
    globalThis.fetch = previousFetch;
  }
});
