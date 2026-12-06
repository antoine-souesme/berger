# Bilan de la vue agent pilotée par l'Agent SDK

Spec : `docs/superpowers/specs/2026-12-06-vue-agent-sdk-design.md`. Plan :
`docs/superpowers/plans/2026-12-06-vue-agent-sdk.md`.

Versions : Claude Code 2.1.337, `@anthropic-ai/claude-agent-sdk` 0.3.337, herdr-core
0.1.23, Electron 44.

## Vu marcher dans l'application de développement

Par le scénario `agent` (`BERGER_DONNEES` à part, spaces créés puis fermés, dossiers
`berger-essai…`, Haiku) :

- l'hôte lancé depuis l'écran de départ avec `~/.claude-antoine` et `~/.claude` ;
  le journal de chaque conversation est dans le bon compte (`comptes`, `depart-claude`) ;
- une autorisation réglée dans la carte (le core voit `blocked`, `kind=permission`),
  une question à cases à cocher (deux cases, la réponse « Pomme, Prune » répétée par
  Claude), une fin de plan (« Lancer en validant chaque modification » passe en
  mode manuel, le fichier du plan est créé), sans ouvrir le terminal ;
- un message envoyé pendant un long tour : bulle grisée, pris pendant que Claude
  travaille encore ; le bouton carré arrête un tour (`pendant`) ;
- modèle (Sonnet), effort (low) et mode (Auto) changés pendant le travail,
  affichés aussitôt sous le champ (`reglages-hote`) ;
- `/clear`, `/resume` (la première conversation revient), `/restart` et la
  pastille de mise à jour (même conversation, aucune erreur), une skill
  (`/essai-ok`), `/permissions` ;
- un `hc send` vers le terminal de l'hôte : reçu par Claude (`<hc from=…>`), affiché
  dans la vue ;
- Claude Code lancé dans le terminal : conversation en lecture seule, bandeau
  « Claude tourne dans le terminal », puis « Reprendre dans la vue agent » sur la
  même conversation (`lecture-seule`) ;
- « Ouvrir dans le terminal » (le vrai Claude Code reprend la conversation), puis
  retour par « Reprendre dans la vue agent » : même session, trois messages gardés
  (`aller-retour`) ;
- Berger quitté pendant un tour : le core voit `working`, puis `blocked` quand la
  seconde commande demande l'autorisation ; Berger relancé
  (`BERGER_SCENARIO_REPRENDRE`) se rebranche, la carte revient, la réponse part et
  la commande s'exécute (`quitter-pendant,garder` puis `rebranche`) ;
- l'agent dans la liste des agents avec son état (point rouge quand il attend) ;
- une commande en arrière-plan arrêtée par son bouton, par `stopTask` (`fonds`).

## Vérifié autrement

- `npm run install-app` n'a pas été lancé : il aurait remplacé le Berger installé
  d'Antoine par une version pas encore relue. À la place : `Berger.app` construit
  dans `dist/`, copié dans un dossier d'essai, l'hôte lancé avec ce binaire, puis
  l'application effacée et recopiée pendant un tour : le tour finit (« TERMINE »)
  et l'hôte répond encore aux ordres. `hote.js` est autonome (SDK inclus) ; le SDK
  est en dépendance de développement, il n'est pas copié dans `Berger.app`.
- La notification quand l'agent attend vient de l'état du core (`blocked`), vu
  dans les essais ; le son n'a pas été écouté.

## Testé seulement (pas vu dans l'application)

- Un hôte d'une ancienne version du protocole : bandeau et « Relancer ».
- L'erreur de lancement (Claude absent) : l'hôte l'écrit, la donne à Berger, et
  sort au bout de 3 s ; l'écran de départ la garde.
- Deux réponses à la même demande : seule la première compte.
- Le texte tapé ou collé dans le terminal de l'hôte pendant une autorisation :
  gardé, puis envoyé après la réponse.

## Ce que le SDK n'offre pas (ou pas simplement)

- L'effort appliqué n'est pas publié (le champ `effort` de `system/init` est absent
  en local) : la vue montre « effort par défaut » jusqu'à ce qu'Antoine en choisisse
  un. Le changement passe par `applyFlagSettings({ effortLevel })`, pour la session.
- Les limites 5 h et semaine : `rate_limit_event` n'a pas toujours `utilization`.
  L'hôte les complète au plus toutes les 5 min par
  `usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET` (API marquée
  instable). La jauge 5 h manquait parfois (valeur absente de la réponse).
- Pas d'écran de confiance du dossier sous le SDK : un dossier jamais ouvert dans
  Claude Code montre la question de confiance quand on passe au terminal.
- Les commandes `/model`, `/effort`, `/usage`, `/config`, `/agents`, `/mcp`… ne sont
  pas proposées (Berger fait les trois premières, les autres ouvrent un écran de
  Claude Code) ; la liste exacte est dans `commandesDeHote`
  (`src/shared/commandes.ts`).
- Les images jointes partent encore comme chemins (pas en base64).

## À savoir

- `hc send` vers un terminal qui a déjà porté un agent enveloppe le texte dans
  `<hc from="…">` : un shell revenu ne comprend pas, d'où les terminaux neufs des
  essais.
- `BERGER_HOTE_TRACE=<fichier>` (dans l'environnement du shell du panneau) fait
  noter à l'hôte chaque message du SDK : utile quand l'état du core surprend.
- Les règles d'autorisation d'Antoine laissent passer `sleep` et `touch` sans
  question : les essais utilisent `rm -f` d'un fichier absent pour obtenir une carte.
