import { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import DebriefReport from './components/DebriefReport.jsx';
import WarRoom from './components/WarRoom.jsx';
import { createCustomMission, missions as builtInMissions } from './data/missions.js';

const STORAGE_KEYS = {
  customMissions: 'netresilience.customMissions.v1',
  scores: 'netresilience.scores.v1',
};

function readStorage(key, fallback) {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch (error) {
    console.error(`Impossible de lire la clé ${key} du stockage local.`, error);
    return fallback;
  }
}

function Mark() {
  return <span className="brand-mark" aria-hidden="true"><i /><i /><i /><i /></span>;
}

function MissionCard({ mission, index, history, onStart }) {
  const best = history.filter((record) => record.missionId === mission.id).reduce((max, record) => Math.max(max, record.score), 0);
  return (
    <article className="mission-card">
      <div className="mission-card-top"><span className="mission-category"><i />{mission.category}</span><span className="mission-number">{String(index + 1).padStart(2, '0')}</span></div>
      <h3>{mission.title}</h3>
      <p className="mission-summary">{mission.situation}</p>
      <div className="mission-objective"><span>OBJECTIF DE MISSION</span><p>{mission.objective}</p></div>
      <div className="mission-card-bottom">
        <div><span>{mission.difficulty}</span><span>{mission.duration}</span>{best > 0 && <span className="best-score">RECORD {best}%</span>}</div>
        <button type="button" className="launch-link" onClick={() => onStart(mission)}>Ouvrir la mission <span>→</span></button>
      </div>
    </article>
  );
}

function AudienceModal({ missions, customMissions = [], onClose, onLaunch }) {
  const [qrData, setQrData] = useState('');
  const [linkStatus, setLinkStatus] = useState('');
  const [organizerCode, setOrganizerCode] = useState(
    window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1'
      ? '123456789'
      : '',
  );
  const [sessionId, setSessionId] = useState('');
  const [isCreating, setIsCreating] = useState(false);
  const [sessionError, setSessionError] = useState('');
  const [participants, setParticipants] = useState([]);
  const [isStarting, setIsStarting] = useState(false);
  const [selectedCustomMissionIds, setSelectedCustomMissionIds] = useState([]);
  const selected = missions.find((mission) => mission.id === builtInMissions[0].id) || missions[0];
  const selectedCustomMissions = customMissions.filter((mission) => selectedCustomMissionIds.includes(mission.id));
  const shareUrl = useMemo(() => {
    const url = new URL(window.location.href);
    url.search = '';
    url.hash = '';
    if (selected) url.searchParams.set('mission', selected.id);
    if (sessionId) url.searchParams.set('audienceSession', sessionId);
    return url.toString();
  }, [selected, sessionId]);

  useEffect(() => {
    let active = true;
    QRCode.toDataURL(shareUrl, {
      errorCorrectionLevel: 'M',
      margin: 2,
      width: 240,
      color: { dark: '#e2e8f0', light: '#111827' },
    }).then((dataUrl) => {
      if (active) setQrData(dataUrl);
    }).catch((error) => {
      console.error('Impossible de générer le QR code de la mission.', error);
      if (active) setLinkStatus('QR indisponible — le lien reste copiable.');
    });
    return () => { active = false; };
  }, [shareUrl]);

  useEffect(() => {
    if (!sessionId) return undefined;
    let active = true;
    async function refreshParticipants() {
      try {
        const response = await fetch(`/api/audience?sessionId=${encodeURIComponent(sessionId)}`);
        const body = await response.json();
        if (response.ok && active) setParticipants(body.participants || []);
      } catch (error) {
        console.error('Impossible de rafraîchir les participants audience.', error);
      }
    }
    refreshParticipants();
    const timer = window.setInterval(refreshParticipants, 2000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [sessionId]);

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setLinkStatus('Lien copié.');
    } catch (error) {
      console.error('Impossible de copier le lien de la mission.', error);
      setLinkStatus('Copie indisponible dans ce navigateur. Sélectionnez le lien manuellement.');
    }
  }

  async function createAudienceSession() {
    setIsCreating(true);
    setSessionError('');
    try {
      const response = await fetch('/api/audience', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-organizer-code': organizerCode,
        },
        body: JSON.stringify({ action: 'create', customMissions: selectedCustomMissions }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || 'Impossible de créer la session audience.');
      setSessionId(body.session.id);
      setLinkStatus('Salle d’attente créée. Les participants peuvent maintenant saisir leur pseudo.');
    } catch (error) {
      setSessionError(error.message);
    } finally {
      setIsCreating(false);
    }
  }

  async function startAudience() {
    if (!sessionId) return;
    setIsStarting(true);
    setSessionError('');
    try {
      const response = await fetch('/api/audience', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-organizer-code': organizerCode,
        },
        body: JSON.stringify({ action: 'start', sessionId }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || 'Impossible de démarrer le parcours.');
      onLaunch(builtInMissions[0], sessionId, organizerCode, selectedCustomMissions);
    } catch (error) {
      setSessionError(error.message);
    } finally {
      setIsStarting(false);
    }
  }

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section className="audience-modal" role="dialog" aria-modal="true" aria-labelledby="audience-title">
        <button type="button" className="modal-close" onClick={onClose} aria-label="Fermer">×</button>
        <div className="audience-modal-head"><span className="section-kicker">PARTAGE POUR LA SALLE</span><h2 id="audience-title">Mode Audience <span>/ QR</span></h2><p>Le parcours commence automatiquement par la première mission : {selected.title}.</p></div>
        <label className="field-label" htmlFor="audience-organizer-code">CODE ORGANISATEUR PRIVÉ</label>
        <input
          id="audience-organizer-code"
          type="password"
          value={organizerCode}
          onChange={(event) => setOrganizerCode(event.target.value)}
          placeholder="Code configuré dans Vercel"
          autoComplete="current-password"
        />
        {customMissions.length > 0 && (
          <fieldset className="audience-custom-missions">
            <legend>MISSIONS PERSONNALISÉES À AJOUTER APRÈS LE PARCOURS PRINCIPAL</legend>
            <p>Les trois missions de base restent en premier. Sélectionne jusqu’à cinq missions supplémentaires avant de créer la salle.</p>
            {customMissions.map((mission) => (
              <label key={mission.id}>
                <input
                  type="checkbox"
                  checked={selectedCustomMissionIds.includes(mission.id)}
                  disabled={Boolean(sessionId)}
                  onChange={(event) => {
                    if (event.target.checked && selectedCustomMissionIds.length >= 5) {
                      setSessionError('Une salle Audience peut contenir au maximum cinq missions supplémentaires.');
                      return;
                    }
                    setSessionError('');
                    setSelectedCustomMissionIds((current) => event.target.checked
                      ? [...current, mission.id]
                      : current.filter((id) => id !== mission.id));
                  }}
                />
                <span><strong>{mission.title}</strong><small>{mission.difficulty} · {mission.stages.length} étape(s)</small></span>
              </label>
            ))}
          </fieldset>
        )}
        {sessionError && <p className="form-error" role="alert">{sessionError}</p>}
        <div className="audience-share">
          <div className="qr-frame">{qrData ? <img src={qrData} alt={`QR code pour ${selected?.title}`} /> : <span>Génération du QR…</span>}</div>
          <div className="audience-link-area">
            <span className="section-kicker">LIEN DE SESSION</span>
            <a className="share-url" href={shareUrl}>{shareUrl}</a>
            <small>Après déploiement, ce lien utilisera le domaine Vercel de votre application.</small>
            <button type="button" className="secondary-button copy-button" onClick={copyLink}>Copier le lien</button>
            {linkStatus && <span className="copy-status" role="status">{linkStatus}</span>}
          </div>
        </div>
        {sessionId && (
          <div className="audience-participants">
            <span className="section-kicker">PARTICIPANTS INSCRITS · {participants.length}</span>
            {participants.length === 0
              ? <p>En attente des pseudos des participants.</p>
              : <ul>{participants.map((participant) => <li key={participant.id}>{participant.display_name}</li>)}</ul>}
          </div>
        )}
        <div className="audience-modal-footer">
          <span>{sessionId ? 'SALLE D’ATTENTE · LA MISSION ATTEND VOTRE DÉPART' : 'CRÉEZ D’ABORD LA SALLE D’ATTENTE'}</span>
          {sessionId
            ? <button type="button" className="primary-button" disabled={isStarting || participants.length === 0} onClick={startAudience}>{isStarting ? 'Démarrage…' : `Démarrer : ${selected.title}`} <span>→</span></button>
            : <button type="button" className="primary-button" disabled={!organizerCode || isCreating} onClick={createAudienceSession}>{isCreating ? 'Création…' : 'Créer la salle d’attente'} <span>→</span></button>}
        </div>
      </section>
    </div>
  );
}

