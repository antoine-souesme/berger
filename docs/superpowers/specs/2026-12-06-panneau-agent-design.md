# Panneau d'agent sans terminal

Demande d'Antoine du 6 décembre 2026, après avoir essayé la vue agent pilotée par
l'hôte (PR #25, spec `2026-12-06-vue-agent-sdk-design.md`) : « le comportement
est très bizarre, je pense qu'il faut complètement supprimer le terminal qui
tourne en fond ; quand on ouvre un panneau, on choisit entre un terminal et une
vue agent (avec choix du compte) ». Cette spec remplace la partie « hôte dans un
terminal » de la spec du même jour. L'apparence et les comportements de la vue
agent décrits par les specs du 3 et du 6 décembre restent, sauf ce qui est dit
ici. Les mots suivis de « (choix) » sont proposés par Claude, à valider.

## Pourquoi

Avec la PR #25, un panneau d'agent est un terminal où tourne un programme caché
(l'hôte) qui pilote Claude. Antoine trouve ce mélange bizarre : un terminal qu'il
ne voit pas, des lignes de l'hôte quand il bascule, un shell qui doit être vide
pour lancer. Il veut deux sortes de panneaux bien séparées : un terminal, ou un
agent.

## But

- À l'ouverture de chaque panneau (découpage, nouvel onglet, nouveau space), un
  écran de choix : « Terminal », ou « Agent » avec un bouton par compte de Claude
  Code.
- Un panneau d'agent n'a aucun terminal derrière lui. Berger pilote Claude
  lui-même par l'Agent SDK, avec tout ce que la PR #25 a apporté : autorisations,
  questions, fins de plan, messages pendant le travail, modèle, effort, mode,
  commandes, jauges.
- Un Claude Code lancé dans un terminal (à la main, par `hc run`, depuis l'app
  Herdr) retrouve exactement la vue agent d'avant la PR #25 : bascule entre le
  terminal et la vue, lecture de l'écran et frappe des touches pour répondre aux
  autorisations et questions, file « Reprendre » / « Forcer », écran `/usage`
  (décidé par Antoine le 6 décembre 2026).

## Ce que ce n'est pas

- Les agents ne survivent pas à Berger : quitter, relancer ou réinstaller Berger
  (`npm run install-app`) arrête les Claude des panneaux d'agent ; à la
  réouverture, chaque panneau reprend sa conversation, au repos (décidé par
  Antoine : « on améliorera si besoin plus tard »).
- Un panneau d'agent n'est pas un terminal du core : il n'apparaît ni dans l'app
  Herdr comme agent, ni dans `hc` (`hc list`, `hc send`, `hc interrupt`,
  `hc wait`). Un Claude de panneau d'agent qui lance des agents par `hc run` ne
  reçoit pas leurs rapports `<hc from="…">`, faute de terminal parent (accepté
  par Antoine avec « je veux effectivement tout ça »).
- Pas de passage d'un Claude de terminal vers un panneau d'agent (pas de
  « Reprendre dans la vue agent »).
- Pas de nouvelle mémoire des conversations : les journaux de Claude Code
  restent la seule.
- Pas d'autre agent que Claude Code, pas de machines distantes.

À éviter absolument : un panneau d'agent qui dépend d'un terminal d'une façon ou
d'une autre (shell caché, programme lancé dans un shell, prise Unix vers un
programme à part).

## Approches étudiées

1. **Berger pilote Claude lui-même, dans son processus principal.** La logique de
   l'hôte (`src/hote/hote.ts`, déjà testée avec un faux SDK) est reprise telle
   quelle et appelée directement par le processus principal de Berger ; la prise
   Unix et le terminal disparaissent. Claude tourne quand même à part : l'Agent
   SDK le lance comme un programme séparé. **Choisie** : c'est ce que font
   t3code, VS Code et MonoCode (Claude piloté par la partie de l'app qui tourne
   en arrière-plan, arrêté avec l'app ; Antoine : « on fait comme les autres app
   populaires font »).
2. Un programme séparé par agent, lancé par Berger et arrêté avec lui : garde la
   prise et le rebranchement pour rien, puisqu'il meurt avec Berger. Écartée.
3. Le programme de l'hôte qui tourne seul en arrière-plan, sans terminal, et
   survit à Berger : proposé par Claude, refusé par Antoine pour l'instant
   (« la 1, on améliorera si besoin plus tard »). La séparation entre la logique
   de l'hôte et le processus principal doit rester assez nette pour y venir un
   jour sans tout réécrire (choix).

