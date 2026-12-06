# Vue agent : ce que Claude dit en direct

Demande d'Antoine du 6 décembre 2026, après la liste de ce que l'Agent SDK permet
et que Berger ne fait pas encore (points 2, 4, 5, 6, 7 et 8 de cette liste ;
« A faire : 1 2 3 4 5 6 7 8 13 16 19 20 21 22 23 »). Première de trois specs,
faites l'une après l'autre : celle-ci (le direct), puis le retour en arrière et
le démarrage rapide (points 1 et 3), puis les écrans et commandes (13, 16, 19 à
23). Les mots suivis de « (choix) » sont proposés par Claude, à valider.

## Pourquoi

Antoine veut que le panneau d'agent fasse ce que fait Claude Code dans un
terminal, pour ne plus avoir à y retourner. Aujourd'hui, la vue agent ne montre
que ce que Claude écrit dans son journal sur le disque (`src/shared/conversation.ts`,
lu par `src/main/agent.ts`) : tout ce que Claude n'annonce qu'en direct se perd
(texte en cours d'écriture, nouvel essai après une surcharge, temps écoulé d'un
outil, refus automatique), et on ne peut pas mettre une commande longue de côté.

## But

1. **Texte au fil de l'eau** (point 4). La réponse de Claude s'écrit pendant
   qu'il la produit, au lieu d'arriver par blocs entiers.
2. **Nouvel essai visible** (point 5). Quand l'API est surchargée ou en erreur et
   que Claude réessaie, la vue le dit.
3. **Avancement des outils longs** (point 6). Le temps écoulé d'un outil en
   cours, et un résumé régulier de ce que fait chaque sous-agent.
4. **Refus automatique visible** (point 7). Quand une règle ou le mode refuse un
   outil sans rien demander, la vue le dit.
5. **Mettre une commande en arrière-plan** (point 2). Une commande ou un
   sous-agent qui bloque le tour passe en arrière-plan, et la conversation
   reprend la main (le ⌃B de Claude Code).
6. **Images envoyées directement** (point 8). Une image jointe part comme une
   image, pas seulement comme un chemin.

## Ce que ce n'est pas

- Rien pour un Claude Code lancé dans un terminal : il reste un terminal du core
  (« Terminal = herdr-core, vue agent = Agent SDK »).
- Le journal reste la seule mémoire de la conversation. Ce qui n'arrive qu'en
  direct (texte en cours, nouvel essai, refus, temps écoulé) n'est gardé qu'en
  mémoire, tant que le panneau vit (choix) ; à la réouverture de Berger, seul le
  journal revient.
- Pas de réflexion au fil de l'eau : son affichage est le point 16, dans la
  troisième spec.
- Pas de texte au fil de l'eau pour les sous-agents : seulement la conversation
  principale (choix). Les sous-agents gagnent leur résumé (but 3).
- Rien d'autre de la liste (retour en arrière, démarrage rapide, écrans) : specs
  suivantes.

À éviter absolument : un texte affiché deux fois (le direct et le même bloc venu
du journal), ou du texte déjà lu qui saute quand le vrai bloc le remplace.

## Approches étudiées

