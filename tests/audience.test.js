import assert from 'node:assert/strict';
import test from 'node:test';
import audienceHandler from '../api/audience.js';
import { createCustomMission } from '../src/data/missions.js';

async function request(method, action, sessionId, values = {}, organizerCode = '') {
  let statusCode = 200;
  let body;
  const response = {
    status(code) {
      statusCode = code;
      return this;
    },
    json(value) {
      body = value;
    },
  };
  await audienceHandler({
    method,
    headers: organizerCode ? { 'x-organizer-code': organizerCode } : {},
    query: method === 'GET' ? { sessionId } : {},
    body: { action, sessionId, ...values },
  }, response);
  return { statusCode, body };
}

test('la mission suivante attend que chaque participant se déclare prêt', async () => {
  const previousUrl = process.env.SUPABASE_URL;
  const previousKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const previousCode = process.env.ORGANIZER_CODE;
  delete process.env.SUPABASE_URL;
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  process.env.ORGANIZER_CODE = '123456789';

  try {
    const created = await request('POST', 'create', null, {}, '123456789');
    assert.equal(created.statusCode, 201);
    const sessionId = created.body.session.id;

    for (const [participantId, displayName] of [['alice', 'Alice'], ['bob', 'Bob']]) {
      const joined = await request('POST', 'join', sessionId, { participantId, displayName });
      assert.equal(joined.statusCode, 200);
    }

    const started = await request('POST', 'start', sessionId, {}, '123456789');
    assert.equal(started.body.session.status, 'running');

    for (const participantId of ['alice', 'bob']) {
      const completed = await request('POST', 'complete', sessionId, {
        participantId,
        missionIndex: 0,
        carryover: { risk: 20 },
      });
      assert.equal(completed.statusCode, 200);
    }

    const firstReady = await request('POST', 'ready-next', sessionId, {
      participantId: 'alice',
      missionIndex: 0,
    });
    assert.equal(firstReady.body.allReady, false);
    assert.equal(firstReady.body.session.mission_index, 0);

    const secondReady = await request('POST', 'ready-next', sessionId, {
      participantId: 'bob',
      missionIndex: 0,
    });
    assert.equal(secondReady.body.allReady, true);
    assert.equal(secondReady.body.session.mission_index, 1);
    assert.equal(secondReady.body.session.status, 'running');

    const room = await request('GET', null, sessionId);
    assert.deepEqual(room.body.participants.map((participant) => participant.ready_missions), [[0], [0]]);

    for (const participantId of ['alice', 'bob']) {
      await request('POST', 'complete', sessionId, {
        participantId,
        missionIndex: 1,
        carryover: { risk: 15 },
      });
    }
    await request('POST', 'ready-next', sessionId, { participantId: 'alice', missionIndex: 1 });
    const missionThree = await request('POST', 'ready-next', sessionId, { participantId: 'bob', missionIndex: 1 });
    assert.equal(missionThree.body.session.mission_index, 2);

    for (const participantId of ['alice', 'bob']) {
      await request('POST', 'complete', sessionId, {
        participantId,
        missionIndex: 2,
      });
    }
    const finished = await request('GET', null, sessionId);
    assert.equal(finished.body.session.status, 'completed');
  } finally {
    if (previousUrl === undefined) delete process.env.SUPABASE_URL;
    else process.env.SUPABASE_URL = previousUrl;
    if (previousKey === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    else process.env.SUPABASE_SERVICE_ROLE_KEY = previousKey;
    if (previousCode === undefined) delete process.env.ORGANIZER_CODE;
    else process.env.ORGANIZER_CODE = previousCode;
  }
});

test('les missions personnalisées sont partagées et prolongent le parcours Audience', async () => {
  const previousUrl = process.env.SUPABASE_URL;
  const previousKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const previousCode = process.env.ORGANIZER_CODE;
  delete process.env.SUPABASE_URL;
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  process.env.ORGANIZER_CODE = '123456789';

  try {
    const customMission = createCustomMission({
      title: 'Panne du site distant',
      situation: 'Le site distant ne peut plus authentifier les nouvelles connexions.',
      objective: 'Rétablir les accès sans interrompre les sessions actives.',
    });
    const created = await request('POST', 'create', null, { customMissions: [customMission] }, '123456789');
    assert.equal(created.statusCode, 201);
    const sessionId = created.body.session.id;
    assert.equal(created.body.session.custom_missions.length, 1);

    await request('POST', 'join', sessionId, { participantId: 'custom-user', displayName: 'CustomUser' });
    await request('POST', 'start', sessionId, {}, '123456789');

    for (let missionIndex = 0; missionIndex < 3; missionIndex += 1) {
      await request('POST', 'complete', sessionId, { participantId: 'custom-user', missionIndex });
      const advanced = await request('POST', 'ready-next', sessionId, { participantId: 'custom-user', missionIndex });
      assert.equal(advanced.body.session.mission_index, missionIndex + 1);
    }

    const completed = await request('POST', 'complete', sessionId, {
      participantId: 'custom-user',
      missionIndex: 3,
    });
    assert.equal(completed.statusCode, 200);
    const room = await request('GET', null, sessionId);
    assert.equal(room.body.session.status, 'completed');
    assert.equal(room.body.session.custom_missions[0].id, customMission.id);
  } finally {
    if (previousUrl === undefined) delete process.env.SUPABASE_URL;
    else process.env.SUPABASE_URL = previousUrl;
    if (previousKey === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    else process.env.SUPABASE_SERVICE_ROLE_KEY = previousKey;
    if (previousCode === undefined) delete process.env.ORGANIZER_CODE;
    else process.env.ORGANIZER_CODE = previousCode;
  }
});
