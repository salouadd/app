const levelLabels = {
  INFO: 'INFO',
  WARN: 'WARN',
  CRIT: 'CRIT',
  NOISE: 'BRUIT',
};

export default function LogTerminal({ logs }) {
  return (
    <div className="terminal-frame" aria-label="Journaux système">
      <div className="terminal-toolbar">
        <span><i className="terminal-led" /> JOURNAUX AGRÉGÉS</span>
        <span>{logs.length} ÉVÉNEMENTS</span>
      </div>
      <div className="terminal-content" role="log" aria-live="polite" aria-relevant="additions">
        {logs.map((entry, index) => (
          <div className={`log-row log-${entry.level.toLowerCase()}`} key={entry.id || `${entry.source}-${index}`}>
            <time className="log-time">{entry.time || `08:30:${String((index * 7) % 60).padStart(2, '0')}`}</time>
            <span className="log-level">{levelLabels[entry.level] || entry.level}</span>
            <span className="log-source">{entry.source}</span>
            <span className="log-message">{entry.text}</span>
          </div>
        ))}
        <div className="terminal-cursor" aria-hidden="true">▌</div>
      </div>
    </div>
  );
}