function CustomMissionForm({ onSave, onCancel }) {
  const [form, setForm] = useState({ title: '', situation: '', objective: '' });
  const [brief, setBrief] = useState({
    profile: '',
    needs: '',
    context: '',
    difficulty: 'Intermédiaire',
  });
  const [organizerCode, setOrganizerCode] = useState(
    window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1'
      ? '123456789'
      : '',
  );
  const [generatedMission, setGeneratedMission] = useState(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [error, setError] = useState('');

  async function generateMission() {
    setIsGenerating(true);
    setError('');
    setGeneratedMission(null);
    try {
      const response = await fetch('/api/generate-mission', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-organizer-code': organizerCode,
        },
        body: JSON.stringify(brief),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || 'Impossible de générer la mission.');
      setGeneratedMission(body.mission);
    } catch (generationError) {
      setError(generationError.message || 'Impossible de contacter le service IA.');
    } finally {
      setIsGenerating(false);
    }
  }

  function submitManualMission(event) {
    event.preventDefault();
    try {
      onSave(createCustomMission(form));
      setError('');
    } catch (validationError) {
      setError(validationError.message);
    }
  }

  return (
    <section className="custom-mission-form">
      <div className="custom-mission-form-head"><span className="section-kicker">CRÉATEUR DE MISSIONS</span><h3>Adapter un exercice aux besoins du groupe</h3><p>Décris le profil et les compétences à travailler. L’IA prépare une mission jouable à vérifier avant de l’ajouter. N’entre aucun secret ni donnée réelle.</p></div>
      <div className="ai-mission-fields">
        <label>Profil ou rôle<input maxLength="120" value={brief.profile} onChange={(event) => setBrief({ ...brief, profile: event.target.value })} placeholder="Ex. technicien réseau débutant" /></label>
        <label>Difficulté
          <select value={brief.difficulty} onChange={(event) => setBrief({ ...brief, difficulty: event.target.value })}>
            {['Débutant', 'Intermédiaire', 'Avancé', 'Expert'].map((level) => <option key={level}>{level}</option>)}
          </select>
        </label>
        <label className="ai-mission-wide">Besoin d’apprentissage<textarea maxLength={700} rows={3} value={brief.needs} onChange={(event) => setBrief({ ...brief, needs: event.target.value })} placeholder="Ex. apprendre à diagnostiquer une panne RADIUS sans interrompre les sessions actives" /></label>
        <label className="ai-mission-wide">Contexte et contraintes facultatifs<textarea maxLength={700} rows={2} value={brief.context} onChange={(event) => setBrief({ ...brief, context: event.target.value })} placeholder="Ex. réseau multi-sites, fenêtre de maintenance courte, équipe de deux personnes" /></label>
        <label className="ai-mission-wide">Code organisateur privé<input type="password" autoComplete="current-password" maxLength={120} value={organizerCode} onChange={(event) => setOrganizerCode(event.target.value)} placeholder="Code ORGANIZER_CODE configuré dans Vercel" /></label>
      </div>
      <div className="custom-form-actions">
        <button type="button" className="secondary-button" onClick={onCancel}>Annuler</button>
        <button type="button" className="primary-button" disabled={isGenerating || !organizerCode || brief.profile.trim().length < 2 || brief.needs.trim().length < 10} onClick={generateMission}>
          {isGenerating ? 'Génération en cours…' : generatedMission ? 'Générer une autre proposition' : 'Générer avec l’IA'}
        </button>
      </div>
      {error && <p className="form-error" role="alert">{error}</p>}
      {generatedMission && (
        <article className="ai-mission-preview">
          <div className="ai-mission-preview-head"><span className="section-kicker">APERÇU · {generatedMission.difficulty}</span><h4>{generatedMission.title}</h4></div>
          <p>{generatedMission.situation}</p>
          <p><strong>Objectif :</strong> {generatedMission.objective}</p>
          <div className="ai-mission-preview-steps">
            <section><strong>Diagnostic</strong>{generatedMission.hypotheses.map((hypothesis) => <span key={hypothesis.id}>{hypothesis.label}{hypothesis.correct ? ' · Référence' : ''}</span>)}</section>
            {generatedMission.stages.map((stage, index) => (
              <section key={stage.prompt}><strong>Décision {index + 1} · {stage.prompt}</strong>{stage.actions.map((action) => <span key={action.id}>{action.label}{action.correct ? ' · Référence' : ''}</span>)}</section>
            ))}
          </div>
          <button type="button" className="primary-button" onClick={() => onSave(generatedMission)}>Ajouter à mes missions</button>
        </article>
      )}
      <details className="manual-mission-details">
        <summary>Ou créer une mission simple sans IA</summary>
        <form className="manual-mission-form" onSubmit={submitManualMission}>
          <label>Titre<input maxLength={90} value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} placeholder="Ex. Perte de connectivité sur un site distant" required /></label>
          <label>Situation<input maxLength={240} value={form.situation} onChange={(event) => setForm({ ...form, situation: event.target.value })} placeholder="Décris les symptômes observés et le contexte" required /></label>
          <label>Objectif<input maxLength={180} value={form.objective} onChange={(event) => setForm({ ...form, objective: event.target.value })} placeholder="Quelle capacité souhaitez-vous entraîner ?" required /></label>
          <button type="submit" className="secondary-button">Enregistrer la mission simple</button>
        </form>
      </details>
    </section>
  );
}

