import { randomUUID } from 'node:crypto';
import { authorizeOrganizer, getSupabase, sendServerError } from '../lib/supabase.js';
import { getCustomMissionValidationError } from '../src/lib/missionValidation.js';
import { missions as builtInMissions } from '../src/data/missions.js';

const localAudienceSessions = new Map();
const maxCustomMissions = 5;

function getMissionCount(session) {
  return builtInMissions.length + (Array.isArray(session.custom_missions) ? session.custom_missions.length : 0);
}

function validateCustomMissions(value) {
  if (!Array.isArray(value) || value.length > maxCustomMissions) {
    return 'Ajoutez au maximum cinq missions personnalisées au parcours Audience.';
  }
  return value.map(getCustomMissionValidationError).find(Boolean) || null;
}

function getLocalSessionResponse(session) {
  const { participants, ...publicSession } = session;
  return publicSession;
}

function handleLocalAudience(request, response) {
  const getSessionId = () => typeof request.query?.sessionId === 'string'
    ? request.query.sessionId
    : typeof request.body?.sessionId === 'string'
      ? request.body.sessionId
      : null;
  const sessionId = getSessionId();

  if (request.method === 'GET') {
    if (!sessionId) {
      response.status(400).json({ error: 'Identifiant de session audience requis.' });
      return true;
    }
    const session = localAudienceSessions.get(sessionId);
    if (!session) {
      response.status(404).json({ error: 'Session audience introuvable.' });
      return true;
    }
    response.status(200).json({
      session: getLocalSessionResponse(session),
      participants: [...session.participants.values()].map((participant) => ({
        id: participant.id,
        display_name: participant.displayName,
        completed_missions: participant.completedMissions,
        ready_missions: participant.readyMissions,
        carryover: participant.carryover,
        updated_at: participant.updatedAt,
      })),
    });
    return true;
  }

  const action = request.body?.action;
  if (action === 'join') {
    if (!sessionId) {
      response.status(400).json({ error: 'Identifiant de session audience requis.' });
      return true;
    }
    const session = localAudienceSessions.get(sessionId);
    if (!session) {
      response.status(404).json({ error: 'Session audience introuvable.' });
      return true;
    }
    if (session.status !== 'waiting') {
      response.status(409).json({ error: 'Les inscriptions sont fermées : le parcours a déjà commencé.' });
      return true;
    }
    const participantId = typeof request.body?.participantId === 'string'
      ? request.body.participantId
      : randomUUID();
    const displayName = typeof request.body?.displayName === 'string'
      ? request.body.displayName.trim().slice(0, 24)
      : 'Participant';
    if (displayName.length < 3) {
      response.status(400).json({ error: 'Le pseudo doit contenir au moins 3 caractères.' });
      return true;
    }
    const participant = session.participants.get(participantId) || {
      id: participantId,
      displayName,
      completedMissions: [],
      readyMissions: [],
      carryover: null,
      updatedAt: new Date().toISOString(),
    };
    participant.displayName = displayName;
    participant.updatedAt = new Date().toISOString();
    session.participants.set(participantId, participant);
    response.status(200).json({ participant: { id: participant.id, display_name: participant.displayName } });
    return true;
  }

  if (action === 'complete') {
    if (!sessionId || typeof request.body?.participantId !== 'string') {
      response.status(400).json({ error: 'Session ou participant invalide.' });
      return true;
    }
    const session = localAudienceSessions.get(sessionId);
    const participant = session?.participants.get(request.body.participantId);
    if (!session || !participant) {
      response.status(404).json({ error: 'Participant introuvable.' });
      return true;
    }
    const missionIndex = Number(request.body?.missionIndex);
    if (!Number.isInteger(missionIndex) || missionIndex < 0 || missionIndex >= getMissionCount(session)) {
      response.status(400).json({ error: 'Mission invalide.' });
      return true;
    }
    if (session.status !== 'running' || session.mission_index !== missionIndex) {
      response.status(409).json({ error: 'La mission envoyée ne correspond pas à la session active.' });
      return true;
    }
    participant.completedMissions = [...new Set([...participant.completedMissions, missionIndex])];
    participant.carryover = request.body?.carryover || participant.carryover;
    participant.updatedAt = new Date().toISOString();
    if (missionIndex === getMissionCount(session) - 1 &&
        [...session.participants.values()].every((item) => item.completedMissions.includes(missionIndex))) {
      session.status = 'completed';
    }
    response.status(200).json({ completedMissions: participant.completedMissions });
    return true;
  }

  if (action === 'ready-next') {
    const participantId = request.body?.participantId;
    const missionIndex = Number(request.body?.missionIndex);
    const session = sessionId ? localAudienceSessions.get(sessionId) : null;
    const participant = session?.participants.get(participantId);
    if (!session || !participant) {
      response.status(404).json({ error: 'Session ou participant introuvable.' });
      return true;
    }
    if (session.status !== 'running' || missionIndex !== session.mission_index ||
        missionIndex < 0 || missionIndex >= getMissionCount(session) - 1) {
      response.status(409).json({ error: 'Cette mission ne peut pas encore être quittée.' });
      return true;
    }
    if (!participant.completedMissions.includes(missionIndex)) {
      response.status(409).json({ error: 'Terminez la mission avant de vous déclarer prêt pour la suivante.' });
      return true;
    }
    participant.readyMissions = [...new Set([...participant.readyMissions, missionIndex])];
    participant.updatedAt = new Date().toISOString();
    const participants = [...session.participants.values()];
    const allReady = participants.length > 0 && participants.every((item) => item.readyMissions.includes(missionIndex));
    if (allReady) {
      session.mission_index = missionIndex + 1;
      session.mission_started_at = new Date().toISOString();
    }
    response.status(200).json({
      ready: true,
      allReady,
      session: getLocalSessionResponse(session),
    });
    return true;
  }

  if (!authorizeOrganizer(request, response)) return true;

  if (action === 'create') {
    const customMissions = request.body?.customMissions ?? [];
    const validationError = validateCustomMissions(customMissions);
    if (validationError) {
      response.status(400).json({ error: validationError });
      return true;
    }
    const id = randomUUID();
    const session = {
      id,
      status: 'waiting',
      mission_index: 0,
      custom_missions: customMissions,
      mission_started_at: null,
      created_at: new Date().toISOString(),
      participants: new Map(),
    };
    localAudienceSessions.set(id, session);
    response.status(201).json({ session: { ...session, participants: undefined } });
    return true;
  }

  if (action === 'start') {
    const session = sessionId ? localAudienceSessions.get(sessionId) : null;
    if (!session) {
      response.status(404).json({ error: 'Session audience introuvable.' });
      return true;
    }
    if (session.status !== 'waiting') {
      response.status(409).json({ error: 'La session audience n’est plus en attente.' });
      return true;
    }
    if (session.participants.size === 0) {
      response.status(409).json({ error: 'Aucun participant n’a encore rejoint la salle d’attente.' });
      return true;
    }
    session.status = 'running';
    session.mission_index = 0;
    session.mission_started_at = new Date().toISOString();
    response.status(200).json({ session: { ...session, participants: undefined } });
    return true;
  }

  if (action === 'next') {
    const session = sessionId ? localAudienceSessions.get(sessionId) : null;
    if (!session) {
      response.status(404).json({ error: 'Session audience introuvable.' });
      return true;
    }
    const pending = [...session.participants.values()].filter((participant) =>
      !participant.completedMissions.includes(session.mission_index));
    if (pending.length > 0) {
      response.status(409).json({
        error: `${pending.length} participant(s) n’ont pas encore terminé cette mission.`,
        pendingCount: pending.length,
      });
      return true;
    }
    if (session.mission_index + 1 >= getMissionCount(session)) {
      session.status = 'completed';
      response.status(200).json({ session: { ...session, participants: undefined } });
      return true;
    }
    session.mission_index += 1;
    session.mission_started_at = new Date().toISOString();
    response.status(200).json({ session: { ...session, participants: undefined } });
    return true;
  }

  response.status(400).json({ error: 'Action audience inconnue.' });
  return true;
}