## Comment ça marche

### L'écran de choix d'un nouveau panneau

```
        Ouvrir dans ce panneau
   [ ▸ Terminal                    ]   ← choisi d'office, Entrée suffit
   [ ◆ Agent · ~/.claude           ]
   [ ◆ Agent · ~/.claude-antoine   ]
        ~/dev/playground/berger
```

- Il s'affiche dans chaque panneau créé par Berger : découpage (⌘D, ⇧⌘D, menu du
  clic droit), nouvel onglet, nouveau space, et le premier panneau d'un
  workspace créé. Les terminaux que d'autres lancent (`hc run` avec les
  étiquettes, l'app Herdr) arrivent tels quels, sans écran de choix.
- « Terminal » est choisi d'office : Entrée lance un terminal comme aujourd'hui.
  Flèches haut et bas pour changer, Entrée pour lancer, Échap pour fermer le
  panneau vide (choix). Un clic sur un bouton lance directement.
- Le dossier affiché est celui où le terminal ou l'agent sera lancé : celui du
  panneau qui avait le clavier, ou celui du space (`dossierDuClavier`).
- Les comptes sont ceux que l'écran de départ actuel trouve
  (`berger:agent-comptes`, `src/shared/comptes.ts`). Le dernier compte choisi est
  en tête de la liste des agents, comme aujourd'hui.
- Tant que rien n'est choisi, le panneau n'a ni terminal ni agent : il est rangé
  dans le document comme un panneau de mod en attente (voir plus bas). Le
  fermer ne tue rien.
- Le réglage « Vue par défaut » (Réglages → Vue agent, `vueAgent.vueParDefaut`)
  est supprimé, sans réglage qui le remplace (décidé par Antoine le 6 décembre
  2026 : « la vue par défaut des paramètres, tu peux la supprimer »). « Terminal »
  est toujours choisi d'office dans l'écran de choix, et un terminal où tourne
  Claude Code s'affiche d'abord en terminal ; la bascule montre la vue agent. Une
  valeur `vueParDefaut` déjà écrite dans `reglages.json` est ignorée.

### Où est rangé un panneau d'agent

- La disposition d'un onglet est dans le document `herdr-app` du core, partagé
  avec l'app Herdr. Un bloc y contient soit un terminal
  (`content.terminal`), soit un mod (`content: { mod, props }`), et l'app Herdr
  garde les panneaux de mod avec leur onglet (manuel :
  `~/.config/herdr-app/AGENTS.md`, « A pane is a terminal on screen, or a mod »).