function AudienceOrganizerRoom({ sessionId, onClose }) {
  const [room, setRoom] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    async function refresh() {
      try {
        const response = await fetch(`/api/audience?sessionId=${encodeURIComponent(sessionId)}`);
        const body = await response.json();
        if (!response.ok) throw new Error(body.error || 'Impossible de charger la salle audience.');
        if (active) {
          setRoom(body);
          setError('');
        }
      } catch (requestError) {
        if (active) setError(requestError.message);
      }
    }
    refresh();
    const timer = window.setInterval(refresh, 1500);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [sessionId]);

  const session = room?.session;
  const missionIndex = session?.mission_index ?? 0;
  const sessionMissions = [...builtInMissions, ...(session?.custom_missions || [])];
  const mission = sessionMissions[missionIndex];
  const participants = room?.participants || [];
  const readyCount = participants.filter((participant) =>
    Array.isArray(participant.ready_missions) && participant.ready_missions.includes(missionIndex)).length;
  const hasNextMission = session?.status === 'running' && missionIndex + 1 < sessionMissions.length;

  function getParticipantStatus(participant) {
    if (session?.status === 'completed') return 'Parcours terminé';
    if (session?.status === 'waiting') return 'Inscrit · en attente du départ';
    if (participant.ready_missions?.includes(missionIndex)) return 'Prêt · attend le groupe';
    if (participant.completed_missions?.includes(missionIndex)) return 'Mission terminée · prêt attendu';
    return 'Mission en cours';
  }

  return (
    <main className="audience-organizer-room page-shell">
      <div className="audience-organizer-topline">
        <div><span className="live-indicator" /> SALLE ORGANISATEUR <span>/ OBSERVATION</span></div>
        <button type="button" className="secondary-button" onClick={onClose}>Fermer la salle</button>
      </div>
      <section className="audience-organizer-briefing">
        <div>
          <span className="section-kicker">MISSION {String(missionIndex + 1).padStart(2, '0')} · {mission?.category || 'PARCOURS TERMINÉ'}</span>
          <h1>{session?.status === 'completed' ? 'Parcours terminé.' : mission?.title || 'Chargement de la mission…'}</h1>
          <p>Votre rôle est d’observer le groupe. Vous ne participez pas à la mission.</p>
        </div>
        <div className="audience-ready-counter">
          <span>{hasNextMission
            ? `PRÊTS POUR LA MISSION ${String(missionIndex + 2).padStart(2, '0')}`
            : session?.status === 'waiting' ? 'DÉPART DU GROUPE' : 'PARCOURS'}</span>
          <strong>{hasNextMission ? <>{readyCount}<small> / {participants.length}</small></> : '—'}</strong>
          <small>{session?.status === 'waiting'
            ? 'Le groupe commencera ensemble avec la mission 01.'
            : hasNextMission
              ? readyCount === participants.length && participants.length > 0
                ? 'Tout le groupe est prêt : la mission suivante démarre.'
                : `La mission ${String(missionIndex + 1).padStart(2, '0')} est en cours. Chaque participant doit la terminer puis confirmer qu’il est prêt.`
              : session?.status === 'completed'
                ? 'Le parcours est terminé.'
                : 'Dernière mission du parcours.'}</small>
        </div>
      </section>
      <section className="audience-organizer-list">
        <div className="audience-organizer-list-head">
          <div><span className="section-kicker">SUIVI EN DIRECT</span><h2>Participants · {participants.length}</h2></div>
          <span className="audience-poll-indicator"><i /> ACTUALISATION AUTOMATIQUE</span>
        </div>
        {error && <p className="form-error" role="alert">{error}</p>}
        {participants.length === 0
          ? <p className="audience-organizer-empty">En attente des participants inscrits.</p>
          : (
            <ul>
              {participants.map((participant) => (
                <li key={participant.id}>
                  <strong>{participant.display_name}</strong>
                  <span>{getParticipantStatus(participant)}</span>
                </li>
              ))}
            </ul>
          )}
      </section>
    </main>
  );
}

