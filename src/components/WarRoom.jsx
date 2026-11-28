import { useEffect, useMemo, useState } from 'react';
import LogTerminal from './LogTerminal.jsx';
import TopologyView from './TopologyView.jsx';
import { applyChoiceState, calculateNarrativeScore, createInitialMissionState } from '../lib/narrativeRun.js';

function formatClock(seconds) {
  const minutes = Math.floor(seconds / 60);
  return `${String(minutes).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
}

function Metric({ label, value, suffix = '%', tone = 'cyan', warningAt }) {
  const warning = warningAt !== undefined && value >= warningAt;
  return (
    <div className={`metric-card metric-${tone} ${warning ? 'metric-warning' : ''}`}>
      <div className="metric-heading"><span>{label}</span><strong>{value}<small>{suffix}</small></strong></div>
      {suffix === '%' && <div className="metric-track"><span style={{ width: `${Math.min(100, Math.max(0, value))}%` }} /></div>}
      {suffix === '%' && <div className="metric-scale"><span>0</span><span>100</span></div>}
    </div>
  );
}

function logTime(seconds) {
  return `T+${formatClock(seconds)}`;
}

function getRecoveryChoices(sourceAction) {
  const source = sourceAction.label;
  return [
    {
      id: 'recovery-verify',
      label: 'Geler la modification, vérifier les états et appliquer une correction ciblée',
      correct: true,
      risk: -10,
      availability: -2,
      topology: {
        switch: 'Changement gelé · contrôle ciblé en cours',
        unknown: 'Accès limité · état à confirmer',
        dc1: 'Journaux et état comparés',
      },
      log: `Rattrapage après « ${source} » : changements gelés, états comparés et correction ciblée vérifiée.`,
      consequence: 'La vérification limite le risque et évite une nouvelle action à l’aveugle. Une légère baisse de disponibilité subsiste pendant le contrôle.',
    },
    {
      id: 'recovery-rollback',
      label: 'Déployer immédiatement un retour arrière global',
      correct: false,
      risk: -4,
      availability: -12,
      topology: {
        switch: 'Retour arrière global · services à vérifier',
        unknown: 'Politique précédente restaurée · test requis',
      },
      log: `Retour arrière global lancé après « ${source} » — interruption temporaire, validation des services requise.`,
      consequence: 'Le retour arrière réduit une partie de l’exposition, mais son périmètre global perturbe les services et doit encore être validé.',
    },
    {
      id: 'recovery-observe',
      label: 'Maintenir la décision et augmenter la surveillance',
      correct: false,
      risk: 8,
      availability: 0,
      topology: {
        switch: 'Mesure maintenue · impact non maîtrisé',
        unknown: 'Accès à risque · surveillance renforcée',
      },
      log: `Surveillance renforcée après « ${source} » — la configuration à risque reste active.`,
      consequence: 'La surveillance améliore la visibilité mais ne corrige pas la cause : le risque reste élevé.',
    },
  ];
}

export default function WarRoom({ mission, initialState = null, participantName = '', onFinish, onExit, onAudience }) {
  const [startedAt] = useState(() => Date.now());
  const [elapsed, setElapsed] = useState(0);
  const [tab, setTab] = useState('topology');
  const [selectedNode, setSelectedNode] = useState(null);
  const [diagnosisId, setDiagnosisId] = useState(null);
  const [diagnosisHistory, setDiagnosisHistory] = useState([]);
  const [diagnosisFeedback, setDiagnosisFeedback] = useState('');
  const [diagnosisRecovery, setDiagnosisRecovery] = useState(false);
  const [stageIndex, setStageIndex] = useState(0);
  const [narrativeState, setNarrativeState] = useState(() => createInitialMissionState(mission, initialState));
  const metrics = narrativeState;
  const activeVlan = narrativeState.vlan;
  const topology = narrativeState.topology;
  const [recoveryUsed, setRecoveryUsed] = useState(initialState?.recoveryUsed ?? false);
  const [logs, setLogs] = useState(mission.logs);
  const [decisions, setDecisions] = useState([]);
  const [actionFeedback, setActionFeedback] = useState(null);
  const [recoveryBranch, setRecoveryBranch] = useState(null);
  const [resolvedSeconds, setResolvedSeconds] = useState(null);
  const [showHint, setShowHint] = useState(false);

  useEffect(() => {
    const timerId = window.setInterval(() => setElapsed(Math.floor((Date.now() - startedAt) / 1000)), 250);
    return () => window.clearInterval(timerId);
  }, [startedAt]);

  const stage = mission.stages[stageIndex];
  const diagnosis = useMemo(
    () => mission.hypotheses.find((item) => item.id === diagnosisId),
    [diagnosisId, mission.hypotheses],
  );
  const phaseLabel = resolvedSeconds !== null
    ? 'RÉSOLUTION'
    : recoveryBranch
      ? 'PHASE C · RATTRAPAGE'
      : diagnosisRecovery
        ? 'PHASE A · RÉÉVALUATION'
        : diagnosisId
          ? 'PHASE B · ARBITRAGE'
          : 'PHASE A · DIAGNOSTIC';
  const riskTone = metrics.risk >= 70 ? 'red' : metrics.risk >= 40 ? 'amber' : 'green';
  const rtoText = formatClock(resolvedSeconds ?? elapsed);
  const rtoBreached = resolvedSeconds !== null ? resolvedSeconds >= 60 : elapsed >= 60;

  function chooseDiagnosis(hypothesis) {
    setDiagnosisId(hypothesis.id);
    setDiagnosisFeedback(hypothesis.feedback);
    setDiagnosisRecovery(!hypothesis.correct);
    setDiagnosisHistory((current) => [...current, {
      hypothesisId: hypothesis.id,
      label: hypothesis.label,
      referenceCorrect: hypothesis.correct,
      consequence: hypothesis.feedback,
      timeSeconds: elapsed,
    }]);
    setNarrativeState((current) => applyChoiceState(current, {
      risk: hypothesis.correct ? 0 : 8,
      availability: 0,
      label: hypothesis.label,
      topology: {
        switch: hypothesis.correct
          ? `Diagnostic confirmé · ${hypothesis.label}`
          : `Diagnostic contesté · ${hypothesis.label}`,
        unknown: hypothesis.correct ? 'Cause racine identifiée' : 'Indices à recouper · accès sous surveillance',
      },
    }));
    setLogs((current) => [...current, {
      id: `diag-${Date.now()}`,
      time: logTime(elapsed),
      level: 'INFO',
      source: participantName ? `analyste:${participantName}` : 'analyste',
      text: `${participantName ? `${participantName} — ` : ''}Hypothèse retenue : ${hypothesis.label}. Éléments observés : ${hypothesis.feedback}`,
    }]);
  }

  function executeAction(action) {
    const nowElapsed = Math.floor((Date.now() - startedAt) / 1000);
    const record = {
      actionId: action.id,
      label: action.label,
      referenceCorrect: action.correct,
      consequence: action.consequence,
      stage: stageIndex + 1,
      timeSeconds: nowElapsed,
      recovery: false,
    };
    const nextDecisions = [...decisions, record];
    setDecisions(nextDecisions);
    setNarrativeState((current) => applyChoiceState(current, action));
    setLogs((current) => [...current, {
      id: `action-${Date.now()}`,
      time: logTime(nowElapsed),
      level: 'INFO',
      source: participantName ? `war-room:${participantName}` : 'war-room',
      text: `${participantName ? `${participantName} — ` : ''}${action.log}`,
    }]);
    setActionFeedback({ consequence: action.consequence });
    if (!action.correct) {
      setRecoveryUsed(true);
      setRecoveryBranch({
        sourceAction: action,
        returnStageIndex: stageIndex + 1,
        isFinal: stageIndex === mission.stages.length - 1,
      });
      return;
    }

    if (stageIndex === mission.stages.length - 1) {
      setResolvedSeconds(nowElapsed);
      return;
    }
    setStageIndex((current) => current + 1);
  }

  function chooseRecoveryAction(action) {
    if (!recoveryBranch) return;
    const nowElapsed = Math.floor((Date.now() - startedAt) / 1000);
    setRecoveryUsed(true);
    setNarrativeState((current) => applyChoiceState(current, action));
    setDecisions((current) => [...current, {
      actionId: action.id,
      label: action.label,
      referenceCorrect: action.correct,
      consequence: action.consequence,
      stage: stageIndex + 1,
      timeSeconds: nowElapsed,
      recovery: true,
    }]);
    setLogs((current) => [...current, {
      id: `recovery-${Date.now()}`,
      time: logTime(nowElapsed),
      level: action.correct ? 'INFO' : 'WARN',
      source: participantName ? `correction:${participantName}` : 'correction',
      text: `${participantName ? `${participantName} — ` : ''}${action.log}`,
    }]);
    const branch = recoveryBranch;
    setRecoveryBranch(null);
    setActionFeedback({ consequence: action.consequence });
    if (branch.isFinal) {
      setResolvedSeconds(nowElapsed);
      return;
    }
    setStageIndex(branch.returnStageIndex);
  }

  function finishMission() {
    const score = calculateNarrativeScore(mission, diagnosisHistory, decisions, resolvedSeconds);
    onFinish({
      missionId: mission.id,
      diagnosisId,
      diagnosisHistory,
      decisions,
      resolvedSeconds,
      metrics: narrativeState,
      activeVlan: narrativeState.vlan,
      score,
      completedAt: new Date().toISOString(),
      recoveryUsed,
      carryover: {
        risk: narrativeState.risk,
        availability: narrativeState.availability,
        rpoLost: narrativeState.rpoLost,
        vlan: narrativeState.vlan,
        topology: narrativeState.topology,
        recoveryUsed,
        cumulativeMissteps: narrativeState.cumulativeMissteps
          + diagnosisHistory.filter((entry) => !entry.referenceCorrect).length
          + decisions.filter((entry) => !entry.referenceCorrect).length,
      },
    });
  }

  const tabContent = tab === 'topology'
    ? <TopologyView topology={topology} activeVlan={activeVlan} selectedNode={selectedNode} onSelectNode={setSelectedNode} />
    : <LogTerminal logs={logs} />;

  return (
    <main className="warroom page-shell">
      <div className="warroom-toolbar">
        <button type="button" className="back-button" onClick={onExit}>← Missions</button>
        <div className="warroom-title"><span className="live-indicator" /> WAR ROOM <span className="toolbar-divider">/</span> {mission.title}</div>
        <button type="button" className="audience-button" onClick={onAudience}>Mode Audience</button>
      </div>

      <section className="telemetry-grid" aria-label="Télémétrie et gouvernance">
        <div className={`rto-card ${rtoBreached ? 'rto-breach' : ''}`}>
          <div className="rto-label"><span>RTO · OBJECTIF ISO 22301</span><span className={`rto-live ${rtoBreached ? 'rto-live-breach' : ''}`}>{resolvedSeconds === null ? 'EN COURS' : rtoBreached ? 'DÉPASSÉ' : 'RÉSOLU'}</span></div>
          <div className="rto-value">{rtoText}<small> / 01:00</small></div>
          <div className="rto-progress"><span style={{ width: `${Math.min(100, (elapsed / 60) * 100)}%` }} /></div>
          <div className="rto-caption">{resolvedSeconds !== null ? resolvedSeconds < 60 ? 'Résolution dans l’objectif' : 'Seuil de 60 s dépassé' : elapsed >= 60 ? 'Objectif RTO dépassé' : 'Temps avant objectif : ' + formatClock(60 - elapsed)}</div>
        </div>
        <Metric label="RISQUE / INTRUSION" value={metrics.risk} tone={riskTone} warningAt={70} />
        <Metric label="DISPONIBILITÉ" value={metrics.availability} tone="green" />
        <div className={`rpo-card ${metrics.rpoLost ? 'rpo-loss' : ''}`}>
          <span>RPO · DONNÉES</span>
          <strong><i />{metrics.rpoLost ? 'PERTE / CORRUPTION' : '0 PERTE · INTACT'}</strong>
          <small>{metrics.rpoLost ? 'Incident de données détecté' : 'Aucune perte de données simulée'}</small>
        </div>
      </section>

      <div className="mission-briefing">
        <div><span className="section-kicker">INCIDENT ACTIF · {mission.category}</span><h1>{mission.title}</h1></div>
        <p>{mission.situation}</p>
        <span className="mission-elapsed">T+{formatClock(elapsed)}</span>
      </div>

      <div className="warroom-grid">
        <section className="investigation-panel">
          <div className="panel-heading">
            <div><span className="panel-index">01</span><div><h2>Investigation réseau</h2><p>Corrélez la topologie avec les événements observés.</p></div></div>
            <span className="panel-live"><i /> LIVE</span>
          </div>
          <div className="investigation-tabs" role="tablist" aria-label="Sources d’investigation">
            <button type="button" role="tab" aria-selected={tab === 'topology'} className={tab === 'topology' ? 'active' : ''} onClick={() => setTab('topology')}>Topologie Live</button>
            <button type="button" role="tab" aria-selected={tab === 'logs'} className={tab === 'logs' ? 'active' : ''} onClick={() => setTab('logs')}>Journaux & télémétrie <span className="tab-count">{logs.length}</span></button>
          </div>
          <div className="investigation-content" role="tabpanel">{tabContent}</div>
        </section>

        <aside className="decision-panel">
          <div className="panel-heading decision-heading">
            <div><span className="panel-index">02</span><div><h2>Console de décision</h2><p>{phaseLabel}</p></div></div>
            <span className="step-count">{recoveryBranch ? 'RATTRAPAGE' : diagnosisRecovery ? 'REVOIR' : diagnosisId ? `${Math.min(stageIndex + 1, mission.stages.length)} / ${mission.stages.length}` : 'A'}</span>
          </div>

          {resolvedSeconds === null && !diagnosisId && (
            <div className="decision-body">
              <span className="section-kicker">QUELLE EST LA CAUSE RACINE ?</span>
              <p className="decision-prompt">Trois hypothèses sont plausibles. Appuyez-vous sur les indices, pas sur le premier symptôme.</p>
              <div className="hypothesis-list">
                {mission.hypotheses.map((hypothesis, index) => (
                  <button type="button" className="hypothesis-option" key={hypothesis.id} onClick={() => chooseDiagnosis(hypothesis)}>
                    <span className="option-index">{String.fromCharCode(65 + index)}</span>
                    <span><strong>{hypothesis.label}</strong><small>{hypothesis.detail}</small></span>
                    <span className="option-chevron">›</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {diagnosisRecovery && diagnosisId && diagnosis && resolvedSeconds === null && (
            <div className="decision-body">
              <div className="diagnosis-result">
                <span>HYPOTHÈSE À RÉÉVALUER</span>
                <strong>{diagnosis.label}</strong>
                <p>{diagnosisFeedback}</p>
              </div>
              <span className="section-kicker">RETOUR AUX INDICES</span>
              <p className="decision-prompt">Les éléments observés ne confirment pas cette piste. Quel diagnostic explique le mieux les journaux et l’état du réseau ?</p>
              <div className="hypothesis-list">
                {mission.hypotheses.map((hypothesis, index) => (
                  <button type="button" className="hypothesis-option" key={hypothesis.id} onClick={() => chooseDiagnosis(hypothesis)}>
                    <span className="option-index">{String.fromCharCode(65 + index)}</span>
                    <span><strong>{hypothesis.label}</strong><small>{hypothesis.detail}</small></span>
                    <span className="option-chevron">›</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {diagnosisId && diagnosis && !diagnosisRecovery && resolvedSeconds === null && (
            <div className="decision-body">
              <div className="diagnosis-result">
                <span>HYPOTHÈSE RETENUE</span>
                <strong>{diagnosis.label}</strong>
                <p>{diagnosisFeedback}</p>
              </div>
              {recoveryBranch ? (
                <div className="recovery-branch">
                  <div className="action-stage-head">
                    <span className="section-kicker">BRANCHE DE CONSÉQUENCE · RATTRAPAGE</span>
                    <span>CHOIX IMPACTANT</span>
                  </div>
                  <h3 className="decision-prompt">Votre décision a changé la situation.</h3>
                  <p className="recovery-context"><strong>Conséquence :</strong> {recoveryBranch.sourceAction.consequence}</p>
                  <p className="decision-prompt">Comment reprendre le contrôle sans aggraver l’incident ?</p>
                  <div className="action-list">
                    {getRecoveryChoices(recoveryBranch.sourceAction).map((action, index) => (
                      <button type="button" className="action-option" key={action.id} onClick={() => chooseRecoveryAction(action)}>
                        <span className="option-index">{String.fromCharCode(65 + index)}</span>
                        <strong>{action.label}</strong>
                        <span className="option-chevron">›</span>
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <>
                  <div className="action-stage-head"><span className="section-kicker">PHASE B · SÉQUENCE D’ACTIONS</span><span>ÉTAPE {stageIndex + 1}/{mission.stages.length}</span></div>
                  <h3 className="decision-prompt">{stage.prompt}</h3>
                  <div className="action-list">
                    {stage.actions.map((action, index) => (
                      <button type="button" className="action-option" key={action.id} onClick={() => executeAction(action)}>
                        <span className="option-index">{String.fromCharCode(65 + index)}</span>
                        <strong>{action.label}</strong>
                        <span className="option-chevron">›</span>
                      </button>
                    ))}
                  </div>
                  {actionFeedback && (
                    <div className="action-feedback" aria-live="polite">
                      <strong>CONSÉQUENCE OBSERVÉE</strong>
                      <p>{actionFeedback.consequence}</p>
                    </div>
                  )}
                  {showHint && <div className="hint-box">Conseil : {mission.objective}</div>}
                  <button type="button" className="text-button hint-button" onClick={() => setShowHint((current) => !current)}>{showHint ? 'Masquer l’indice' : 'Afficher un indice'}</button>
                </>
              )}
            </div>
          )}

          {resolvedSeconds !== null && (
            <div className="resolution-card">
              <span className="resolution-mark">✓</span>
              <span className="section-kicker">MISSION RÉSOLUE</span>
              <h3>La séquence est terminée.</h3>
              <p>{mission.debrief}</p>
              {actionFeedback?.consequence && <p className="resolution-consequence"><strong>Conséquence observée :</strong> {actionFeedback.consequence}</p>}
              <div className="resolution-stats"><span>RTO réalisé<strong>{formatClock(resolvedSeconds)}</strong></span><span>Décisions prises<strong>{decisions.length}</strong></span></div>
              <button type="button" className="primary-button full-button" onClick={finishMission}>Voir le bilan cognitif <span>→</span></button>
            </div>
          )}
        </aside>
      </div>

      <div className="warroom-footer">
        <span><i className="footer-live-dot" /> SIMULATION LOCALE · AUCUN TRAFIC RÉEL</span>
        <span>{decisions.length} ACTION{decisions.length === 1 ? '' : 'S'} EFFECTUÉE{decisions.length === 1 ? '' : 'S'} · RTO CIBLE &lt; 60 S</span>
      </div>
    </main>
  );
}