- Un panneau d'agent est un bloc de mod : `content: { mod: "berger-agent",
  props: { compte, dossier, session } }`, où `compte` est le dossier du compte
  (`~/.claude`…), `dossier` le dossier de travail, et `session` l'identifiant de
  la conversation dès que Claude l'a donné (choix pour les noms). L'écran de
  choix en attente est un bloc `content: { mod: "berger-nouveau", props:
  { dossier } }` (choix).
- `src/shared/arbre.ts`, `document.ts` et `spaces.ts` traitent déjà les blocs ;
  ce qui suppose « un bloc = un terminal » (actions de découpage, de fermeture,
  de déplacement, `placeDe`, `terminauxRetires`, colonne des agents, focus) doit
  accepter ces deux mods.
- L'app Herdr ne connaît pas ces mods : elle y montrera un panneau de mod
  inconnu. C'est accepté ; ne rien installer dans `~/.config/herdr-app/`.
- Un onglet ou un space qui ne contient que des panneaux d'agent ou des écrans de
  choix doit rester en vie, garder son nom et son dossier. À vérifier d'abord
  (Berger et l'app Herdr ouverts) ; si le core ou l'app Herdr ne le garde pas
  faute de terminal, Berger écrit lui-même dans le document ce qui manque (nom,
  dossier du space), toujours par `ecrireDoc` (choix). Jamais de terminal de
  secours. Noter le résultat dans le bilan.

### Deux Berger ouverts en même temps

- La version installée et `npm run dev` tournent souvent ensemble et lisent le
  même document : chacun voit tous les panneaux d'agent. Un panneau d'agent
  appartient au Berger qui l'a créé : `props.berger` porte le nom de son dossier
  de données (`Berger` ou `Berger-dev`) (choix).
- Seul ce Berger-là lance son Claude. L'autre montre la conversation en lecture
  seule (lue dans le journal), avec à la place du champ « Piloté par Berger
  (développement) » ou « Piloté par Berger », sans bouton pour le reprendre
  (choix). Ainsi, jamais deux Claude sur la même conversation.
- Dans la colonne de l'autre Berger, ce panneau apparaît au repos, sans son ni
  notification (choix).
- Un scénario lancé avec `BERGER_DONNEES=<dossier à part>` crée des panneaux qui
  portent ce nom-là : la version installée ne les pilote donc jamais.

### Faire tourner Claude dans Berger

- Le processus principal garde un agent par panneau d'agent, repéré par l'id du
  bloc. Chaque agent est une instance de la logique actuelle de l'hôte
  (`creerHote`) : `query()` de l'Agent SDK en entrée continue, le `claude`
  installé d'Antoine (`pathToClaudeCodeExecutable`), `settingSources`
  utilisateur, projet et local, même règle de compte (`~/.claude` sans
  `CLAUDE_CONFIG_DIR`).
- Les ordres et nouvelles qui passaient par la prise (`src/shared/hote.ts` :
  `Ordre`, `Nouvelle`, `EtatHote`) passent désormais par des appels directs dans
  le processus principal, puis par l'IPC vers la fenêtre comme aujourd'hui
  (choix : garder ces types, ils décrivent déjà bien l'échange).
- Ce qui disparaît : `src/hote/index.ts` (entrée en terminal, prise Unix,
  rapports OSC 7501, lignes de titre et d'événement, lecture de la saisie du
  terminal), `src/main/hote-client.ts`, `src/shared/terminal-hote.ts`, la
  deuxième entrée de construction `out/main/hote.js`, le lancement par
  `ELECTRON_RUN_AS_NODE`. Ce qui en reste utile est gardé ailleurs (par exemple
  l'état au travail / bloqué / fini, qui ne passe plus par l'OSC 7501).
- Lancement paresseux (choix) : un panneau d'agent ouvert depuis l'écran de choix
  lance Claude tout de suite ; un panneau retrouvé au démarrage de Berger montre
  sa conversation (lue dans le journal) au repos, et ne relance Claude, avec
  `resume`, qu'au premier message, changement de réglage ou commande qui en a
  besoin. Ainsi, rouvrir Berger avec dix panneaux d'agent ne lance pas dix
  Claude.
- Fermer un panneau d'agent arrête son Claude. S'il travaille ou attend une
  réponse, Berger demande d'abord confirmation (choix).
- Quitter Berger (⌘Q, mise à jour, `npm run install-app`) arrête tous les Claude.
  Si l'un travaille, ⌘Q demande confirmation, une seule fois pour tous (choix) ;
  `install-app` ne demande rien.
- Recharger la fenêtre (développement) n'arrête pas les Claude : ils sont dans le
  processus principal, la fenêtre se rebranche et reçoit l'état courant.

### L'état de l'agent, la colonne et les notifications

- Aujourd'hui, la colonne des agents, les sons et les notifications viennent des
  états que le core donne pour ses terminaux (rapports OSC 7501). Un panneau
  d'agent n'a pas de terminal : Berger fournit lui-même son état (au repos, au
  travail, bloqué sur une autorisation ou une question, fini, erreur), avec la
  même règle que l'hôte (`etatCoreDe`), et le mélange à ceux du core.
- Le panneau d'agent apparaît dans la colonne des agents comme un agent de
  terminal : même place dans son space, même icône, même tri, même clic qui
  l'affiche, mêmes sons et notifications quand il attend ou a fini.
- Le titre du panneau (bandeau) : le nom du compte et le sujet de la
  conversation, comme le titre que Claude Code donne à son terminal (choix).

### Le panneau d'agent

- Il montre la vue agent telle que la PR #25 l'a faite, sans le bandeau de
  lecture seule ni l'écran de départ (remplacé par l'écran de choix), et sans
  icône de bascule vers un terminal.
- « Ouvrir dans le terminal » (menu du panneau ou du bandeau) : Claude doit être
  au repos ; Berger arrête ce Claude, remplace le bloc par un terminal lancé
  dans le même dossier, et y tape `claude --resume <session>` avec le même
  compte (`commandeReprise`). Le panneau devient un terminal ordinaire, avec la
  vue agent d'avant la PR #25.
- Les commandes faites par Berger restent (`/clear`, `/resume`, `/restart`,
  `/permissions`, `/model`, `/effort`) ; `/restart` et la pastille de mise à
  jour relancent le Claude du panneau sur la même conversation.
- `/clear` et `/resume` changent la conversation du panneau : `props.session`
  suit, pour que la réouverture de Berger reprenne la bonne.

### Un Claude dans un terminal : la vue d'avant la PR #25

- Tout ce que la PR #25 a retiré pour les terminaux revient, tel qu'il était au
  commit `3b0b548` (develop juste avant la fusion de la PR #25) : la bascule
  terminal / vue agent, la lecture de l'écran (`lireChoix`, `lireMode`), la
  frappe des touches (`agent-envoi.ts`, `agent-reglage.ts`), la file
  « Reprendre » / « Forcer », l'écran `/usage`, les jauges lues par la ligne
  d'état, `src/shared/conversation.ts`.
- L'écran de départ dans un shell (boutons de compte qui lançaient Claude dans le
  terminal) ne revient pas : l'écran de choix le remplace (choix). La bascule ne
  s'affiche donc que dans un terminal où Claude Code tourne déjà.
- Ce qui a été amélioré depuis pour les deux vues (apparence des cartes, jauges)
  peut être partagé, tant que le comportement d'un Claude de terminal reste
  celui d'avant.
- Les terminaux où tourne encore un hôte lancé par la version de la PR #25 :
  Berger ne les reconnaît plus, ils s'affichent comme des terminaux ordinaires ;
  Ctrl-C ou la fermeture du panneau les arrête (choix ; rien à migrer).

## Contraintes

- Abonnement : comme dans la spec du 6 décembre, Berger reste un outil
  personnel, jamais distribué.
- Ne jamais toucher aux terminaux ni aux spaces d'Antoine pendant les essais :
  spaces de test seulement (`CLAUDE.md`). Un space de test qui ne contient que
  des panneaux d'agent doit pouvoir être fermé par le scénario.
- Ne rien changer dans `~/.config/herdr-app/` ni dans le mod `antoine`.
- Le document `herdr-app` est partagé avec l'app Herdr : toujours l'écrire par
  `ecrireDoc` (relecture en cas de conflit), jamais l'écraser.
- Règles dans des modules purs testés à part : place des blocs de mod dans
  l'arbre et le document, état d'un panneau d'agent pour la colonne, choix par
  défaut de l'écran de choix.
- Textes de l'interface en français, avec les accents.
- Ne jamais perdre une conversation : en cas de doute, Claude s'arrête et la
  conversation se reprend par `resume`.

## Ce qui reste au constructeur

- La façon de ramener le code d'avant la PR #25 pour les terminaux sans perdre
  ce que la PR a apporté au panneau d'agent (fichiers partagés comme
  `agent.ts`, `vue-agent.ts`, `jauges.ts`, `ecran-agent.ts`).
- Les noms exacts des mods et des champs de `props`.
- Le branchement exact entre le processus principal et la logique de l'hôte, et
  ce qui reste de `src/shared/hote.ts`.
- La façon de faire apparaître les panneaux d'agent dans la colonne et les
  notifications à côté des agents du core.
- Le scénario `agent` (`src/main/scenario-agent.ts`) : à réécrire pour l'écran de
  choix et le panneau d'agent, et à compléter par les étapes d'avant la PR #25
  pour un Claude de terminal (frappe, bascule, `/usage`) ; `CLAUDE.md` à mettre
  à jour en conséquence.
- Le bilan `docs/notes/` et la ligne de `docs/suivi/ROADMAP.md`.

## Comment on saura que c'est fini

Vu dans l'application lancée, dans un space de test :

- un découpage, un nouvel onglet et un nouveau space montrent l'écran de choix ;
  Entrée lance un terminal ; un bouton d'agent lance Claude avec chaque compte ;
- aucun terminal du core n'est créé pour un panneau d'agent (`hc list` le
  montre) ;
- dans un panneau d'agent : une autorisation, une question à cases à cocher et
  une fin de plan réglées dans la vue ; un message envoyé pendant le travail ;
  modèle, effort et mode changés ; `/clear`, `/resume`, `/restart`, une skill ;
- le panneau d'agent dans la colonne, avec le bon état, et une notification
  quand il attend ;
- Berger quitté puis relancé : les panneaux d'agent sont à leur place, avec leur
  conversation, et le premier message la continue ;
- un onglet qui ne contient qu'un panneau d'agent survit à la relance ;
- « Ouvrir dans le terminal » reprend la même conversation dans un terminal ;
- un Claude Code lancé dans un terminal : bascule, carte d'autorisation réglée
  par la frappe des touches, file « Reprendre » / « Forcer », `/usage`, comme
  avant la PR #25 ;
- `npm test` et `npm run typecheck` passent.
