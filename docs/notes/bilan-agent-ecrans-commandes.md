# Bilan de la vue agent : écrans, commandes et réglages venus du SDK

Spec : `docs/superpowers/specs/2026-12-06-agent-ecrans-commandes-design.md`. Plan :
`docs/superpowers/plans/2026-12-06-agent-ecrans-commandes.md`.

Versions : Claude Code 2.1.337, `@anthropic-ai/claude-agent-sdk` 0.3.337, herdr-core 0.1.23.

## Comment c'est fait

- Règles pures : `src/shared/ecrans-agent.ts` (lignes de `/mcp`, parts du contexte, coût,
  carte du refus, commandes qui ouvrent un écran, options de la réflexion).
- L'hôte (`src/hote/hote.ts`) répond à trois nouveaux ordres : `ecran` (`mcpServerStatus`,
  `supportedAgents`, `getContextUsage` complet, coût, `accountInfo`), `mcp`
  (`toggleMcpServer`, `reconnectMcpServer`) et `recharger` (`reloadSkills`,
  `reloadPlugins({ refuseIfBusy: true })`, `reloadOutputStyles`, refusé « Claude travaille. »
  pendant un tour). Claude est lancé d'abord s'il ne l'est pas.
- `regler` accepte `reflexion` (`resumee`, `masquee`, `coupee`) : `thinking` au lancement,
  `setMaxThinkingTokens` pendant la session, redonné à chaque relance (`/clear`, `/resume`,
  retour en arrière, Claude d'avance). Le défaut est dans Réglages → Vue agent, « Réflexion ».
- Le dialogue « le modèle refuse » : `supportedDialogKinds: ['refusal_fallback_prompt']` et
  `onUserDialog` (aussi relayé par le Claude d'avance). Il devient une demande `refus`,
  répondue dans une carte (« Réessayer avec … », « Modifier mon message », « Annuler »). Un
  dialogue d'un autre genre est annulé sans rien montrer ; un dialogue retiré par Claude fait
  partir la carte. Les réponses en cours que Claude retire quittent le direct.
- La vue (`src/renderer/src/agent-ecrans.ts`) : cinq écrans dans le cadre de `/resume` (flèche
  de retour, Échap). `/reload` ne montre qu'une bulle (Réglages → Notifications,
  « Rechargement »). Un clic sur la jauge du contexte ouvre `/context`. Les six commandes sont
  dans le menu « / » et ne partent jamais à Claude.

## Vu marcher dans l'application de développement

Par le scénario `agent` (`BERGER_DONNEES` à part, spaces créés puis fermés, dossiers
`berger-essai…`, compte `~/.claude-antoine`, Haiku) :

- `ecrans` : un petit serveur MCP d'essai (stdio) déclaré dans `.mcp.json` du dossier d'essai.
  - `/mcp` : les trois serveurs, leur état, leur origine et leurs outils.
    `agent-ecrans-commandes/mcp.png`. « Couper » le passe à « Coupé » avec « Rallumer »
    (`mcp-coupe.png`), « Rallumer » le rend « Connecté ».
  - `/agents` : la liste filtrable, avec le modèle quand il est fixé (`agents.png`) ; un clic met
    `@agent-general-purpose ` dans le champ (`agent-choisi.png`).
  - `/context` : « 35 k sur 400 k jetons, 9 % », la barre par catégorie, le seuil du résumé
    automatique et la liste (`contexte.png`). Le clic sur la jauge l'ouvre aussi.
  - `/cost` : « moins de 0,01 $ », « Équivalent au tarif de l'API, non facturé », durée, temps
    de l'API, jetons lus et écrits, lignes modifiées (`cout.png`).
  - `/status` : version, modèle, compte, organisation, abonnement, connexion, dossiers,
    conversation (copiable), « 3 connectés sur 3 » qui ouvre `/mcp` (capture non gardée : elle
    montre l'adresse du compte).
  - `/reload` : « Skills et plugins rechargés · 52 skills, 8 plugins » (`reload.png`).
  - Aucune des six commandes n'est dans la conversation.
- `reflexion` : le choix sous le champ (`reflexion-menu.png`) et dans les réglages
  (`reglages.png`).
  - « Résumée » : le texte de la réflexion se déplie sous « A réfléchi 2 s »
    (`reflexion-resumee.png`).
  - « Masquée » : « A réfléchi 2 s » sans texte (`reflexion-masquee.png`).
  - « Coupée » : voir plus bas.
- Pas de recul sur `base`, `commandes`, `direct`, `retour`, `reprise` et `permissions`.

Le dialogue de refus n'a pas pu être provoqué en vrai : il est vérifié par les tests avec le
faux SDK (`tests/hote.test.ts`, `tests/reserve.test.ts`, `tests/vue-agent-pilote.test.ts`).

## À savoir

- « Coupée » n'arrête pas la réflexion avec Claude Code 2.1.337 : même lancé avec `thinking:
{ type: 'disabled' }` (vérifié aussi par un essai direct du SDK, Haiku et Sonnet), Claude
  réfléchit, sans texte. Noté dans `docs/suivi/DETTE.md`.
- Une réflexion n'arrive que si Claude en a besoin : une question déjà résolue plus haut
  dans la conversation est répondue sans réfléchir (le scénario pose un calcul neuf à chaque
  choix).
- Le coût n'est pas la somme des `total_cost_usd` des tours, comme le disait la spec : le SDK
  donne un total courant à chaque tour. L'écran prend le total de l'API d'usage quand elle le
  donne, sinon le dernier tour.
- Un serveur du projet (`.mcp.json`) doit être accepté (`enabledMcpjsonServers` des réglages
  locaux du dossier) pour se lancer dans un panneau d'agent.
- En lecture seule (panneau d'un autre Berger), les écrans s'ouvrent par la jauge du contexte,
  boutons inactifs ; leurs données ne viennent que du Berger qui pilote, l'écran dit donc
  qu'un autre Berger le pilote.
- Le scénario `retour` doit être joué seul (il compte les messages depuis le début).
- La version installée (`/Applications/Berger.app`) n'a pas été refaite.
