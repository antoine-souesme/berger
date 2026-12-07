# Vue agent : écrans, commandes et réglages venus du SDK

Demande d'Antoine du 6 décembre 2026 (points 13, 16, 19, 20, 21, 22 et 23 de la
liste de ce que l'Agent SDK permet : « A faire : 1 2 3 4 5 6 7 8 13 16 19 20 21
22 23 »). Troisième et dernière spec : le direct (PR #28) et le retour en arrière
avec le démarrage rapide (PR #29) sont fusionnés. Les mots suivis de « (choix) »
sont proposés par Claude, à valider.

## Pourquoi

Antoine veut que le panneau d'agent fasse ce que fait Claude Code dans un
terminal, pour ne plus y retourner. Restent des écrans et des réglages que Claude
Code a et que la vue agent n'a pas : serveurs MCP, agents, contexte détaillé,
coût, état du compte, rechargement des skills et plugins, réglage de la
réflexion, et le dialogue que Claude ouvre quand le modèle refuse une demande.

## But

1. **Dialogue « le modèle refuse »** (point 13) : quand le modèle refuse une
   demande, Claude propose de réessayer avec un autre modèle ; la vue montre ce
   choix au lieu de finir le tour sur une erreur.
2. **Réflexion** (point 16) : choisir son affichage (résumée ou masquée) et la
   couper.
3. **Recharger** (point 19) les skills, les plugins et les styles de réponse sans
   relancer Claude.
4. **Écran `/mcp`** (point 20) : les serveurs MCP, leur état, les couper, les
   rallumer, les reconnecter.
5. **Écran `/agents`** (point 21) : les agents disponibles.
6. **Coût et contexte détaillé** (point 22) : `/cost` et `/context`.
7. **Infos du compte** (point 23) : `/status`.

## Ce que ce n'est pas

- Rien pour un Claude Code lancé dans un terminal ; en lecture seule (panneau d'un
  autre Berger), les écrans s'ouvrent mais les boutons d'action sont inactifs
  (choix).
- Pas de connexion d'un serveur MCP qui la demande (formulaires et connexions
  des serveurs : point 12, non retenu) : l'écran le dit et renvoie au terminal.
- Pas de création ni de modification d'agent (`/agents` de Claude Code le permet) :
  liste seulement.
- Pas d'autres dialogues que celui du refus : c'est le seul que le SDK connaît
  aujourd'hui (`refusal_fallback_prompt`) ; un dialogue inconnu reçoit
  `{ behavior: 'cancelled' }`, comme l'exige le SDK.

## Approches étudiées

1. **Des écrans de la vue, sur le modèle de `/resume` et `/permissions`**
   (`src/renderer/src/agent-ecrans.ts`) : la commande tapée ne part pas à Claude,
   la vue ouvre son écran (flèche de retour, Échap ferme), rempli par l'hôte avec
   les méthodes du SDK (`mcpServerStatus`, `supportedAgents`, `getContextUsage`,
   `accountInfo`…). **Choisie** : c'est déjà ce qu'Antoine a validé pour
   `/resume` et `/permissions`.
2. Laisser partir les commandes à Claude et montrer leur sortie dans le fil.
   Écartée : en mode SDK, `/mcp`, `/agents` et `/status` ouvrent des écrans du
   terminal qui n'existent pas, et la sortie de `/context` est un dessin pour
   terminal.

## Comment ça marche

### 1. Dialogue « le modèle refuse »

- L'hôte déclare `supportedDialogKinds: ['refusal_fallback_prompt']` et
  `onUserDialog`. Contenu reçu (vérifié dans Claude Code 2.1.337) : `originalModel`,
  `fallbackModel`, `apiRefusalCategory`, `guidanceText`, `servedNotice` (`text`,
  `learnMoreUrl`), `retractedMessageUuids`. Réponse : `{ behavior: 'completed',
  result: 'retry_fallback' | 'edit_prompt' | 'cancelled' }`.
- Une carte au-dessus du champ, comme une autorisation (nouveau genre de
  `Demande`) : « Opus 5.5 a refusé cette demande. » (noms de modèles par
  `nomModele`), le texte d'explication s'il y en a (`guidanceText` ou
  `servedNotice.text`, lien « En savoir plus » ouvert dans le navigateur), et trois
  boutons : « Réessayer avec Sonnet 4.6 », « Modifier mon message » (le message
  revient dans le champ), « Annuler ».
- Les réponses en cours que Claude retire (`retractedMessageUuids`) disparaissent
  du direct.
- Dialogue d'un autre genre : `{ behavior: 'cancelled' }` sans rien montrer.

### 2. Réflexion

> Changé le 7 décembre 2026 à la demande d'Antoine : le choix n'est plus sous le champ,
> seulement dans les réglages de Berger (rubrique de la vue agent), et il vaut tout de
> suite pour tous les panneaux d'agent de ce Berger. Ce qui suit décrit la première
> version.

- Dans la ligne des réglages sous le champ (modèle, effort, mode), un quatrième
  choix « Réflexion » : « Résumée », « Masquée », « Coupée » (choix des
  libellés). Au lancement : `thinking: { type: 'adaptive', display }` selon le
  dernier choix ; pendant la session : `setMaxThinkingTokens(null, display)` ou
  `setMaxThinkingTokens(0)` pour la couper. Redonné à chaque relance, comme les
  trois autres.
- La valeur par défaut est dans les réglages de Berger (rubrique de la vue agent),
  « Résumée » (choix) ; le choix fait dans un panneau ne vaut que pour lui, comme
  le modèle.
- « Résumée » doit faire apparaître le texte de la réflexion dans « A réfléchi
  8 s » (à vérifier en vrai avec Haiku et un modèle qui réfléchit ; si le journal
  reste vide, le dire dans le bilan).

### 3. Recharger

- Nouvelle commande de la vue, `/reload` (choix ; « Recharger les skills, les
  plugins et les styles de réponse ») : `reloadSkills()`, `reloadPlugins({
  refuseIfBusy: true })`, `reloadOutputStyles()`, puis la liste des commandes de
  la vue est relue. Une bulle dit le résultat (« 12 skills, 8 plugins »). Pendant
  que Claude travaille : refusée avec « Claude travaille ».

### 4. Écran `/mcp`

- Un serveur par ligne : nom, état (« Connecté », « En échec », « Connexion
  nécessaire », « En attente », « Coupé »), d'où il vient (`scope` / `source` :
  projet, compte, plugin, claude.ai), nombre d'outils, erreur s'il y en a.