export default function App() {
  const [customMissions, setCustomMissions] = useState(() => {
    const value = readStorage(STORAGE_KEYS.customMissions, []);
    return Array.isArray(value) ? value : [];
  });
  const [scoreHistory, setScoreHistory] = useState(() => {
    const value = readStorage(STORAGE_KEYS.scores, []);
    return Array.isArray(value) ? value : [];
  });
  const [screen, setScreen] = useState('catalog');
  const [activeMission, setActiveMission] = useState(null);
  const [lastResult, setLastResult] = useState(null);
  const [showAudience, setShowAudience] = useState(false);
  const [showCustomForm, setShowCustomForm] = useState(false);
  const [notice, setNotice] = useState('');
  const [audienceMode, setAudienceMode] = useState(false);
  const [isAudienceOrganizer, setIsAudienceOrganizer] = useState(false);
  const [audienceWaitingMode, setAudienceWaitingMode] = useState('start');
  const [audienceMissionIndex, setAudienceMissionIndex] = useState(0);
  const [audienceCustomMissions, setAudienceCustomMissions] = useState([]);
  const [missionCarryover, setMissionCarryover] = useState(null);
  const [audienceSessionId, setAudienceSessionId] = useState('');
  const [audienceParticipantId, setAudienceParticipantId] = useState('');
  const [audienceOrganizerCode, setAudienceOrganizerCode] = useState('');
  const [audienceDisplayName, setAudienceDisplayName] = useState('');
  const [audienceJoinError, setAudienceJoinError] = useState('');
  const [audienceJoining, setAudienceJoining] = useState(false);
  const availableMissions = useMemo(() => [...builtInMissions, ...customMissions], [customMissions]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEYS.customMissions, JSON.stringify(customMissions));
    } catch (error) {
      console.error('Impossible d’enregistrer les missions personnalisées.', error);
      setNotice('Missions personnalisées non enregistrées : le stockage local est indisponible ou saturé.');
    }
  }, [customMissions]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEYS.scores, JSON.stringify(scoreHistory));
    } catch (error) {
      console.error('Impossible d’enregistrer les scores.', error);
      setNotice('Scores non enregistrés : le stockage local est indisponible ou saturé.');
    }
  }, [scoreHistory]);

  useEffect(() => {
    const requestedMission = new URLSearchParams(window.location.search).get('mission');
    const audienceSession = new URLSearchParams(window.location.search).get('audienceSession');
    const sharedMission = availableMissions.find((mission) => mission.id === requestedMission);
    if (sharedMission && screen === 'catalog') {
      setActiveMission(sharedMission);
      if (audienceSession) {
        setAudienceMode(true);
        setAudienceSessionId(audienceSession);
        setAudienceMissionIndex(builtInMissions.findIndex((mission) => mission.id === sharedMission.id));
        setScreen('audienceJoin');
      } else {
        setScreen('warroom');
      }
    }
  }, [availableMissions, screen]);

  useEffect(() => {
    if (!audienceSessionId) return undefined;
    let active = true;

    async function synchronizeAudience() {
      try {
        const response = await fetch(`/api/audience?sessionId=${encodeURIComponent(audienceSessionId)}`);
        const body = await response.json();
        if (!response.ok) throw new Error(body.error || 'Impossible de synchroniser la session audience.');
        if (!active) return;
        if (body.session.status === 'completed') {
          if (isAudienceOrganizer) return;
          setNotice('Le parcours audience est terminé.');
          return;
        }
        if (isAudienceOrganizer) return;
        if (body.session.status === 'waiting') {
          if (screen === 'warroom') setScreen('audienceWaiting');
          return;
        }
        if (body.session.status === 'running' && audienceParticipantId && body.session.mission_index !== audienceMissionIndex) {
          const sharedCustomMissions = Array.isArray(body.session.custom_missions) ? body.session.custom_missions : [];
          const nextMission = [...builtInMissions, ...sharedCustomMissions][body.session.mission_index];
          if (nextMission) {
            setAudienceMissionIndex(body.session.mission_index);
            setAudienceCustomMissions(sharedCustomMissions);
            setActiveMission(nextMission);
            setLastResult(null);
            const participant = body.participants.find((item) => item.id === audienceParticipantId);
            if (participant?.carryover) setMissionCarryover(participant.carryover);
            setScreen('warroom');
          }
          return;
        }
        if (body.session.status === 'running' && audienceParticipantId && (screen === 'audienceJoin' || screen === 'audienceWaiting')) {
          const participant = body.participants.find((item) => item.id === audienceParticipantId);
          const currentMissionCompleted = participant?.completed_missions?.includes(audienceMissionIndex);
          if (!currentMissionCompleted && audienceWaitingMode === 'start') setScreen('warroom');
        }
      } catch (error) {
        if (active) setNotice(error.message);
      }
    }

    synchronizeAudience();
    const timer = window.setInterval(synchronizeAudience, 2500);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [audienceSessionId, audienceParticipantId, audienceMissionIndex, audienceWaitingMode, isAudienceOrganizer, screen]);

  function startMission(mission) {
    setActiveMission(mission);
    setLastResult(null);
    setShowAudience(false);
    setScreen('warroom');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function startAudienceMission(mission, sessionId, organizerCode = '', customMissions = []) {
    setAudienceMode(true);
    setIsAudienceOrganizer(true);
    setAudienceMissionIndex(builtInMissions.findIndex((item) => item.id === mission.id));
    setAudienceCustomMissions(customMissions);
    setMissionCarryover(null);
    setAudienceSessionId(sessionId || '');
    setAudienceOrganizerCode(organizerCode);
    setActiveMission(mission);
    setShowAudience(false);
    setScreen('audienceOrganizer');
  }

  async function joinAudience(event) {
    event.preventDefault();
    const displayName = audienceDisplayName.trim();
    if (displayName.length < 3) {
      setAudienceJoinError('Votre pseudo doit contenir au moins 3 caractères.');
      return;
    }
    setAudienceJoining(true);
    setAudienceJoinError('');
    const participantId = window.crypto?.randomUUID?.() || `aud-${Date.now()}-${Math.random().toString(16).slice(2)}`;
    try {
      const response = await fetch('/api/audience', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          action: 'join',
          sessionId: audienceSessionId,
          participantId,
          displayName,
        }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || 'Impossible de rejoindre la session.');
      setAudienceParticipantId(participantId);
      setAudienceWaitingMode('start');
      setScreen('audienceWaiting');
    } catch (error) {
      setAudienceJoinError(error.message);
    } finally {
      setAudienceJoining(false);
    }
  }

  async function startNextAudienceMission() {
    if (!audienceSessionId || !audienceParticipantId) {
      setNotice('La session ou le participant est introuvable. Rejoignez de nouveau avec le QR code.');
      return;
    }
    try {
      const response = await fetch('/api/audience', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          action: 'ready-next',
          sessionId: audienceSessionId,
          participantId: audienceParticipantId,
          missionIndex: audienceMissionIndex,
        }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || 'Impossible de confirmer votre présence pour la suite.');
      setAudienceWaitingMode('next');
      setScreen('audienceWaiting');
    } catch (error) {
      setNotice(error.message);
    }
  }

  async function finishMission(result) {
    if (audienceSessionId && audienceParticipantId) {
      try {
        const response = await fetch('/api/audience', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            action: 'complete',
            sessionId: audienceSessionId,
            participantId: audienceParticipantId,
            missionIndex: audienceMissionIndex,
            carryover: result.carryover,
          }),
        });
        const body = await response.json();
        if (!response.ok) {
          throw new Error(body.error || 'Impossible d’enregistrer la fin de mission.');
        }
      } catch (error) {
        setNotice(error.message);
        return;
      }
    }
    const record = {
      missionId: activeMission.id,
      score: result.score,
      resolvedSeconds: result.resolvedSeconds,
      completedAt: result.completedAt,
    };
    setLastResult(result);
    setScoreHistory((current) => [...current, record].slice(-100));
    if (result.carryover) setMissionCarryover(result.carryover);
    setScreen('debrief');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function returnToCatalog() {
    setScreen('catalog');
    setLastResult(null);
    setAudienceMode(false);
    setIsAudienceOrganizer(false);
    setAudienceWaitingMode('start');
    setAudienceMissionIndex(0);
    setAudienceCustomMissions([]);
    setMissionCarryover(null);
    setAudienceSessionId('');
    setAudienceParticipantId('');
    setAudienceOrganizerCode('');
    const url = new URL(window.location.href);
    url.searchParams.delete('mission');
    url.searchParams.delete('audienceSession');
    window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function saveCustomMission(mission) {
    setCustomMissions((current) => [...current, mission]);
    setShowCustomForm(false);
    setNotice('Mission ajoutée à ce navigateur. Tu peux la jouer ici ou l’ajouter à une salle Audience.');
  }

  const averageScore = scoreHistory.length
    ? Math.round(scoreHistory.reduce((total, record) => total + record.score, 0) / scoreHistory.length)
    : null;
  return (
    <div className="app-shell">
      <header className="site-header">
        <button type="button" className="brand" onClick={returnToCatalog} aria-label="NetResilience — accueil">
          <Mark /><span className="brand-name">NET<span>RESILIENCE</span></span><span className="brand-divider" /><span className="brand-sub">WAR ROOM</span>
        </button>
        <nav className="main-nav" aria-label="Navigation principale">
          <button type="button" className={screen === 'catalog' ? 'nav-active' : ''} onClick={returnToCatalog}>Missions</button>
          <span className="nav-separator">/</span><span>TABLETOP EXERCISE</span>
        </nav>
        <div className="header-right">
          <button type="button" className="audience-header" onClick={() => setShowAudience(true)}><span>▦</span> Mode Audience</button>
          <span className="header-online"><i /> LOCAL / ONLINE</span>
        </div>
      </header>

      {notice && <div className="notice-banner" role="status">{notice}<button type="button" onClick={() => setNotice('')} aria-label="Fermer">×</button></div>}

      {(screen === 'audienceJoin' || screen === 'audienceWaiting') && (
        <main className="audience-checkin-view">
          <section className="audience-checkin-card">
            {screen === 'audienceJoin' ? (
              <>
                <div className="eyebrow"><span className="eyebrow-mark">01</span> CHECK-IN AUDIENCE</div>
                <h1>Choisissez votre <span>pseudo.</span></h1>
                <p>Votre pseudo sera visible dans la salle d’attente de l’organisateur.</p>
                <form onSubmit={joinAudience}>
                  <label className="field">Pseudo participant
                    <input
                      autoComplete="nickname"
                      maxLength={24}
                      minLength={3}
                      value={audienceDisplayName}
                      onChange={(event) => setAudienceDisplayName(event.target.value)}
                      placeholder="Ex. Alex_01"
                      required
                    />
                  </label>
                  {audienceJoinError && <p className="check-in-error" role="alert">{audienceJoinError}</p>}
                  <button className="button button-primary" disabled={audienceJoining} type="submit">
                    {audienceJoining ? 'Inscription…' : 'Rejoindre la salle d’attente'} <span>→</span>
                  </button>
                </form>
              </>
            ) : (
              <>
                <div className="eyebrow"><span className="eyebrow-mark">02</span> SALLE D’ATTENTE</div>
                <h1>Bienvenue, <span>{audienceDisplayName}.</span></h1>
                <div className="waiting-message" role="status">
                  <span className="live-dot" />
                  <div>
                    <strong>{audienceWaitingMode === 'next' ? 'Vous êtes prêt pour la suite.' : 'Inscription confirmée'}</strong>
                    <p>{audienceWaitingMode === 'next'
                      ? 'Vous resterez ici jusqu’à ce que tous les participants soient prêts. La mission suivante démarrera alors pour le groupe.'
                      : 'Le parcours démarrera automatiquement quand l’organisateur donnera le départ.'}</p>
                  </div>
                </div>
              </>
            )}
          </section>
        </main>
      )}

      {screen === 'audienceOrganizer' && audienceSessionId && (
        <AudienceOrganizerRoom sessionId={audienceSessionId} onClose={returnToCatalog} />
      )}

      {screen === 'warroom' && activeMission && (
        <WarRoom
          key={activeMission.id}
          mission={activeMission}
          initialState={audienceMode ? missionCarryover : null}
          participantName={audienceDisplayName}
          onFinish={finishMission}
          onExit={returnToCatalog}
          onAudience={() => setShowAudience(true)}
        />
      )}

      {screen === 'debrief' && activeMission && lastResult && (
        <DebriefReport
          mission={activeMission}
          result={lastResult}
          score={lastResult.score}
          onReplay={() => startMission(activeMission)}
          onCatalog={returnToCatalog}
          onAudience={() => setShowAudience(true)}
          onNextMission={audienceMode ? startNextAudienceMission : null}
          hasNextMission={audienceMode && audienceMissionIndex < builtInMissions.length + audienceCustomMissions.length - 1}
        />
      )}

      {screen === 'catalog' && (
        <main className="catalog-page page-shell">
          <section className="hero-section">
            <div className="hero-copy">
              <div className="eyebrow"><span className="hero-pulse" /> SIMULATEUR D’INVESTIGATION & CRITICAL THINKING</div>
              <h1>La résilience<br />se <span>décide</span> sous pression.</h1>
              <p>Entrez dans la salle de crise. Corrélez des journaux bruts, inspectez la topologie et choisissez une séquence de réponse — sans risquer un réseau réel.</p>
              <div className="hero-actions"><a className="primary-button" href="#missions">Explorer les missions <span>↓</span></a><button type="button" className="secondary-button" onClick={() => setShowAudience(true)}>Mode Audience <span>▦</span></button></div>
              <div className="hero-footnote"><span>PROGRESSION LOCALE</span><i /> IA PROTÉGÉE CÔTÉ SERVEUR <i /> MODE AUDIENCE</div>
            </div>
            <div className="hero-console">
              <div className="console-top"><span><i /> WAR ROOM / LIVE PREVIEW</span><span>NR-22301</span></div>
              <div className="console-network">
                <div className="console-node console-endpoint"><span>01</span><strong>ENDPOINT</strong><small>802.1X / EAP</small></div>
                <div className="console-connector"><i /></div>
                <div className="console-node console-switch"><span>02</span><strong>SW-NAC-01</strong><small>VLAN 11 / 99 / 666</small></div>
                <div className="console-connector"><i /></div>
                <div className="console-node console-radius"><span>03</span><strong>RADIUS</strong><small>PRIMARY / LOCAL</small></div>
              </div>
              <div className="console-readings"><div><span>RTO TARGET</span><strong>&lt; 60<small> SEC</small></strong></div><div><span>RPO</span><strong>0<small> LOSS</small></strong></div><div><span>SCENARIOS</span><strong>03</strong></div></div>
              <div className="console-footer"><span>SIMULATION ENGINE</span><span><i /> READY</span></div>
            </div>
          </section>

          <section className="mission-section" id="missions">
            <div className="section-heading">
              <div><span className="section-kicker"><span className="heading-index">01</span> MISSIONS D’INVESTIGATION</span><h2>Des incidents.<br /><span>Pas de réponse évidente.</span></h2></div>
              <div className="section-aside"><p>Les journaux contiennent du signal et du bruit. Votre rôle : diagnostiquer avant d’agir, puis assumer les effets de bord.</p>{averageScore !== null && <span className="progress-summary">SCORE MOYEN <strong>{averageScore}%</strong> · {scoreHistory.length} mission{scoreHistory.length > 1 ? 's' : ''} terminée{scoreHistory.length > 1 ? 's' : ''}</span>}</div>
            </div>
            <div className="mission-grid">
              {availableMissions.map((mission, index) => (
                <MissionCard
                  key={mission.id}
                  mission={mission}
                  index={index}
                  history={scoreHistory}
                  onStart={(selectedMission) => {
                    setAudienceMode(false);
                    setMissionCarryover(null);
                    startMission(selectedMission);
                  }}
                />
              ))}
            </div>
            {showCustomForm ? (
              <CustomMissionForm onSave={saveCustomMission} onCancel={() => setShowCustomForm(false)} />
            ) : (
              <button type="button" className="create-mission-button" onClick={() => setShowCustomForm(true)}><span>＋</span> Créer une mission personnalisée <small>IA · LOCALE + AUDIENCE</small></button>
            )}
          </section>

          <section className="method-strip">
            <div><span>01</span><p><strong>Investiguez</strong><br />Séparez preuve, bruit et hypothèse.</p></div><i>→</i>
            <div><span>02</span><p><strong>Arbitrez</strong><br />Comparez continuité et exposition.</p></div><i>→</i>
            <div><span>03</span><p><strong>Débriefez</strong><br />Identifiez les biais et les effets domino.</p></div>
          </section>
        </main>
      )}

      <footer className="site-footer"><span><Mark /> NETRESILIENCE <span className="footer-muted">— SIMULATEUR CYBER DE CONTINUITÉ & CRITICAL THINKING</span></span><span>LOCAL-FIRST · ISO 22301 · TABLETOP / 01</span></footer>

      {showAudience && (
        <AudienceModal
          missions={availableMissions}
          customMissions={customMissions}
          onClose={() => setShowAudience(false)}
          onLaunch={startAudienceMission}
        />
      )}
    </div>
  );
}