1. **Un chemin en direct à côté du journal.** L'hôte (`src/hote/hote.ts`) lit
   les messages en direct du SDK et les envoie à la vue par un canal à part de
   l'état ; la vue les montre en attendant que le journal apporte le vrai bloc,
   qui les remplace. **Choisie** : on garde ce qui marche (journal, reprise,
   lecture seule d'un autre Berger) et on n'ajoute que ce qui manque.
2. Toute la conversation depuis les messages du SDK, sans journal. Écartée :
   ces messages ne sont là que pour le Berger qui pilote Claude, pas pour une
   conversation reprise ni pour l'autre Berger qui la montre en lecture seule, et
   tout ce que la vue sait déjà faire depuis le journal serait à refaire.
3. Lire le journal plus souvent. Écartée : Claude n'y écrit pas le texte en cours,
   ni les nouveaux essais, ni le temps écoulé.

## Comment ça marche

### Le canal en direct

- L'hôte lance Claude avec `includePartialMessages: true` et
  `agentProgressSummaries: true`.
- Il garde un « direct » à part de `EtatHote` (choix : l'état est recopié en
  entier à chaque changement, le texte au fil de l'eau changerait trop souvent) :
  le texte en cours, le nouvel essai en cours, le temps écoulé des outils en
  cours, les résumés des sous-agents, les refus. Il l'envoie à la vue au plus
  une dizaine de fois par seconde (choix).
- Seul le Berger qui pilote le panneau a le direct ; un autre Berger qui montre
  le panneau en lecture seule n'a que le journal, comme aujourd'hui.

### 1. Texte au fil de l'eau

- Les événements `stream_event` de la conversation principale
  (`parent_tool_use_id` nul) : les morceaux de texte (`content_block_delta` de
  type texte) s'ajoutent au bloc en cours ; un nouveau message ou un nouveau
  bloc repart de zéro.
- La vue montre ce texte comme une réponse de Claude, en Markdown, à la suite de
  la conversation. Quand le journal apporte le bloc correspondant, il prend sa
  place au même endroit, sans saut ni fondu en plus (choix). Si le journal
  n'apporte rien (tour arrêté), le texte en cours disparaît à la fin du tour.
- Le défilement suit le texte comme il suit un nouveau message (rien ne bouge si
  Antoine lit plus haut).

### 2. Nouvel essai visible

- Message `system` / `api_retry` : `attempt`, `max_retries`, `retry_delay_ms`,
  `error_status`.
- Dans la ligne de travail (celle qui dit ce que fait Claude, au-dessus du champ),
  à la place de l'action en cours : « Serveur surchargé, nouvel essai dans 8 s
  (2 sur 10) » (choix ; « Erreur du serveur (500) » si ce n'est pas une
  surcharge), avec le décompte. La ligne reprend son texte habituel au message
  suivant de Claude.

### 3. Avancement des outils longs

- Message `tool_progress` : `tool_use_id`, `elapsed_time_seconds`. Sur la ligne de
  l'outil en cours, le temps écoulé à droite (« 42 s », « 3 min 10 »), à partir de
  5 s (choix). Il disparaît quand l'outil a fini (son résultat arrive par le
  journal).
- Message `system` / `task_progress` : `task_id`, `tool_use_id`, `description`,
  `summary`. Dans la ligne repliable des sous-agents au travail, chaque
  sous-agent montre son dernier résumé sous son nom (une ligne, coupée).

### 4. Refus automatique visible

- Message `system` / `permission_denied` : `tool_name`, `tool_use_id`,
  `decision_reason`, `message`.
- Sur la ligne de l'outil refusé, un petit bandeau « Refusé automatiquement »,
  avec la raison au survol et en dépliant (choix). Si la ligne de l'outil n'est
  pas encore là, le bandeau attend qu'elle arrive.

### 5. Mettre une commande en arrière-plan

- `Query.backgroundTasks(toolUseId)` : la commande (`Bash`) ou le sous-agent
  (`Agent`/`Task`) visé continue de tourner, le tour de Claude reprend, et la
  tâche annonce sa fin plus tard.
- Sur la ligne d'un tel outil en cours depuis plus de 2 s (choix), un bouton
  « Mettre en arrière-plan » apparaît au survol. ⌃B dans la vue agent met en
  arrière-plan tout ce qui bloque le tour (sans `toolUseId`), comme dans Claude
  Code ; ajouté à la table des raccourcis et aux réglages (choix).
- La commande rejoint la ligne « commandes en arrière-plan » qui existe déjà
  (sortie relue en direct, bouton carré pour l'arrêter).
- Si Claude refuse (tâches en arrière-plan coupées sur ce compte), une bulle le
  dit.
- Nouvel ordre de l'hôte : `{ type: 'arriere-plan'; outil?: string }`.

### 6. Images envoyées directement

- Une image jointe (png, jpeg, gif, webp ; `estImage` de
  `src/shared/agent-fichiers.ts`) de moins de 5 Mo part comme bloc image
  (base64) dans le message de Claude, après le texte. Son chemin reste dans le
  texte, pour que Claude sache où elle est (choix). Au-delà de 5 Mo, ou autre
  format, seul le chemin part, comme aujourd'hui.
- Le processus principal lit le fichier (le rendu n'a pas le disque) : l'ordre
  `envoyer` gagne une liste d'images (`images?: string[]`, des chemins).
- Une image collée est déjà écrite dans un fichier : même chemin.
- Le message envoyé, grisé tant que Claude ne l'a pas pris, doit toujours être
  reconnu quand le journal le rend (il compte déjà ses images).

## Vérifier

- Tests des règles pures (accumulation du texte en cours, remplacement par le
  bloc du journal, décompte, format du temps écoulé, choix image ou chemin) avec
  le faux SDK de `tests/faux/sdk.ts`.
- De nouvelles étapes du scénario `agent` (`src/main/scenario-agent.ts`, Haiku,
  compte `~/.claude-antoine`) : texte au fil de l'eau (au moins deux étapes
  intermédiaires vues avant le bloc du journal, et un seul bloc à la fin), mise en
  arrière-plan d'un `sleep 30` par le bouton puis par ⌃B, image jointe (Claude
  décrit sa couleur). Le nouvel essai et le refus automatique se testent avec le
  faux SDK, et le refus aussi en vrai avec une règle `deny` dans
  `.claude/settings.local.json` du dossier d'essai, en mode `dontAsk` ou
  `auto` si besoin.
- Lancer l'application et regarder (règle de `CLAUDE.md`) ; captures dans le bilan.

## Laissé au constructeur

La forme exacte du canal (message à part sur l'IPC existant, regroupement des
envois), le rapprochement d'un bloc en direct avec son bloc du journal (par
identifiant du message de l'API, ou à défaut par position), les libellés exacts.
