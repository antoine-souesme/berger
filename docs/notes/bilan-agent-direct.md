# Bilan de la vue agent : ce que Claude dit en direct

Spec : `docs/superpowers/specs/2026-12-06-agent-direct-design.md`. Plan :
`docs/superpowers/plans/2026-12-06-agent-direct.md`.

Versions : Claude Code 2.1.337, `@anthropic-ai/claude-agent-sdk` 0.3.337, herdr-core 0.1.23.

## Comment c'est fait

- L'hôte (`src/hote/hote.ts`) lance Claude avec `includePartialMessages` et
  `agentProgressSummaries`, et passe chaque message du SDK aux règles pures du « direct »
  (`src/shared/direct.ts`) : texte en cours, nouvel essai, temps écoulé, début des
  commandes, résumés des sous-agents, refus. Le direct est à part de l'état ; il part vers
  la vue au plus toutes les 100 ms, par le canal `berger:agent-direct`, seulement pour un
  panneau affiché et piloté par ce Berger (un panneau qui revient reçoit le direct courant).
- La vue (`src/renderer/src/agent-direct.ts`, `vue-agent.ts`) pose le texte en cours comme
  une réponse de Claude, à la suite du fil. Quand le journal apporte le même bloc (même
  message de l'API, même rang de texte), il reprend ce nœud à sa place : ni double, ni
  saut, ni second déroulé. Un bloc que le journal n'apporte pas (tour arrêté) part 2,5 s
  après la fin de son écriture.
- Le journal reste la seule mémoire : à la réouverture de Berger, seul le journal revient.

## Vu marcher dans l'application de développement

Par le scénario `agent` (`BERGER_DONNEES` à part, spaces créés puis fermés, dossiers
`berger-essai…`, compte `~/.claude-antoine`, Haiku) :

- `direct` : vingt lignes écrites au fil de l'eau (20 étapes vues avant le bloc du
  journal), puis un seul bloc dans le fil, le même nœud repris par le journal.
  `agent-direct/texte-en-cours.png`, `agent-direct/texte-fini.png`.
- `arriere-plan` : une commande `perl -e 'sleep 30'` montre son temps écoulé (« 5 s ») et,
  au survol, « Mettre en arrière-plan » ; le bouton puis ⌃B rendent la main à Claude en
  16 s et 12 s, et la commande rejoint la ligne des commandes en arrière-plan.
  `agent-direct/arriere-plan-bouton.png`, `agent-direct/arriere-plan-fini.png`.
- `image-directe` : un carré rouge joint ; Claude répond « Rouge » sans aucun outil, le
  message grisé est bien reconnu quand le journal le rend. `agent-direct/image-directe.png`.
- `refus` : une règle `deny` sur `Bash(touch:*)` dans `.claude/settings.local.json` du
  dossier d'essai (relue par Claude sans relance) ; la ligne de l'outil porte « Refusé
  automatiquement », la raison au survol et en dépliant. `agent-direct/refus.png`.
- `resume-sous-agent` : le résumé du sous-agent au travail sous son nom, dans la ligne
  repliable. `agent-direct/resume-sous-agent.png`.
- `outils-artefacts` : `mcp__claude-artifacts__publish_files` et les autres outils
  d'artifacts sont là dans un panneau d'agent (correction `27f8500`).
- Pas de recul sur `base`, `pendant`, `sous-agents`, `lisibilite` et `fichiers`.

Le nouvel essai (« Serveur surchargé, nouvel essai dans 8 s (2 sur 10) ») n'a pas pu être
provoqué en vrai : il est vérifié par les tests avec des messages `api_retry`
(`tests/direct.test.ts`, `tests/hote.test.ts`).

## À savoir

- Une commande Bash ne donne pas de `tool_progress` (vu dans la trace) : son temps écoulé
  est compté depuis son `task_started`. Les deux sont pris quand ils sont là.
- Le Bash de Claude Code refuse un `sleep 30` seul (il propose Monitor) : le scénario
  utilise `perl -e 'sleep 30'`.
- ⌃B ne vaut que dans la vue agent ; dans un terminal, la touche reste au terminal. Elle
  est réglable (Réglages → Raccourcis, « Mettre en arrière-plan (vue agent) »).
- Un refus de mise en arrière-plan s'annonce dans une bulle, réglable dans Réglages →
  Notifications (« Mise en arrière-plan refusée »).
- Une réponse en direct ne se déroule plus mot à mot (elle s'écrit d'elle-même) ; l'étape
  `deroule` du scénario ne voit donc plus de déroulé quand le texte est venu en direct.
- Une image jointe part comme image jusqu'à 3,75 Mo sur le disque (5 Mo en base64, la
  limite de l'API) et non 5 Mo comme le disait la spec : au-delà, l'API refuserait le
  message en entier. Plus grande, seul son chemin part.
- Le type d'une image envoyée est lu dans ses premiers octets, pas dans son extension :
  une photo enregistrée en `.png` part comme JPEG ; un fichier qui n'est pas une image
  part en chemin seul.
- Quitter Berger restait bloqué quand plus aucun Claude n'était à arrêter (le
  `app.quit()` rappelé pendant `will-quit` était ignoré) : il est maintenant rappelé au
  tour suivant (`src/main/index.ts`).
- La version installée (`/Applications/Berger.app`) n'a pas été refaite.
