# Feuille de route de Berger

Le détail de chaque phase est dans sa spec (`docs/superpowers/specs/`), son
apparence dans les maquettes (`docs/maquettes/`). Une phase ne
commence que quand la précédente marche, vue dans l'application lancée.

| Phase | Nom | État |
|---|---|---|
| 0 | Preuve de concept | Faite (bilan : `docs/notes/bilan-phase0-poc.md`) |
| 1 | Maquette et conception globale | Faite (maquettes : `docs/maquettes/`) |
| 2 | Le cadre de la fenêtre | Faite, à vérifier par Antoine (bilan : `docs/notes/bilan-phase2-cadre.md`) |
| 3 | Workspaces, spaces et agents | Faite, à vérifier par Antoine (bilan : `docs/notes/bilan-phase3-workspaces.md`) |
| 4 | Fichiers | Faite, à vérifier par Antoine (bilan : `docs/notes/bilan-phase4-fichiers.md`) |
| 5 | L'éditeur complet | Faite, à vérifier par Antoine (bilan : `docs/notes/bilan-phase5-editeur.md`) |
| 6 | Les autres machines | Remise à plus tard |
| 7 | L'application installée et ses réglages | Faite, à vérifier par Antoine (bilan : `docs/notes/bilan-phase7-application.md`) |

## Phase 0 : preuve de concept

Faite. Berger se branche sur herdr-core, montre les spaces, les terminaux et
l'état des agents en direct, ouvre un terminal du core et un fichier dans Monaco
(`cmd-f`, `cmd-s`).

Vérifié par Antoine le 12 novembre 2026 : un vrai terminal ouvert dans Berger
avec Herdr à côté, et le renommage d'un space dans Herdr suivi par Berger.

## Phase 1 : maquette et conception globale

Décider à quoi ressemble Berger avant de construire la suite.

- Trancher ce que Berger garde de la disposition de Herdr (blocs, panneaux) et
  ce qu'il fait à sa façon (tranché : celle de Herdr).
- Maquettes des écrans principaux : la fenêtre entière, la barre des
  workspaces, les listes de spaces et d'agents, la barre d'onglets,
  l'explorateur, `cmd-p`. Sources d'inspiration :
  `docs/inspiration-ui/`.
- Le libellé des terminaux (au lieu de `utilisateur@machine:chemin`).
- Le découpage du code : quels modules purs, repris ou non du mod `antoine`,
  comment l'état de la fenêtre est gardé et rangé.
- La liste des raccourcis clavier.

Fini quand : les maquettes et un document de conception sont validés par
Antoine.

## Phase 2 : le cadre de la fenêtre

Spec : `docs/superpowers/specs/2026-11-12-phase2-cadre-design.md`.

Monter la disposition décidée en phase 1, sans encore toutes les fonctions.

- Les colonnes et panneaux, leurs largeurs gardées d'une session à l'autre.
- Plusieurs terminaux ouverts en même temps, en onglets et en découpages.
- La barre d'onglets : terminaux à gauche, fichiers à droite, clic molette
  pour fermer, défilement vers l'onglet actif.
- Les raccourcis de base (`cmd-s`, `cmd-w`).
- Les petits défauts laissés par la phase 0 (voir le bilan).

## Phase 3 : workspaces, spaces et agents

Spec : `docs/superpowers/specs/2026-11-12-phase3-workspaces-design.md`.

Reprendre l'organisation du mod `antoine`.

- La barre d'emojis des workspaces, son menu au clic droit et ses dialogues.
- La liste des spaces filtrée sur le workspace, « Nouveau space » quand il est
  vide.
- La liste des agents : filtrée, nom du space sur chaque ligne, tri « Ordre des
  spaces », sous-agents lancés par `hc run`, clic qui ramène au
  terminal.

## Phase 4 : fichiers

Spec : `docs/superpowers/specs/2026-11-12-phase4-fichiers-design.md`.

- L'explorateur : fichiers masqués comme VS Code, ignorés par git en grisé,
  couleurs git, corbeille avec confirmation, icônes Material Icon.
- `cmd-p` : recherche rapide et fichiers récents.
- Ouverture depuis l'explorateur, `cmd-p`, le Finder (glisser-déposer) et le
  menu « Ouvrir un fichier… ».
