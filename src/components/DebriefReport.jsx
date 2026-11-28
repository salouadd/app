function formatClock(seconds) {
  const minutes = Math.floor(seconds / 60);
  return `${String(minutes).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
}

export default function DebriefReport({
  mission,
  result,
  score,
  onReplay,
  onCatalog,
  onAudience,
  onNextMission = null,
  hasNextMission = false,
}) {
  const selectedHypothesis = mission.hypotheses.find((item) => item.id === result.diagnosisId);
  const optimalDiagnosis = mission.hypotheses.find((item) => item.correct);
  const optimalActions = mission.optimalPath.slice(1).map((id) => {
    for (const stage of mission.stages) {
      const action = stage.actions.find((item) => item.id === id);
      if (action) return action;
    }
    return null;
  }).filter(Boolean);
  const missteps = (result.diagnosisHistory || []).filter((entry) => !entry.referenceCorrect).length
    + result.decisions.filter((decision) => !decision.referenceCorrect).length;
  const biasesSubdued = missteps === 0;
  const biases = biasesSubdued
    ? mission.biases.map((bias) => ({ text: bias, avoided: true }))
    : mission.biases.map((bias, index) => ({ text: bias, avoided: index >= missteps }));
  const withinRto = result.resolvedSeconds < 60;

  return (
    <main className="debrief-page page-shell">
      <div className="debrief-topline"><span className="live-indicator" /> RAPPORT APRÈS ACTION <span>/</span> {mission.number}</div>
      <section className="debrief-hero">
        <div>
          <span className="section-kicker">MISSION {mission.number} · {mission.category}</span>
          <h1>Bilan d’esprit<br /><span>critique.</span></h1>
          <p>{mission.title} — {mission.debrief}</p>
        </div>
        <div className="score-orbit" aria-label={`Score ${score} sur 100`}>
          <div><strong>{score}</strong><span>/100</span></div>
          <small>SCORE DE DÉCISION</small>
        </div>
      </section>

      <section className="debrief-metrics">
        <article className={`debrief-metric ${withinRto ? 'metric-good' : 'metric-bad'}`}>
          <span>RTO RÉALISÉ</span><strong>{formatClock(result.resolvedSeconds)}</strong>
          <small>{withinRto ? 'Dans l’objectif ISO 22301 · < 60 s' : 'Hors objectif ISO 22301 · seuil 60 s'}</small>
        </article>
        <article className="debrief-metric metric-good">
          <span>RPO SIMULÉ</span><strong>{result.metrics.rpoLost ? 'PERTE' : '0'}</strong>
          <small>{result.metrics.rpoLost ? 'Données compromises dans la simulation' : 'Aucune perte de données'}</small>
        </article>
        <article className="debrief-metric">
          <span>DISPONIBILITÉ FINALE</span><strong>{result.metrics.availability}%</strong>
          <small>Risque intrusion : {result.metrics.risk}% · VLAN {result.activeVlan}</small>
        </article>
      </section>

      <div className="debrief-grid">
        <section className="report-panel">
          <div className="report-panel-heading"><span className="panel-index">01</span><div><h2>Votre chemin vs. l’architecture optimale</h2><p>Chaque décision a une conséquence. Les choix non optimaux restent visibles.</p></div></div>
          <div className="route-list">
            {(result.diagnosisHistory?.length ? result.diagnosisHistory : [{ label: selectedHypothesis?.label || 'Aucun diagnostic retenu', referenceCorrect: false, timeSeconds: 0 }]).map((attempt, index) => (
              <div className="route-row" key={`diagnosis-${index}`}>
                <span className={`route-status ${attempt.referenceCorrect ? 'route-ok' : 'route-warn'}`}>{attempt.referenceCorrect ? 'R' : 'C'}</span>
                <div><span className="route-step">DIAGNOSTIC {result.diagnosisHistory?.length > 1 ? `${index + 1} · T+${formatClock(attempt.timeSeconds)}` : ''}</span><strong>{attempt.label}</strong><small>Optimal : {optimalDiagnosis?.label}</small></div>
                <span className="route-outcome">{attempt.referenceCorrect ? 'TRAJECTOIRE DE RÉFÉRENCE' : 'TRAJECTOIRE ALTERNATIVE'}</span>
              </div>
            ))}
            {result.decisions.map((decision, index) => (
              <div className="route-row" key={`${decision.actionId}-${index}`}>
                <span className={`route-status ${decision.referenceCorrect ? 'route-ok' : 'route-warn'}`}>{decision.referenceCorrect ? 'R' : 'C'}</span>
                <div><span className="route-step">ACTION {index + 1} · T+{formatClock(decision.timeSeconds)}</span><strong>{decision.label}</strong><small>{decision.consequence}</small></div>
                <span className="route-outcome">{decision.recovery ? 'RATTRAPAGE' : decision.referenceCorrect ? 'TRAJECTOIRE DE RÉFÉRENCE' : 'TRAJECTOIRE ALTERNATIVE'}</span>
              </div>
            ))}
            <div className="optimal-route">
              <span className="section-kicker">SÉQUENCE DE RÉFÉRENCE</span>
              <ol>{[optimalDiagnosis?.label, ...optimalActions.map((action) => action.label)].filter(Boolean).map((step, index) => <li key={`${index}-${step}`}><span>{String(index + 1).padStart(2, '0')}</span>{step}</li>)}</ol>
            </div>
          </div>
        </section>

        <aside className="report-side">
          <section className="report-panel bias-panel">
            <div className="report-panel-heading"><span className="panel-index">02</span><div><h2>Biais cognitifs</h2><p>{biasesSubdued ? 'Biais identifiés et évités.' : 'Points de vigilance observés dans votre parcours.'}</p></div></div>
            <ul className="bias-list">
              {biases.map((bias, index) => <li key={bias.text}><span className={bias.avoided ? 'bias-avoided' : 'bias-triggered'}>{bias.avoided ? 'ÉVITÉ' : 'EXPOSÉ'}</span><span>{bias.text}</span></li>)}
            </ul>
          </section>
          <section className="report-panel takeaway-panel">
            <span className="section-kicker">À RETENIR</span>
            <p>{mission.debrief}</p>
            <div className="report-integrity"><span>RPO</span><strong>{result.metrics.rpoLost ? 'INCIDENT' : '0 · INTACT'}</strong><span>ÉTAT FINAL</span><strong>VLAN {result.activeVlan}</strong></div>
          </section>
        </aside>
      </div>

      <div className="debrief-actions">
        <button type="button" className="secondary-button" onClick={onCatalog}>← Retour aux missions</button>
        <button type="button" className="secondary-button" onClick={onAudience}>Mode Audience / QR</button>
        <button type="button" className="primary-button" onClick={onReplay}>Rejouer cette mission <span>↻</span></button>
        {hasNextMission && onNextMission && (
          <button type="button" className="primary-button" onClick={onNextMission}>Je suis prêt pour la mission suivante <span>→</span></button>
        )}
      </div>
    </main>
  );
}
