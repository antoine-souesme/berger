# Vue agent pilotée directement (Agent SDK)

Demande d'Antoine du 6 décembre 2026 : « je trouve que notre interface est trop
pénible à utiliser avec des trucs que je dois encore faire dans le terminal ».
Fait suite à la comparaison avec t3code, VS Code et MonoCode (même jour). Prend
la suite de `2026-12-03-vue-agent-design.md`, dont l'apparence et la plupart des
comportements restent. Les mots suivis de « (choix) » sont proposés par Claude,
à valider.

## Pourquoi

Aujourd'hui, Claude Code tourne dans un terminal du core et la vue agent fait
semblant d'être Antoine : elle lit l'écran pour reconnaître une question, tape
des touches pour répondre, change le modèle en naviguant dans un menu. Tout ce
qu'elle ne reconnaît pas (écran inhabituel, menu nouveau, question mal lue)
renvoie Antoine au terminal. Chaque version de Claude Code peut casser cette
lecture.

t3code, VS Code et MonoCode ne lisent jamais d'écran : ils lancent Claude
eux-mêmes et lui parlent en messages structurés. Une autorisation arrive comme
un message, la réponse repart comme un message. C'est ce que veut Antoine.

## But

- Dans la vue agent, Antoine n'a plus jamais besoin du terminal pour piloter
  Claude : autorisations, questions, commandes, modèle, effort, mode, arrêt,
  reprise d'une conversation.
- Les agents survivent à Berger : fermer, relancer ou réinstaller Berger
  (`npm run install-app`) n'arrête pas un agent au travail.
- Les agents restent dans la liste des agents de Berger et de l'app Herdr, avec
  leur état (au travail, bloqué, fini), et les notifications marchent comme
  avant.
- Un bouton « Ouvrir dans le terminal » reprend la même conversation dans le
  vrai Claude Code du panneau, et un bouton fait le chemin inverse.

## Ce que ce n'est pas

- Pas une liste de toutes les conversations passées, pas d'historique propre à
  Berger (pas de base de données) : les journaux de Claude Code restent la seule
  mémoire.
- Pas de vue partagée en direct entre la vue agent et un terminal : à un moment
  donné, une conversation est soit dans la vue agent, soit dans le terminal.
- Pas d'autres agents que Claude Code (Codex, etc.).
- Pas de machines distantes (`hc machine`) dans cette étape.
- Pas de distribution : Berger reste l'outil personnel d'Antoine (voir
  Contraintes).

À éviter absolument (même si « ça marche ») : garder deux façons de piloter
Claude dans la vue agent (lecture d'écran et messages), qui doubleraient les
cas à vérifier.

## Approches étudiées

1. **Claude lancé par Berger lui-même** (comme t3code et MonoCode). Simple, mais
   chaque fermeture ou réinstallation de Berger arrête les agents au travail ;
   ils n'apparaissent plus dans la liste des agents ni dans l'app Herdr.
2. **Claude lancé par un petit programme, « l'hôte », qui tourne dans un
   terminal du core ; Berger se branche à l'hôte.** Plus de travail, mais les
   agents survivent à Berger et gardent leur place dans la liste. **Choisie par
   Antoine** (6 décembre 2026), parce qu'il réinstalle souvent Berger.
3. Garder la lecture d'écran et l'améliorer : écartée, c'est la source du
   problème.

L'hôte parle à Claude par l'Agent SDK (`@anthropic-ai/claude-agent-sdk`), comme
t3code et VS Code (validé par Antoine). MonoCode réécrit le même échange à la
main ; inutile ici.

## Comment ça marche

### L'hôte

- Un programme Node livré avec Berger, lancé dans le terminal du panneau, au
  premier plan de son shell. Il tourne avec le Node d'Electron de Berger
  (`ELECTRON_RUN_AS_NODE=1`), pour ne rien demander d'installer (choix).
- Il lance Claude Code par `query()` de l'Agent SDK, en entrée continue (une
  file de messages), avec le `claude` installé d'Antoine
  (`pathToClaudeCodeExecutable`, cible de `~/.local/bin/claude`), pour garder les
  mises à jour automatiques de Claude Code et la pastille « Mise à jour »
  (choix). Réglages chargés comme Claude Code : utilisateur, projet, local
  (`settingSources`), donc skills, hooks, CLAUDE.md et permissions d'Antoine
  restent actifs.