- Les onglets de fichiers épinglables, le dossier affiché quand deux fichiers
  ont le même nom, la visionneuse d'images.

## Phase 5 : l'éditeur complet

Spec : `docs/superpowers/specs/2026-11-12-phase5-editeur-design.md`.

La raison d'être de Berger.

- Les serveurs de langage : complétion, aller à la définition, erreurs
  soulignées.
- Retour à la ligne, réglage de la couleur de sélection, coloration de tous les
  langages, thème Monokai identique à celui de VS Code.
- Remis à plus tard (décision d'Antoine du 12 novembre 2026) : la recherche et
  le remplacement dans tout le projet, les différences git dans la marge et la
  vue côte à côte.

## Phase 6 : les autres machines

- Se brancher sur le core d'une autre machine (ssh, VPS) et voir ses spaces,
  terminaux et agents à côté de ceux de la machine locale.
- Ouvrir et enregistrer les fichiers de ces machines dans l'éditeur.

## Phase 7 : l'application installée et ses réglages

Spec : `docs/superpowers/specs/2026-11-12-phase7-application-design.md`.

Pouvoir se passer de l'app Herdr.

- Une application installée (empaquetée, avec son icône), lancée sans
  `npm run dev`.
- Les réglages : thème de l'application et thème de l'éditeur séparés, polices,
  raccourcis.
- Ce qui manque à l'usage, Antoine le corrige au fil de l'eau, hors phase.

## Hors phase : la vue agent

Spec : `docs/superpowers/specs/2026-12-03-vue-agent-design.md` (demande d'Antoine
du 3 décembre 2026). Bilan : `docs/notes/bilan-vue-agent.md`.

- Dans un panneau de Claude Code, passer du terminal à une conversation de la
  même session, et revenir. Faite, sur la branche `feature/vue-agent`.
- Pilotage direct par l'Agent SDK (spec
  `docs/superpowers/specs/2026-12-06-vue-agent-sdk-design.md`, bilan
  `docs/notes/bilan-vue-agent-sdk.md`) : Claude est lancé par l'hôte de Berger dans
  le terminal du panneau ; autorisations, questions, fin de plan, modèle, effort et
  mode se règlent dans la vue, sans lecture d'écran. Branche `feature/vue-agent-sdk`.
- Panneau d'agent sans terminal (spec
  `docs/superpowers/specs/2026-12-06-panneau-agent-design.md`, bilan
  `docs/notes/bilan-panneau-agent.md`) : chaque panneau neuf propose « Terminal » ou
  « Agent » ; un panneau d'agent est piloté par Berger lui-même, sans terminal.
  Branche `feature/panneau-agent`. Correction du 6 décembre 2026 : un Claude Code lancé
  dans un terminal reste un simple terminal (ni bascule ni vue agent), dans la colonne
  avec son état. Branche `fix/terminal-sans-vue-agent`.
- Ce que Claude dit en direct (spec `docs/superpowers/specs/2026-12-06-agent-direct-design.md`,
  bilan `docs/notes/bilan-agent-direct.md`) : texte au fil de l'eau, nouvel essai, temps
  écoulé des commandes, résumé des sous-agents, refus automatique, mise en arrière-plan
  (bouton et ⌃B), images jointes envoyées comme images. Branche `feature/agent-direct`.
- Revenir en arrière et démarrer plus vite (spec
  `docs/superpowers/specs/2026-12-06-agent-retour-demarrage-design.md`, bilan
  `docs/notes/bilan-agent-retour-demarrage.md`) : « Revenir ici » et double Échap (code,
  conversation ou les deux, comme Claude Code), et un Claude d'avance par compte pris par un
  panneau d'agent neuf. Branche `feature/agent-retour-demarrage`.
- Écrans, commandes et réglages venus du SDK (spec
  `docs/superpowers/specs/2026-12-06-agent-ecrans-commandes-design.md`, bilan
  `docs/notes/bilan-agent-ecrans-commandes.md`) : `/mcp`, `/agents`, `/context`, `/cost`,
  `/status` et `/reload` gérés par la vue, choix de la réflexion, carte « le modèle refuse ».
  Branche `feature/agent-ecrans-commandes`.
