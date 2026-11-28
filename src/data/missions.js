export const missions = [
  {
    id: 'silent-intruder',
    number: '01',
    title: 'L’Intrus Silencieux du Port Gi0/2',
    category: 'ZERO TRUST / 802.1X',
    difficulty: 'INTERMÉDIAIRE',
    duration: '5–8 min',
    objective: 'Déployer un contrôle d’identité au port plutôt que de faire confiance à une adresse MAC.',
    situation: 'Le moniteur signale un trafic inhabituel vers le serveur interne 192.168.10.23:8080. Une machine inconnue a reçu 192.168.10.24 sans déclencher d’alerte sur le commutateur.',
    telemetry: { risk: 76, availability: 100, rpoLost: false },
    vlan: 11,
    topology: { employee: 'En ligne · VLAN 11', unknown: 'Non authentifiée', switch: 'Apprentissage MAC seul', dc1: 'Opérationnel · 192.168.100.11', dc2: 'En attente · 127.0.0.1' },
    logs: [
      { level: 'INFO', source: 'dhcpd', text: 'DHCPACK on 192.168.10.24 to 00:0c:29:02:d3:16 via vlan11' },
      { level: 'WARN', source: 'arpwatch', text: 'ARP gratuitous : 192.168.10.24 is-at 00:0c:29:02:d3:16 — Gi0/2' },
      { level: 'WARN', source: 'netflow', text: 'Connexion inhabituelle vers 192.168.10.23:8080 — port Gi0/2' },
      { level: 'INFO', source: 'ovs-vsctl', text: 'Port Gi0/2 appris : MAC 00:0c:29:02:d3:16, VLAN 11' },
      { level: 'WARN', source: 'ovs-nac-hook', text: 'Aucune session 802.1X associée — contrôle d’accès absent' },
      { level: 'NOISE', source: 'journalctl', text: 'DHCP lease renewal completed successfully (192.168.10.24)' },
      { level: 'INFO', source: 'hostapd', text: 'Gi0/2: authenticator state=DISCONNECTED, no EAPOL observed' },
    ],
    hypotheses: [
      { id: 'dhcp', label: 'Le serveur DHCP attribue des baux en double', detail: 'Le bail .24 suffit-il à prouver une panne DHCP ?', correct: false, feedback: 'Un bail valide explique l’adresse, pas le trafic vers le serveur interne. Aucun indice de conflit ou de pool épuisé.' },
      { id: 'mac', label: 'Une adresse MAC autorisée a probablement été usurpée', detail: 'Le filtrage MAC protège-t-il l’identité du poste ?', correct: false, feedback: 'Le filtrage MAC reste usurpable et ne répond pas à l’absence de contrôle du port. Il ne valide aucune identité.' },
      { id: 'port-auth', label: 'Le port apprend toute MAC faute de contrôle d’accès 802.1X', detail: 'Croisez l’état hostapd avec l’apprentissage du commutateur.', correct: true, feedback: 'Exact. Le commutateur a appris une MAC, mais aucune authentification n’a eu lieu : l’accès au VLAN 11 était implicitement accordé.' },
    ],
    stages: [
      {
        prompt: 'Quelle mesure établit une identité fiable au port Gi0/2 ?',
        actions: [
          { id: 'mac-filter', label: 'Ajouter la MAC observée à une liste de blocage locale', correct: false, risk: 4, availability: 0, log: 'Filtre MAC ajouté pour 00:0c:29:02:d3:16 — l’usurpation reste possible.', consequence: 'Mesure contournable : la MAC seule ne prouve pas l’identité du terminal.' },
          { id: 'dot1x', label: 'Activer IEEE 802.1X avec EAP-PEAP et RADIUS', correct: true, risk: -20, availability: 0, topology: { switch: '802.1X actif · EAP-PEAP', unknown: 'En attente d’identité' }, log: 'Configuration appliquée : 802.1X / EAP-PEAP sur Gi0/2. Accès par défaut refusé.', consequence: 'Le port exige maintenant une authentification avant d’accorder un VLAN de production.' },
          { id: 'dhcp-restart', label: 'Redémarrer DHCP et renouveler le bail de .24', correct: false, risk: 2, availability: -5, log: 'dhcpd redémarré — bail renouvelé, aucune identité vérifiée.', consequence: 'Le renouvellement DHCP n’agit pas sur le contrôle d’accès au port.' },
        ],
      },
      {
        prompt: 'Les politiques sont actives. Quelle validation confirme le résultat attendu ?',
        actions: [
          { id: 'identity-test', label: 'Tester employee@test.local et la machine inconnue via RADIUS', correct: true, risk: -48, availability: 0, vlan: 11, topology: { employee: 'Access-Accept · VLAN 11', unknown: 'Access-Reject · isolée', dc1: '802.1X · RADIUS répond' }, log: 'radclient: employee@test.local → Access-Accept (VLAN 11). Identité inconnue → Access-Reject.', consequence: 'L’employé conserve le VLAN 11 ; le terminal non authentifié est refusé. La voie de contrôle est vérifiée.' },
          { id: 'trust-eap', label: 'Considérer EAP-SUCCESS comme preuve suffisante sans tester l’identité', correct: false, risk: 8, availability: 0, log: 'EAP state=SUCCESS observé — identité et attribution VLAN non vérifiées.', consequence: 'Un état EAP isolé ne confirme ni l’identité attendue ni la politique de VLAN.' },
          { id: 'fail-open', label: 'Autoriser tout terminal en attendant les tests complets', correct: false, risk: 18, availability: 0, log: 'Alerte : politique temporaire Fail-Open appliquée sur Gi0/2.', consequence: 'Fail-Open rétablit l’accès en sacrifiant le contrôle d’identité. Le risque augmente.' },
        ],
      },
    ],
    optimalPath: ['port-auth', 'dot1x', 'identity-test'],
    biases: ['Biais de causalité : confondre l’attribution DHCP avec la cause du défaut de contrôle.', 'Faux sentiment de sécurité : une adresse MAC n’est pas une identité.'],
    debrief: 'L’authentification doit être imposée au port, puis vérifiée avec un test positif et un test négatif. Le résultat attendu est Access-Accept vers le VLAN 11 pour l’employé, Access-Reject pour l’identité inconnue.',
  },
  {
    id: 'spof-blackout',
    number: '02',
    title: 'Blackout à 08h30 : le Piège du SPOF',
    category: 'CONTINUITÉ / PCA',
    difficulty: 'AVANCÉ',
    duration: '6–9 min',
    objective: 'Maintenir les sessions actives, placer les nouveaux arrivants en VLAN 99 et effectuer un failback contrôlé.',
    situation: 'PacketFence (192.168.100.11) répond au ping ICMP, mais les requêtes RADIUS UDP/1812 expirent sous saturation. Les nouveaux employés sont bloqués ; les sessions existantes continuent.',
    telemetry: { risk: 38, availability: 72, rpoLost: false },
    vlan: 11,
    topology: { employee: 'Session existante · VLAN 11', unknown: 'Nouvel arrivant · en attente', switch: 'Sessions actives préservées', dc1: 'ICMP OK · RADIUS saturé', dc2: 'Disponible · 127.0.0.1' },
    logs: [
      { level: 'WARN', source: 'hostapd', text: 'RADIUS server 192.168.100.11:1812 — request timed out (retry 3/3)' },
      { level: 'INFO', source: 'icmp', text: 'ping DC1 (192.168.100.11): 5/5 packets received, 0% packet loss' },
      { level: 'CRIT', source: 'radclient', text: 'Access-Request UDP/1812 — no response from PacketFence (saturation)' },
      { level: 'INFO', source: 'ovs-vsctl', text: 'Gi0/1 active sessions: 20 — VLAN 11 — 0% packet loss' },
      { level: 'WARN', source: 'hostapd', text: 'New station pending authorization — primary RADIUS unavailable' },
      { level: 'NOISE', source: 'journalctl', text: 'ICMP echo reply received from 192.168.100.11 (service health not implied)' },
    ],
    hypotheses: [
      { id: 'dc-down', label: 'PacketFence est complètement hors service', detail: 'Un ping valide prouve-t-il que RADIUS répond ?', correct: false, feedback: 'ICMP confirme seulement la connectivité réseau. Les journaux montrent explicitement des timeouts UDP/1812.' },
      { id: 'spof', label: 'Le service RADIUS primaire est saturé : le ping masque un SPOF applicatif', detail: 'Distinguez disponibilité réseau et disponibilité du service.', correct: true, feedback: 'Exact. DC1 répond à ICMP mais son service RADIUS est indisponible. Le secours local et le VLAN critique sont prévus pour ce cas.' },
      { id: 'active-sessions', label: 'Les sessions actives ont perdu leur autorisation et doivent être réauthentifiées', detail: 'Que disent le VLAN actif et les pertes de paquets ?', correct: false, feedback: 'Les sessions existantes sont en VLAN 11 avec 0 % de perte. Un redémarrage les interromprait sans résoudre le service RADIUS.' },
    ],
    stages: [
      {
        prompt: 'Comment traiter la panne RADIUS sans exposer la production ni couper les sessions ?',
        actions: [
          { id: 'fail-open', label: 'Passer tout le commutateur en Fail-Open', correct: false, risk: 32, availability: 8, log: 'CRIT : Fail-Open global — tout terminal obtient un accès au VLAN 11.', consequence: 'Les nouveaux accès fonctionnent, mais l’accès production est ouvert sans authentification.' },
          { id: 'restart-switch', label: 'Redémarrer immédiatement le commutateur', correct: false, risk: 0, availability: -35, rpoLost: true, log: 'Alerte : redémarrage du commutateur demandé — sessions actives interrompues et données locales non synchronisées.', consequence: 'L’action coupe les sessions saines et expose les données locales non synchronisées à une perte possible.' },
          { id: 'survival-vlan', label: 'Préserver les sessions, basculer sur FreeRADIUS local et VLAN 99 de survie', correct: true, risk: -8, availability: 18, vlan: 99, topology: { unknown: 'VLAN 99 · 192.168.99.1', switch: 'Sessions VLAN 11 préservées · nouveaux en VLAN 99', dc2: 'Secours local actif · 127.0.0.1' }, log: 'hostapd : bascule FreeRADIUS local 127.0.0.1. ovs-nac-hook.sh → nouveaux arrivants VLAN 99 (192.168.99.1). Sessions VLAN 11 préservées, RTO des sessions actives = 0 s.', consequence: 'Continuité sans Fail-Open : les sessions existantes restent en production, les nouveaux arrivants rejoignent le réseau de survie contrôlé.' },
        ],
      },
      {
        prompt: 'Le service de secours protège la continuité. DC1 vient d’être rétabli : quelle vérification précède le retour ?',
        actions: [
          { id: 'failback-now', label: 'Forcer immédiatement tous les ports vers le VLAN 11', correct: false, risk: 8, availability: -8, log: 'Bascule prématurée refusée : santé RADIUS primaire non vérifiée.', consequence: 'Le retour au VLAN de production avant vérification peut réintroduire les timeouts.' },
          { id: 'verify-dc1', label: 'Vérifier la santé RADIUS UDP/1812 et un Access-Request de test', correct: true, risk: -8, availability: 2, topology: { dc1: 'RADIUS rétabli · test Access-Accept', dc2: 'Secours maintenu jusqu’au failback' }, log: 'radclient → DC1 UDP/1812 : Access-Accept. Test de santé RADIUS réussi ; failback autorisé.', consequence: 'La disponibilité du service est confirmée, au-delà d’un simple ping ICMP.' },
          { id: 'stop-survival', label: 'Désactiver le VLAN 99 et attendre que les postes se reconnectent', correct: false, risk: 0, availability: -15, log: 'VLAN 99 désactivé avant restauration des clients — accès interrompu.', consequence: 'Désactiver le réseau de survie avant le retour organisé coupe les utilisateurs encore dépendants.' },
        ],
      },
      {
        prompt: 'Les tests RADIUS de DC1 sont concluants. Comment clore le PCA proprement ?',
        actions: [
          { id: 'controlled-failback', label: 'Exécuter le failback PRA contrôlé vers le VLAN 11', correct: true, risk: -10, availability: 8, vlan: 11, topology: { unknown: 'Réauthentifié · VLAN 11', switch: 'Sessions préservées · failback terminé', dc1: 'Primaire rétabli · RADIUS nominal', dc2: 'Secours prêt · 127.0.0.1' }, log: 'ovs-nac-hook.sh : failback PRA contrôlé. Clients VLAN 99 réauthentifiés puis réintégrés au VLAN 11. RPO = 0.', consequence: 'Le failback suit le rétablissement vérifié de DC1. Les sessions restent continues et aucune perte de données n’est simulée.' },
          { id: 'leave-vlan99', label: 'Laisser durablement tous les nouveaux postes en VLAN 99', correct: false, risk: 0, availability: -5, log: 'VLAN 99 maintenu après restauration du service primaire.', consequence: 'Le mode de survie a rempli son rôle, mais le failback demandé n’a pas été effectué.' },
          { id: 'global-open', label: 'Basculer les postes de survie en Fail-Open vers la production', correct: false, risk: 25, availability: 2, log: 'CRIT : accès Fail-Open activé pour les clients du VLAN de survie.', consequence: 'Une transition non authentifiée contourne les contrôles d’accès de production.' },
        ],
      },
    ],
    optimalPath: ['spof', 'survival-vlan', 'verify-dc1', 'controlled-failback'],
    biases: ['Faux sentiment de sécurité : ping positif confondu avec service RADIUS opérationnel.', 'Biais d’urgence : redémarrer le commutateur malgré des sessions saines.', 'Réflexe Fail-Open : restaurer l’accès au prix de l’exposition du VLAN 11.'],
    debrief: 'La continuité repose sur la préservation des sessions établies, le secours FreeRADIUS local et le VLAN 99 pour les nouveaux arrivants. Un test applicatif RADIUS valide le retour avant le failback PRA.',
  },
  {
    id: 'post-auth-compromise',
    number: '03',
    title: 'Compromission Post-Authentification',
    category: 'RÉPONSE À INCIDENT / RFC 5176',
    difficulty: 'AVANCÉ',
    duration: '4–7 min',
    objective: 'Isoler un poste compromis avec une action ciblée sans impacter les autres utilisateurs du commutateur.',
    situation: 'Le poste 00:0c:29:02:d3:16 est authentifié (EAP state=SUCCESS, VLAN 11), mais des flux latéraux et un volume sortant inhabituel suggèrent une exfiltration.',
    telemetry: { risk: 88, availability: 100, rpoLost: false },
    vlan: 11,
    topology: { employee: 'EAP-SUCCESS · ens34 · VLAN 11', unknown: 'Activité latérale suspecte', switch: '20 postes actifs · VLAN 11', dc1: 'PacketFence · CoA disponible', dc2: 'Secours prêt · 127.0.0.1' },
    logs: [
      { level: 'INFO', source: 'hostapd', text: '00:0c:29:02:d3:16: EAP state=SUCCESS, authorized on VLAN 11' },
      { level: 'WARN', source: 'netflow', text: 'ens34: connexions latérales répétées — volume sortant inhabituel' },
      { level: 'INFO', source: 'ovs-vsctl', text: 'Port ens34 → VLAN 11 — session 802.1X active' },
      { level: 'WARN', source: 'radclient', text: 'Accounting-Stop précédent : Error-Cause = Session-Context-Not-Found (bruit de session expirée)' },
      { level: 'CRIT', source: 'monitor', text: 'Exfiltration suspectée : flux vers plusieurs hôtes internes' },
      { level: 'NOISE', source: 'dhcpd', text: 'Lease 192.168.10.48 renewed — client 00:0c:29:02:d3:16' },
      { level: 'INFO', source: 'hostapd', text: 'Session authorized — aucune vérification comportementale post-authentification' },
    ],
    hypotheses: [
      { id: 'auth-safe', label: 'EAP-SUCCESS confirme un terminal sûr : surveiller sans agir', detail: 'L’authentification initiale prouve-t-elle l’innocuité continue ?', correct: false, feedback: '802.1X valide l’identité au moment de l’accès, pas le comportement ultérieur. Les flux latéraux imposent une réponse.' },
      { id: 'credential', label: 'Le bail DHCP indique probablement un doublon d’adresse IP', detail: 'Le renouvellement de bail explique-t-il les flux latéraux ?', correct: false, feedback: 'Le bail est un indice de bruit. La télémétrie NetFlow et l’alerte de flux latéraux sont les signaux pertinents.' },
      { id: 'compromise', label: 'Poste authentifié mais compromis : révoquer sa session et isoler son port', detail: 'Quelle action limite l’impact sans toucher aux autres ports ?', correct: true, feedback: 'Exact. Une identité valide n’empêche pas une compromission après authentification. La révocation ciblée est proportionnée.' },
    ],
    stages: [
      {
        prompt: 'Quelle action contient l’incident sur le seul port ens34 ?',
        actions: [
          { id: 'wait-lease', label: 'Attendre l’expiration naturelle du bail et de la session 802.1X', correct: false, risk: 15, availability: 0, rpoLost: true, log: 'Surveillance passive maintenue — session VLAN 11 toujours autorisée.', consequence: 'Le contrôle d’accès initial n’est pas réévalué automatiquement assez vite. L’exfiltration continue et expose davantage de données.' },
          { id: 'shutdown-switch', label: 'Couper physiquement le port de distribution partagé', correct: false, risk: -8, availability: -30, log: 'Alerte : port de distribution désactivé — 20 postes affectés.', consequence: 'La coupure arrête le trafic mais impacte 20 employés alors qu’une révocation individuelle est disponible.' },
          { id: 'disconnect', label: 'Envoyer un RADIUS Disconnect-Request RFC 5176 pour cette session', correct: true, risk: -78, availability: -2, vlan: 666, topology: { employee: 'Isolé · ens34 → VLAN 666', unknown: 'Quarantaine · trafic production bloqué', switch: '19 postes en VLAN 11 · ens34 isolé', dc1: 'Disconnect-ACK reçu · session révoquée' }, log: 'radclient → Disconnect-Request (UDP/3799) pour 00:0c:29:02:d3:16. Received Disconnect-ACK. ovs-nac-hook.sh : ens34 → VLAN 666. Production : 100% packet loss depuis le poste isolé.', consequence: 'La session ciblée est révoquée et ens34 placé en VLAN 666. Les autres postes conservent leur service.' },
        ],
      },
    ],
    optimalPath: ['compromise', 'disconnect'],
    biases: ['Faux sentiment de sécurité 802.1X : authentifié ne signifie pas sain.', 'Biais d’inaction : attendre l’expiration naturelle laisse le risque actif.', 'Biais d’impact : couper un port partagé au lieu de cibler la session.'],
    debrief: 'L’authentification 802.1X est un contrôle d’accès à t₀. Une fois le comportement suspect confirmé, RFC 5176 permet de révoquer la session ciblée ; le hook place ens34 en VLAN 666 sans couper le port de distribution.',
  },
];