- Une seule conversation par hôte, donc par panneau.
- L'hôte annonce son état au core par les rapports OSC 7501 (`idle`, `working`,
  `blocked` avec `kind` `permission` ou `question`, `done`, `error`) : la liste
  des agents, l'app Herdr et les notifications de Berger le voient comme un
  agent (vérifié dans `hc schema` : l'état vient uniquement de ces rapports).
- Ce qu'il affiche dans son terminal, pour qui le regarde dans l'app Herdr ou
  par `hc attach` : une ligne de titre (compte, dossier, conversation) et une
  ligne par tour (« Message reçu », « Autorisation demandée : Bash », « Fini »),
  rien de plus (choix). Pas de Ctrl-C qui casse tout : Ctrl-C arrête le tour,
  comme Échap dans la vue (choix).
- Ce qui est tapé ou collé dans son terminal part à Claude comme un message
  (choix, pour ne pas casser le travail entre agents) : les `hc send`, les
  rapports des agents lancés par `hc run` (`<hc from="…">`), et ce qu'Antoine
  taperait par l'app Herdr ou `hc attach`. Ces messages s'affichent dans la vue
  comme les autres. Échap (et `hc interrupt`) arrête le tour.
- Les autorisations et les questions ne se règlent que dans Berger (décidé par
  Antoine le 6 décembre 2026 : « ça peut attendre Berger »). Pendant qu'une
  autorisation attend, le terminal de l'hôte affiche « Autorisation en attente :
  ouvrir Berger pour répondre », et un texte qui y arrive est gardé jusqu'à la
  réponse, puis envoyé (choix).
- Berger se branche à l'hôte par une prise locale (socket Unix) dont le chemin
  est posé en étiquette sur le terminal (`hc label`), avec une version du
  protocole (choix). Plusieurs fenêtres ou un Berger relancé peuvent se
  rebrancher à tout moment ; à chaque branchement, l'hôte renvoie tout son état
  courant (question en attente, mode, modèle…).
- Si la version du protocole ne correspond pas (Berger mis à jour, hôte ancien) :
  la vue le dit et propose de relancer l'hôte quand Claude est au repos ; la
  relance reprend la même conversation (choix).

### Ce que la vue affiche, et d'où ça vient

- La conversation continue de venir du journal de Claude Code
  (`<compte>/projects/<dossier>/<session>.jsonl`), relu comme aujourd'hui par
  `src/shared/conversation.ts` (choix). Les sessions lancées par le SDK écrivent
  le même journal. Ça garde tel quel tout ce qui en dépend : outils, diffs
  (`structuredPatch`), sous-agents, commandes en arrière-plan, groupes,
  recherche, épingle.
- L'hôte donne tout ce que le journal n'a pas, en messages : l'identifiant de la
  session, au travail ou au repos, la question ou l'autorisation en attente, le
  mode, le modèle, l'effort, la liste des commandes (`supportedCommands`), les
  limites d'usage (`rate_limit_event`) et le contexte, les erreurs.
- Les réponses continuent d'arriver par blocs entiers (pas lettre par lettre),
  comme dans la spec du 3 décembre.

## Ce qui change pour Antoine, point par point

Les numéros renvoient à la spec du 3 décembre.

### Lancer (point 6)

- L'écran de départ reste : un bouton par compte et le dossier du panneau. Un
  clic lance l'hôte dans le shell du panneau, avec ce compte, puis la
  conversation s'affiche.
- Même règle de compte qu'aujourd'hui : `~/.claude` sans variable
  `CLAUDE_CONFIG_DIR` (sinon sa connexion n'est pas retrouvée, vérifié), les
  autres avec (`src/shared/comptes.ts`).
- Le shell doit être à son invite et vide, comme aujourd'hui.

### La bascule (point 1)

- Un panneau où tourne l'hôte montre la vue agent. L'icône terminal devient
  « Ouvrir dans le terminal » : Claude doit être au repos ; l'hôte s'arrête
  proprement, le shell revient, Berger y tape `claude --resume <session>` avec
  le même compte (`commandeReprise`), et le panneau montre le terminal.
- Un panneau où tourne Claude Code dans le terminal (lancé par `hc run`, depuis
  l'app Herdr, ou une session ouverte avant ce changement) : la vue agent garde
  sa conversation en lecture seule, suivie par le journal comme aujourd'hui
  (processus au premier plan, `sessions/<pid>.json`) ; décidé par Antoine le
  6 décembre 2026. À la place du champ : un bandeau « Claude tourne dans le
  terminal » avec « Reprendre dans la vue agent ». Claude doit être au repos ;
  Berger le quitte, attend le shell, et lance l'hôte sur la même session (même
  mécanique que la relance du point 10). La vue n'y lit plus l'écran et n'y tape
  plus rien : pas de carte d'autorisation, pas de sélecteurs.
- Un clic sur un agent `hc run` dans la liste des agents montre donc sa
  conversation en lecture seule, comme aujourd'hui.
- Le réglage « vue par défaut » ne sert plus qu'à choisir ce que lance l'écran
  de départ par défaut et ce que montre un panneau de shell (choix). À revoir
  avec Antoine au premier essai.

### La conversation (point 2)

- `↵` envoie à l'hôte, qui pousse le message dans la file de Claude. Pendant
  que Claude travaille, un message part tout de suite et Claude le prend au
  prochain arrêt entre deux outils, comme dans Claude Code (choix) ; la file
  actuelle (« Reprendre », « Forcer ») est remplacée par ça. Le message reste
  grisé jusqu'à ce qu'il apparaisse dans le journal ; s'il est refusé, il
  revient dans le champ.
- Arrêter : bouton carré ou Échap, l'hôte interrompt le tour (`interrupt()`).
- Autorisations : la carte vient de `canUseTool`. Boutons : Autoriser, Toujours
  autoriser (règle proposée par Claude Code dans `suggestions`, enregistrée
  comme il le ferait), Refuser, et Refuser avec un mot pour Claude (choix). Plus
  de renvoi au terminal.
- Questions (`AskUserQuestion`, cases à cocher comprises) : la carte vient de la
  question elle-même ; les réponses repartent dans `updatedInput.answers`.
- Fin d'un plan (`ExitPlanMode`) : une carte montre le plan avec les mêmes choix
  que Claude Code à ce moment-là (un bouton par mode de départ proposé, par
  exemple auto ou valider chaque modification), et « Continuer à planifier »
  avec un mot (choix). Le bouton choisi règle le mode puis laisse Claude partir.
- Confiance d'un dossier : plus d'écran de confiance à gérer ; l'hôte ne se lance
  que dans un dossier choisi par Antoine (choix).

### Commandes (point 9)

- « / » liste les commandes données par l'hôte (skills, plugins, commandes du
  projet), plus celles que Berger fait lui-même.
- Faites par Berger avec l'hôte : `/clear` (nouvelle conversation, la vue repart
  de zéro), `/resume` (écran actuel ; l'hôte reprend la conversation choisie),
  `/restart` (l'hôte se relance sur la même conversation), `/permissions` (écran
  actuel, inchangé), `/model`, `/effort` (les sélecteurs sous le champ).
- `/usage` : remplacé par les jauges, nourries par l'hôte (choix). L'écran
  `/usage` actuel, qui lisait le panneau de Claude Code, disparaît.
- Les autres commandes partent telles quelles comme message (`/compact`, skills,
  commandes personnelles). Une commande intégrée à l'interface de Claude Code
  qui n'a pas de sens sans elle (écran plein) est retirée de la liste ; la liste
  exacte est à dresser au moment de construire.

### Modèle, effort, mode (point 9)

- Changés d'un clic, à chaud, par l'hôte (`setModel`, `setPermissionMode`, et ce
  que le SDK offre pour l'effort) ; plus besoin que Claude soit au repos, sauf si
  le SDK impose une relance (alors seulement au repos, et la vue le dit).
- Toujours pour la session seulement, jamais le choix par défaut d'Antoine.

### Jauges (point 4)

- Aujourd'hui elles viennent de la ligne d'état de Claude Code
  (`scripts/ligne-etat.sh`), qui ne tourne pas sous le SDK. Elles viendront de
  l'hôte : contexte d'après l'usage des réponses, 5 h et semaine d'après
  `rate_limit_event` (choix). Même apparence, mêmes seuils.
- Si le SDK ne donne pas une valeur, la jauge est absente, comme aujourd'hui.

### Sous-agents, commandes en arrière-plan (points 5 et 12)

- Lus dans le journal comme aujourd'hui.
- Arrêter une commande en arrière-plan : par l'hôte (`stopTask`) si le SDK le
  permet, sinon la règle actuelle, adaptée : le processus doit descendre du
  Claude lancé par l'hôte (choix).

### Mise à jour de Claude Code (point 10)

- La pastille reste. Un clic relance l'hôte sur la même conversation, au repos,
  ce qui prend le nouveau `claude`.

### Joindre des fichiers (point 3)

- Les chemins partent avec le message comme aujourd'hui ; les images peuvent
  partir comme images (base64) plutôt que comme chemins (choix, si le SDK le
  permet simplement).

## Contraintes

- **Abonnement.** L'Agent SDK lance le `claude` installé, qui garde la connexion
  et l'abonnement de chaque compte : ça marche techniquement. Mais la doc
  d'Anthropic (Agent SDK, « Get started ») dit qu'une application tierce ne doit
  pas proposer la connexion claude.ai sans leur accord. Berger reste un outil
  personnel, jamais distribué ; Antoine en est informé (6 décembre 2026).
- Ne jamais toucher aux terminaux d'Antoine pendant les essais : spaces de test
  seulement, comme le dit `CLAUDE.md`.
- Ne rien changer dans `~/.config/herdr-app/` ni dans le mod `antoine`.
- Règles dans des modules purs testés à part (protocole entre Berger et l'hôte,
  traduction des demandes du SDK en cartes, choix des boutons).
- Textes de l'interface en français, avec les accents.
- L'hôte ne doit jamais faire perdre une conversation : en cas de doute (version,
  erreur), il s'arrête proprement et la conversation se reprend par `--resume`.

## Ce qui reste au constructeur

- La forme exacte des messages entre Berger et l'hôte, et le chemin de la prise.
- Le format exact des rapports OSC 7501 (à lire dans le manuel de herdr-core ou
  en observant Claude Code).
- Ce que le SDK offre pour l'effort, l'arrêt d'une commande en arrière-plan, les
  limites d'usage : à vérifier dans la doc du SDK au moment de construire, puis
  noter dans un bilan ce qui manque.
- Comment empaqueter l'hôte et le SDK dans `Berger.app`.
- Le détail du code de lecture d'écran et de frappe à retirer (`lireChoix`,
  `lireMode`, touches de `agent-envoi.ts`…), une fois l'hôte en place. Le suivi
  du journal d'un Claude en terminal reste (lecture seule).
- Le scénario `agent` (`src/main/scenario-agent.ts`) à réécrire pour l'hôte.

## Comment on saura que c'est fini

Vu dans l'application lancée, dans un space de test :

- lancer depuis l'écran de départ avec chaque compte ;
- une autorisation, une question à cases à cocher et une fin de plan réglées
  dans la vue, sans jamais ouvrir le terminal ;
- un message envoyé pendant que Claude travaille, pris au bon moment ;
- modèle, effort et mode changés pendant la conversation ;
- `/clear`, `/resume`, `/restart`, une skill ;
- un `hc send` vers le terminal de l'hôte, reçu par Claude et affiché dans la
  vue ;
- un agent lancé par `hc run claude` montré en lecture seule, puis repris dans
  la vue agent ;
- Berger quitté et relancé pendant un tour : le tour continue, la vue se
  rebranche et montre la question en attente s'il y en a une ;
- l'agent dans la liste avec le bon état, et une notification quand il attend ;
- « Ouvrir dans le terminal » puis « Reprendre dans la vue agent » sur la même
  conversation, sans rien perdre.
