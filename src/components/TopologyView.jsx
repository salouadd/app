const nodeDefinitions = [
  { id: 'employee', x: 52, y: 145, width: 150, title: 'Poste Employé', subtitle: 'employee@test.local', kind: 'endpoint' },
  { id: 'unknown', x: 52, y: 265, width: 150, title: 'Machine inconnue', subtitle: 'Kali · port Gi0/2', kind: 'endpoint' },
  { id: 'switch', x: 350, y: 190, width: 180, title: 'SW-NAC-01 / OVS', subtitle: 'Commutateur d’accès', kind: 'switch' },
  { id: 'dc1', x: 700, y: 110, width: 160, title: 'DC1 · PacketFence', subtitle: '192.168.100.11', kind: 'server' },
  { id: 'dc2', x: 700, y: 270, width: 160, title: 'DC2 · FreeRADIUS', subtitle: '127.0.0.1 · secours', kind: 'server' },
];

const colors = {
  11: { stroke: '#10B981', fill: '#10251f', label: 'VLAN 11 · PRODUCTION', text: '#6ee7b7' },
  99: { stroke: '#F59E0B', fill: '#2a2111', label: 'VLAN 99 · SURVIE', text: '#fcd34d' },
  666: { stroke: '#EF4444', fill: '#2b171a', label: 'VLAN 666 · QUARANTAINE', text: '#fca5a5' },
};

function nodeStatus(id, topology, activeVlan) {
  const defaultStatus = topology[id] || 'Surveillance active';
  if (id === 'switch' && !defaultStatus.includes(`VLAN ${activeVlan}`)) return `${defaultStatus} · VLAN ${activeVlan}`;
  return defaultStatus;
}

function statusColor(status) {
  if (/reject|isol|quarant|fail-open|à risque|contesté|satur|indispon|corrupt|perte|action à surveiller|non maîtris|risque reste élevé/i.test(status)) return '#EF4444';
  if (/attente|pending|surveill|rollback|test requis|à confirmer|contrôle|non authentifi|limité/i.test(status)) return '#F59E0B';
  if (/access-accept|opérationnel|actif|confirmé|rétabli|nominal|en ligne/i.test(status)) return '#10B981';
  return null;
}

function compactStatus(status) {
  return status.length > 24 ? `${status.slice(0, 23)}…` : status;
}

export default function TopologyView({ topology, activeVlan, selectedNode, onSelectNode }) {
  const vlan = colors[activeVlan] || colors[11];
  const employeeStatus = nodeStatus('employee', topology, activeVlan);
  const unknownStatus = nodeStatus('unknown', topology, activeVlan);
  const switchStatus = nodeStatus('switch', topology, activeVlan);
  const dc1Status = nodeStatus('dc1', topology, activeVlan);
  const dc2Status = nodeStatus('dc2', topology, activeVlan);
  const employeeStroke = statusColor(employeeStatus) || (activeVlan === 666 ? '#EF4444' : colors[11].stroke);
  const unknownStroke = statusColor(unknownStatus) || (activeVlan === 99 ? '#F59E0B' : activeVlan === 666 ? '#EF4444' : '#64748B');
  const switchStroke = statusColor(switchStatus) || vlan.stroke;
  const primaryStroke = statusColor(dc1Status) || (activeVlan === 99 ? '#F59E0B' : '#06B6D4');
  const backupStroke = statusColor(dc2Status) || (activeVlan === 99 ? '#F59E0B' : '#475569');

  return (
    <div className="topology-wrap">
      <div className="topology-legend" aria-label="VLAN actif">
        <span className="legend-state" style={{ color: vlan.text }}><i style={{ backgroundColor: vlan.stroke }} />{vlan.label}</span>
        <span className="topology-hint">Sélectionnez un nœud pour inspecter son état</span>
      </div>
      <div className="topology-canvas">
        <svg className="topology-svg" viewBox="0 0 900 390" role="img" aria-label={`Topologie réseau, ${vlan.label}`}>
          <defs>
            <pattern id="topo-grid" width="24" height="24" patternUnits="userSpaceOnUse">
              <path d="M 24 0 L 0 0 0 24" fill="none" stroke="#1e293b" strokeWidth="0.6" />
            </pattern>
          </defs>
          <rect width="900" height="390" fill="url(#topo-grid)" />
          <path className="topology-link" d="M202 177 C255 177 290 205 350 205" stroke={employeeStroke} />
          <path className="topology-link" d="M202 285 C255 285 290 225 350 225" stroke={unknownStroke} />
          <path className="topology-link" d="M530 200 C600 200 625 130 700 130" stroke={primaryStroke} />
          <path className="topology-link topology-link-dashed" d="M530 220 C600 220 625 290 700 290" stroke={backupStroke} />
          <text x="264" y="160" className="link-label">Gi0/1</text>
          <text x="266" y="300" className="link-label">Gi0/2</text>
          <text x="592" y="160" className="link-label">RADIUS · UDP/1812</text>
          <text x="591" y="269" className="link-label">SECours local</text>
          {nodeDefinitions.map((node) => {
            const isSelected = selectedNode === node.id;
            const status = nodeStatus(node.id, topology, activeVlan);
            const tone = statusColor(status);
            const stroke = node.id === 'employee' ? employeeStroke
              : node.id === 'unknown' ? unknownStroke
                : node.id === 'switch' ? switchStroke
                  : tone || '#334155';
            const fill = node.id === 'switch'
              ? tone === '#EF4444' ? '#2b171a' : tone === '#F59E0B' ? '#2a2111' : tone === '#10B981' ? '#10251f' : vlan.fill
              : '#111827';
            return (
              <g
                key={node.id}
                className={`topology-node ${isSelected ? 'is-selected' : ''}`}
                role="button"
                tabIndex="0"
                aria-label={`${node.title}. ${status}`}
                onClick={() => onSelectNode(node.id)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    onSelectNode(node.id);
                  }
                }}
              >
                <title>{node.title} · {status}</title>
                <rect x={node.x} y={node.y} width={node.width} height="76" rx="5" fill={fill} stroke={isSelected ? '#06B6D4' : stroke} strokeWidth={isSelected ? '2' : '1.4'} />
                <circle cx={node.x + 17} cy={node.y + 19} r="4" fill={stroke} />
                <text x={node.x + 29} y={node.y + 23} className="node-title">{node.title}</text>
                <text x={node.x + 14} y={node.y + 47} className="node-subtitle">{node.subtitle}</text>
                <text x={node.x + 14} y={node.y + 64} className="node-live-status" fill={tone || '#8290a4'}>{compactStatus(status)}</text>
              </g>
            );
          })}
        </svg>
      </div>
      {selectedNode && (
        <div className="node-inspector" aria-live="polite">
          <span className="inspector-label">ÉTAT TECHNIQUE</span>
          <strong>{nodeDefinitions.find((node) => node.id === selectedNode)?.title}</strong>
          <span>{nodeStatus(selectedNode, topology, activeVlan)}</span>
          <button type="button" className="icon-button" onClick={() => onSelectNode(null)} aria-label="Fermer l’inspection">×</button>
        </div>
      )}
    </div>
  );
}