- Actions par ligne : « Couper » / « Rallumer » (`toggleMcpServer`),
  « Reconnecter » (`reconnectMcpServer`) pour un serveur en échec. « Connexion
  nécessaire » : un texte dit de lancer `/mcp` dans Claude Code en terminal.
- L'écran se rafraîchit après chaque action et toutes les 2 s tant qu'un serveur
  est « En attente » (choix).

### 5. Écran `/agents`

- La liste de `supportedAgents()` : nom, description, modèle (s'il est fixé).
  Un champ filtre la liste. Un clic ferme l'écran et met `@agent-<nom> ` dans le
  champ (choix : c'est ainsi qu'on demande un agent précis dans Claude Code).

### 6. Coût et contexte

- `/context` : un écran avec le total (« 48 k sur 200 k jetons, 24 % »), une barre
  découpée par catégorie et la liste des catégories avec leurs jetons, d'après
  `getContextUsage()` (détail complet) ; le seuil de résumé automatique s'il est
  donné. Un clic sur la jauge de contexte sous le champ ouvre aussi cet écran.
- `/cost` : un écran avec le coût de la session (somme des `total_cost_usd` des
  tours depuis le lancement de ce Claude, plus ce que donne l'API d'usage si elle
  le fournit), la durée, et les jetons lus et écrits. Pour un abonnement (pas de
  clé d'API), la mention « Équivalent au tarif de l'API, non facturé » (choix).

### 7. Infos du compte

- `/status` : un écran avec la version de Claude Code, le modèle, le compte
  (adresse, organisation, abonnement, source de la connexion, d'après
  `accountInfo()`), le dossier du compte, le dossier de travail, l'identifiant de
  la conversation (copiable), et le nombre de serveurs MCP connectés (lien vers
  `/mcp`).

### Les commandes dans la liste « / »

- `/mcp`, `/agents`, `/context`, `/cost`, `/status` et `/reload` rejoignent les
  commandes gérées par la vue (`INTEGREES` de `src/shared/commandes.ts`), avec leur
  description en français, et ne partent jamais à Claude.

## Vérifier

- Tests des règles pures (libellés d'état MCP, découpage du contexte, cumul du
  coût, carte de refus) et de l'hôte avec le faux SDK.
- Étapes du scénario `agent` : `ecrans` (ouvre chaque écran, coupe et rallume un
  serveur MCP de test déclaré dans `.mcp.json` du dossier d'essai, vérifie le
  `@agent-…` dans le champ, recharge), `reflexion` (les trois choix, et le texte
  de la réflexion avec « Résumée »). Le dialogue de refus se teste avec le faux
  SDK (impossible à provoquer à coup sûr).
- Lancer l'application et regarder (règle de `CLAUDE.md`) ; captures dans le bilan.

## Laissé au constructeur

La mise en page des écrans (dans le style de `/resume` et `/permissions`), les
couleurs de la barre de contexte (celles du thème), les libellés exacts non fixés
ici.