export default async function handler(request, response) {
  if (!['GET', 'POST'].includes(request.method)) {
    response.status(405).json({ error: 'Méthode non autorisée.' });
    return;
  }

  const isLocalWithoutSupabase = !process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (isLocalWithoutSupabase) {
    handleLocalAudience(request, response);
    return;
  }

  try {
    const database = getSupabase();
    const sessionId = typeof request.query?.sessionId === 'string'
      ? request.query.sessionId
      : typeof request.body?.sessionId === 'string'
        ? request.body.sessionId
        : null;

    if (request.method === 'GET') {
      if (!sessionId) {
        response.status(400).json({ error: 'Identifiant de session audience requis.' });
        return;
      }
      const { data: session, error: sessionError } = await database
        .from('audience_sessions')
        .select('id, status, mission_index, custom_missions, mission_started_at, created_at')
        .eq('id', sessionId)
        .maybeSingle();
      if (sessionError) throw sessionError;
      if (!session) {
        response.status(404).json({ error: 'Session audience introuvable.' });
        return;
      }
      const { data: participants, error: participantsError } = await database
        .from('audience_participants')
        .select('id, display_name, completed_missions, ready_missions, carryover, updated_at')
        .eq('session_id', sessionId)
        .order('updated_at', { ascending: true });
      if (participantsError) throw participantsError;
      response.status(200).json({ session, participants });
      return;
    }

    const action = request.body?.action;

    if (action === 'join') {
      if (!sessionId) {
        response.status(400).json({ error: 'Identifiant de session audience requis.' });
        return;
      }
      const displayName = typeof request.body?.displayName === 'string'
        ? request.body.displayName.trim().slice(0, 24)
        : 'Participant';
      const participantId = typeof request.body?.participantId === 'string'
        ? request.body.participantId
        : randomUUID();
      const { data: session, error: sessionError } = await database
        .from('audience_sessions')
        .select('id, status')
        .eq('id', sessionId)
        .maybeSingle();
      if (sessionError) throw sessionError;
      if (!session) {
        response.status(404).json({ error: 'Session audience introuvable.' });
        return;
      }
      const { data: existing, error: existingError } = await database
        .from('audience_participants')
        .select('id, display_name')
        .eq('id', participantId)
        .eq('session_id', sessionId)
        .maybeSingle();
      if (existingError) throw existingError;
      if (existing) {
        response.status(200).json({ participant: existing });
        return;
      }
      if (session.status !== 'waiting') {
        response.status(409).json({ error: 'Les inscriptions sont fermées : le parcours a déjà commencé.' });
        return;
      }
      const { data: participant, error } = await database
        .from('audience_participants')
        .upsert({
          id: participantId,
          session_id: sessionId,
          display_name: displayName,
          completed_missions: [],
          ready_missions: [],
          carryover: null,
        }, { onConflict: 'id' })
        .select('id, display_name')
        .single();
      if (error) throw error;
      response.status(200).json({ participant });
      return;
    }

    if (action === 'complete') {
      if (!sessionId || typeof request.body?.participantId !== 'string') {
        response.status(400).json({ error: 'Session ou participant invalide.' });
        return;
      }
      const missionIndex = Number(request.body?.missionIndex);
      if (!Number.isInteger(missionIndex) || missionIndex < 0) {
        response.status(400).json({ error: 'Mission invalide.' });
        return;
      }
      const { data: session, error: sessionError } = await database
        .from('audience_sessions')
        .select('id, status, mission_index, custom_missions')
        .eq('id', sessionId)
        .maybeSingle();
      if (sessionError) throw sessionError;
      if (!session || session.status !== 'running' || session.mission_index !== missionIndex ||
          missionIndex >= getMissionCount(session)) {
        response.status(409).json({ error: 'La mission envoyée ne correspond pas à la session active.' });
        return;
      }
      const { data: participant, error: participantError } = await database
        .from('audience_participants')
        .select('id, completed_missions, carryover')
        .eq('id', request.body.participantId)
        .eq('session_id', sessionId)
        .maybeSingle();
      if (participantError) throw participantError;
      if (!participant) {
        response.status(404).json({ error: 'Participant introuvable.' });
        return;
      }
      const completed = Array.isArray(participant.completed_missions)
        ? participant.completed_missions
        : [];
      const completedMissions = [...new Set([...completed, missionIndex])];
      const { error } = await database
        .from('audience_participants')
        .update({
          completed_missions: completedMissions,
          carryover: request.body?.carryover || participant.carryover,
          updated_at: new Date().toISOString(),
        })
        .eq('id', participant.id)
        .eq('session_id', sessionId);
      if (error) throw error;
      if (missionIndex === getMissionCount(session) - 1) {
        const { data: participants, error: participantsError } = await database
          .from('audience_participants')
          .select('completed_missions')
          .eq('session_id', sessionId);
        if (participantsError) throw participantsError;
        const allCompleted = participants.length > 0 && participants.every((item) =>
          Array.isArray(item.completed_missions) && item.completed_missions.includes(missionIndex));
        if (allCompleted) {
          const { error: sessionUpdateError } = await database
            .from('audience_sessions')
            .update({ status: 'completed' })
            .eq('id', sessionId)
            .eq('status', 'running');
          if (sessionUpdateError) throw sessionUpdateError;
        }
      }
      response.status(200).json({ completedMissions });
      return;
    }

    if (action === 'ready-next') {
      if (!sessionId || typeof request.body?.participantId !== 'string') {
        response.status(400).json({ error: 'Session ou participant invalide.' });
        return;
      }
      const missionIndex = Number(request.body?.missionIndex);
      if (!Number.isInteger(missionIndex) || missionIndex < 0) {
        response.status(400).json({ error: 'Mission invalide.' });
        return;
      }
      const { data: session, error: sessionError } = await database
        .from('audience_sessions')
        .select('id, status, mission_index, custom_missions, mission_started_at, created_at')
        .eq('id', sessionId)
        .maybeSingle();
      if (sessionError) throw sessionError;
      if (!session || session.status !== 'running' || session.mission_index !== missionIndex ||
          missionIndex >= getMissionCount(session) - 1) {
        response.status(409).json({ error: 'La session a déjà changé de mission ou n’est pas en cours.' });
        return;
      }
      const { data: participant, error: participantError } = await database
        .from('audience_participants')
        .select('id, completed_missions, ready_missions')
        .eq('id', request.body.participantId)
        .eq('session_id', sessionId)
        .maybeSingle();
      if (participantError) throw participantError;
      if (!participant) {
        response.status(404).json({ error: 'Participant introuvable.' });
        return;
      }
      const completed = Array.isArray(participant.completed_missions) ? participant.completed_missions : [];
      if (!completed.includes(missionIndex)) {
        response.status(409).json({ error: 'Terminez la mission avant de vous déclarer prêt pour la suivante.' });
        return;
      }
      const ready = Array.isArray(participant.ready_missions) ? participant.ready_missions : [];
      const readyMissions = [...new Set([...ready, missionIndex])];
      const { error: readyError } = await database
        .from('audience_participants')
        .update({ ready_missions: readyMissions, updated_at: new Date().toISOString() })
        .eq('id', participant.id)
        .eq('session_id', sessionId);
      if (readyError) throw readyError;

      const { data: participants, error: participantsError } = await database
        .from('audience_participants')
        .select('ready_missions')
        .eq('session_id', sessionId);
      if (participantsError) throw participantsError;
      const allReady = participants.length > 0 && participants.every((item) =>
        Array.isArray(item.ready_missions) && item.ready_missions.includes(missionIndex));
      let updatedSession = session;
      if (allReady) {
        const { data: advancedSession, error: advanceError } = await database
          .from('audience_sessions')
          .update({
            mission_index: missionIndex + 1,
            mission_started_at: new Date().toISOString(),
          })
          .eq('id', sessionId)
          .eq('status', 'running')
          .eq('mission_index', missionIndex)
          .select('id, status, mission_index, custom_missions, mission_started_at, created_at')
          .maybeSingle();
        if (advanceError) throw advanceError;
        if (advancedSession) {
          updatedSession = advancedSession;
        } else {
          const { data: currentSession, error: currentSessionError } = await database
            .from('audience_sessions')
            .select('id, status, mission_index, custom_missions, mission_started_at, created_at')
            .eq('id', sessionId)
            .maybeSingle();
          if (currentSessionError) throw currentSessionError;
          if (currentSession) updatedSession = currentSession;
        }
      }
      response.status(200).json({ ready: true, allReady, session: updatedSession });
      return;
    }

    if (!authorizeOrganizer(request, response)) return;

    if (action === 'create') {
      const customMissions = request.body?.customMissions ?? [];
      const validationError = validateCustomMissions(customMissions);
      if (validationError) {
        response.status(400).json({ error: validationError });
        return;
      }
      const { data: session, error } = await database
        .from('audience_sessions')
        .insert({
          status: 'waiting',
          mission_index: 0,
          custom_missions: customMissions,
          mission_started_at: null,
        })
        .select('id, status, mission_index, custom_missions, mission_started_at, created_at')
        .single();
      if (error) throw error;
      response.status(201).json({ session });
      return;
    }

    if (action === 'start') {
      if (!sessionId) {
        response.status(400).json({ error: 'Identifiant de session audience requis.' });
        return;
      }
      const { data: session, error: sessionError } = await database
        .from('audience_sessions')
        .select('id, status, mission_index, custom_missions')
        .eq('id', sessionId)
        .maybeSingle();
      if (sessionError) throw sessionError;
      if (!session) {
        response.status(404).json({ error: 'Session audience introuvable.' });
        return;
      }
      if (session.status !== 'waiting') {
        response.status(409).json({ error: 'La session audience n’est plus en attente.' });
        return;
      }
      const { data: participants, error: participantsError } = await database
        .from('audience_participants')
        .select('id')
        .eq('session_id', sessionId);
      if (participantsError) throw participantsError;
      if (participants.length === 0) {
        response.status(409).json({ error: 'Aucun participant n’a encore rejoint la salle d’attente.' });
        return;
      }
      const { data: updated, error } = await database
        .from('audience_sessions')
        .update({
          status: 'running',
          mission_index: 0,
          mission_started_at: new Date().toISOString(),
        })
        .eq('id', sessionId)
        .select('id, status, mission_index, mission_started_at, created_at')
        .single();
      if (error) throw error;
      response.status(200).json({ session: updated });
      return;
    }

    if (action === 'next') {
      if (!sessionId) {
        response.status(400).json({ error: 'Identifiant de session audience requis.' });
        return;
      }
      const { data: session, error: sessionError } = await database
        .from('audience_sessions')
        .select('id, status, mission_index, custom_missions')
        .eq('id', sessionId)
        .maybeSingle();
      if (sessionError) throw sessionError;
      if (!session) {
        response.status(404).json({ error: 'Session audience introuvable.' });
        return;
      }
      const { data: participants, error: participantsError } = await database
        .from('audience_participants')
        .select('id, completed_missions')
        .eq('session_id', sessionId);
      if (participantsError) throw participantsError;
      if (participants.length > 0) {
        const pending = participants.filter((participant) =>
          !Array.isArray(participant.completed_missions) ||
          !participant.completed_missions.includes(session.mission_index));
        if (pending.length > 0) {
          response.status(409).json({
            error: `${pending.length} participant(s) n’ont pas encore terminé cette mission.`,
            pendingCount: pending.length,
          });
          return;
        }
      }
      const nextIndex = session.mission_index + 1;
      if (nextIndex >= getMissionCount(session)) {
        const { error } = await database
          .from('audience_sessions')
          .update({ status: 'completed' })
          .eq('id', sessionId);
        if (error) throw error;
        response.status(200).json({ session: { ...session, status: 'completed', mission_index: session.mission_index } });
        return;
      }
      const { data: updated, error } = await database
        .from('audience_sessions')
        .update({
          mission_index: nextIndex,
          mission_started_at: new Date().toISOString(),
        })
        .eq('id', sessionId)
        .select('id, status, mission_index, custom_missions, mission_started_at, created_at')
        .single();
      if (error) throw error;
      response.status(200).json({ session: updated });
      return;
    }

    response.status(400).json({ error: 'Action audience inconnue.' });
  } catch (error) {
    sendServerError(response, 'Échec de l’API audience.', error);
  }
}