export function createCustomMission({ title, situation, objective }) {
  const id = `custom-${Date.now()}`;
  const cleanTitle = title.trim();
  const cleanSituation = situation.trim();
  const cleanObjective = objective.trim();

  if (!cleanTitle || !cleanSituation || !cleanObjective) {
    throw new Error('Renseignez le titre, la situation et l’objectif de la mission.');
  }

  return {
    id,
    number: 'LOC',
    title: cleanTitle,
    category: 'MISSION PERSONNALISÉE',
    difficulty: 'PERSONNALISÉE',
    duration: 'À votre rythme',
    objective: cleanObjective,
    situation: cleanSituation,
    telemetry: { risk: 55, availability: 92, rpoLost: false },
    vlan: 11,
    topology: { employee: 'En observation · VLAN 11', unknown: 'À investiguer', switch: 'Contrôle en cours', dc1: 'Opérationnel · RADIUS', dc2: 'Secours prêt' },
    logs: [{ level: 'WARN', source: 'war-room', text: cleanSituation }],
    hypotheses: [
      { id: 'assumption', label: 'Agir sur le premier symptôme visible', detail: 'Vérifiez si le symptôme prouve la cause.', correct: false, feedback: 'Le symptôme seul ne confirme pas la cause racine. Cherchez une preuve convergente.' },
      { id: 'containment', label: 'Tout couper pour réduire immédiatement le risque', detail: 'Évaluez l’impact de service avant une action globale.', correct: false, feedback: 'Une action globale peut créer une panne secondaire. Préférez une mesure ciblée et vérifiable.' },
      { id: 'evidence', label: 'Corréler les indices puis appliquer une réponse ciblée', detail: 'Privilégiez les faits vérifiables et la proportionnalité.', correct: true, feedback: 'Bonne démarche : la réponse s’appuie sur les faits et limite l’effet de bord.' },
    ],
    stages: [{
      prompt: 'Choisissez une action proportionnée et vérifiable.',
      actions: [
        { id: 'rush', label: 'Appliquer une correction rapide sans vérifier la cause', correct: false, risk: 8, availability: -8, log: 'Action rapide sans validation préalable — impact secondaire à surveiller.', consequence: 'La correction peut masquer le symptôme sans résoudre la cause.' },
        { id: 'targeted', label: 'Isoler le périmètre concerné, vérifier le résultat et consigner', correct: true, risk: -30, availability: -2, log: 'Réponse ciblée exécutée. Vérification post-action réussie ; décision consignée.', consequence: 'L’action limite l’exposition et confirme son effet par une vérification.' },
        { id: 'ignore', label: 'Classer l’alerte comme bruit et clore l’incident', correct: false, risk: 12, availability: 0, log: 'Alerte classée sans preuve de faux positif.', consequence: 'La clôture sans vérification laisse la cause potentielle active.' },
      ],
    }],
    optimalPath: ['evidence', 'targeted'],
    biases: ['Biais d’urgence : privilégier la vitesse sans vérification.', 'Biais de confirmation : classer un signal gênant comme bruit.'],
    debrief: 'Une démarche solide distingue faits et hypothèses, limite l’action au périmètre confirmé, puis vérifie son effet.',
    custom: true,
  };
}
