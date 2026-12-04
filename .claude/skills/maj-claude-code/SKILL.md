---
name: maj-claude-code
description: Compare la version de Claude Code installée avec la dernière vérifiée pour la vue agent, lit les notes de version entre les deux, et relève ce qu'il faut corriger ou reprendre dans la vue agent de Berger (ce qui casse, et les nouveautés à imiter). À utiliser quand Antoine demande s'il y a du nouveau dans Claude Code pour la vue agent, quand la pastille de mise à jour de Claude apparaît, ou quand la vue agent se comporte mal après une mise à jour de Claude Code.
---

# Nouvelle version de Claude Code et vue agent

La vue agent ne parle pas à Claude Code par une interface stable : elle lit ses
fichiers et son écran, et imite ce qu'il montre. Une nouvelle version peut donc
la casser sans prévenir, ou apporter une amélioration qu'elle devrait reprendre.
Le but : lire ce qui a changé depuis la dernière version vérifiée, trier, le
prouver dans l'application lancée, et proposer à Antoine.

## Ce dont la vue agent dépend

- **Le journal de la session** (`<compte>/projects/<dossier>/<session>.jsonl`) :
  types d'entrées, `tool_use` et `tool_result`, `compact_boundary`,
  `queued_command`, images, artefacts (`src/shared/conversation.ts`,
  `src/main/agent.ts`). Les sous-agents dans `<session>/subagents/`
  (`src/shared/sous-agents.ts`).
- **`<compte>/sessions/<pid>.json`** : `sessionId`, `cwd`, `version`,
  `startedAt` (`sessionDe` dans `src/main/agent.ts`).
- **La ligne d'état** : le JSON gardé par `scripts/ligne-etat.sh`, lu par
  `src/shared/jauges.ts` (contexte, 5 h, semaine, modèle, effort, version).
- **L'écran du terminal** : les modes (`manual mode on`, `plan mode on`…), les
  listes du modèle et de l'effort (`src/shared/ecran-agent.ts`), la suggestion
  grisée après `❯` (`src/shared/suggestion.ts`), les questions à choix.
- **Les commandes en arrière-plan** : `Bash` avec `run_in_background`, sortie
  dans `…/tasks/<id>.output` (`src/shared/arriere-plan.ts`).
- **Les commandes** : la liste intégrée (`INTEGREES`, `src/shared/commandes.ts`),
  `/clear`, `/compact`, `/restart`, `/resume`, `/permissions`, et celles des
  comptes, projets et plugins (`src/main/commandes.ts`).
- **Les réglages** : règles de `.claude/settings.local.json`
  (`src/main/agent-reprise.ts`, `src/shared/permissions.ts`).
- **La version** : lien `~/.local/bin/claude` → `…/versions/<x.y.z>`
  (`src/shared/maj-claude.ts`).

## Étapes

1. **Versions.** `node scripts/notes-claude.mjs` donne la dernière vérifiée
   (`docs/notes/claude-code-verifiee.txt`), l'installée, la dernière publiée,
   puis les notes de chaque version entre les deux. Le `★` marque les lignes qui
   parlent d'un sujet de la vue agent : c'est un premier tri, lis quand même
   tout. Si rien n'est à lire, dis-le à Antoine et arrête-toi.
2. **Tri.** Range chaque ligne utile dans l'une des deux familles :
   - *À corriger* : un changement de ce que la vue agent lit ou imite (forme du
     journal, d'un fichier, d'un texte d'écran, d'une commande, d'un mode,
     d'un outil). Ouvre le code concerné et dis si ça le casse.
   - *À reprendre* : une nouveauté ou amélioration visible dans le terminal de
     Claude Code que la vue agent devrait montrer aussi (nouvel outil, nouvelle
     commande, nouvelle information dans la ligne d'état, nouvelle façon
     d'afficher un diff, une question, une file d'attente…). Regarde dans
     `docs/superpowers/specs/2026-12-03-vue-agent-design.md` si c'est déjà
     prévu ou mis hors périmètre.
   Laisse de côté ce qui ne touche pas la vue agent (Windows, Bedrock, console
   d'administration, Remote Control, SDK…).
3. **Vérification sur une vraie session.** Pour les lignes « à corriger »,
   regarde un journal récent écrit par la nouvelle version (le plus récent de
   `~/.claude*/projects/`, en lecture seule) et cherche-y la forme nouvelle.
   Pour l'écran, lance l'application (`npm run dev`) avec
   `BERGER_SCENARIO=agent` (voir `CLAUDE.md` : `BERGER_DONNEES` à part, space de
   test, jamais les sessions d'Antoine) et les étapes qui touchent au
   changement. `npm test` et `npm run typecheck` aussi.
4. **Liste de ce qui va être fait**, avant toute correction. Donne à Antoine
   la version, puis une liste numérotée des travaux prévus, court et sans
   jargon. Pour chaque travail : s'il s'agit d'une correction ou d'une
   reprise, ce qui a changé dans Claude Code, ce qui changera dans la vue
   agent, et les fichiers touchés. S'il y a un choix à faire, donne les
   options et ta recommandation. Termine par ce que tu laisses de côté, en
   une phrase. S'il n'y a rien à faire, dis-le et passe à l'étape 6.
   Attends son oui sur la liste : il peut retirer ou changer des travaux. Ne
   touche à rien avant.
5. **Après son oui**, seulement pour les travaux qu'il a gardés : branche
   depuis `develop`, une correction ou une reprise à la fois, avec un test qui échoue d'abord quand c'est une règle
   pure, et vérification dans l'application lancée. Si un texte d'écran ou
   une version est cité dans un commentaire (« vues dans la version
   2.1.335 »), mets-le à jour.
6. **Noter la version vérifiée.** Une fois le rapport fait (et les
   corrections finies s'il y en a), écris la version installée dans
   `docs/notes/claude-code-verifiee.txt`, pour que la prochaine lecture parte
   de là.

## Ce qui ne se fait pas

- Ne mets pas Claude Code à jour toi-même et ne relance aucune session
  d'Antoine : il les utilise en même temps.
- N'écris rien dans les dossiers `~/.claude*` : ils sont seulement lus.
