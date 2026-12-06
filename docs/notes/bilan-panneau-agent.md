# Bilan du panneau d'agent sans terminal

Spec : `docs/superpowers/specs/2026-12-06-panneau-agent-design.md` (et, pour ce qu'elle ne
change pas, `2026-12-06-vue-agent-sdk-design.md`). Plan :
`docs/superpowers/plans/2026-12-06-panneau-agent.md`.

Versions : Claude Code 2.1.337, `@anthropic-ai/claude-agent-sdk` 0.3.337, herdr-core 0.1.23.

## Vu marcher dans l'application de développement

Par le scénario `agent` (`BERGER_DONNEES` à part, spaces créés puis fermés, dossiers
`berger-essai…`, compte `~/.claude-antoine`, Haiku) :

- `choix` : deux écrans de choix côte à côte (« Terminal » d'office, un bouton par compte,
  le dossier en dessous). Entrée lance un terminal dans le premier ; le bouton
  « Agent · ~/.claude-antoine » fait du second un panneau d'agent, et `hc ls` ne montre
  aucun terminal de plus.
- `permission`, `question`, `plan` : les cartes répondent dans le panneau ; la colonne
  passe à « t'attend » et le son d'attente part.
- `pendant`, `reglages-hote`, `commandes` (menu, skill d'essai, `/clear`), `relance`
  (pastille de mise à jour puis `/restart`, même conversation), `reprise` (`/resume`),
  `permissions` (règle ajoutée et retirée, fichier mal formé laissé tel quel).
- `autre-berger` : un bloc d'agent marqué `Berger-essai` se montre en lecture seule
  (« Piloté par un autre Berger (Berger-essai) », pas de champ), l'envoi est refusé.
- `aller-retour` : « Ouvrir dans le terminal » arrête Claude au repos, le panneau devient un
  terminal et Claude Code y reprend la même conversation (session vérifiée dans
  `sessions/<pid>.json`, le mot écrit avant est à l'écran).
- `relance-berger` (`garder,quitter` puis `BERGER_SCENARIO_REPRENDRE`) : Berger quitté pendant
  que le panneau était au repos, puis relancé. L'onglet, qui ne contient que le panneau
  d'agent, revient avec sa conversation lue dans le journal ; aucun Claude n'est lancé avant
  le premier message, qui continue la conversation (le mot retenu est retrouvé).
- Mode terminal (`terminal,bascule,permission`, plus `frappe`, `file`, `touches`, `usage`
  et `question` à la tâche 2) : Claude Code dans un terminal garde la vue d'avant la PR #25
  (lecture de l'écran, frappe des touches).

## Un space sans terminal

L'app Herdr n'était pas ouverte pendant les essais : ce qu'elle montre d'un space sans
terminal n'a pas été vu. Le core, lui, garde le document tel quel : le space et son onglet
reviennent au relancement. Comme un tel space n'avait ni nom ni dossier dans le document
(Herdr le déduit de ses terminaux), Berger écrit maintenant `folder` lui-même : celui de
l'écran de choix à la création du space, sinon celui du panneau d'agent quand il en devient
un (`src/shared/document.ts`, testé dans `tests/document.test.ts`). Le nom reste vide,
comme pour un space créé par Herdr.

## À savoir

- Le panneau d'agent n'a pas de terminal : `hc send` et `hc keys` ne l'atteignent pas.
- Quitter Berger arrête les Claude des panneaux d'agent (question si l'un travaille) ; la
  conversation reprend au premier message après le relancement.
- La version installée (`/Applications/Berger.app`) n'a pas été refaite.
