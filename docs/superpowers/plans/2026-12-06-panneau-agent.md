# Panneau d'agent sans terminal Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Chaque nouveau panneau propose « Terminal » ou « Agent » avec un bouton par compte. Un panneau d'agent n'a aucun terminal : Berger pilote Claude lui-même par l'Agent SDK. Un Claude Code lancé dans un terminal retrouve la vue agent d'avant la PR #25.

**Architecture:** Un panneau d'agent est un bloc de mod du document `herdr-app` (`content: { mod: 'berger-agent', props }`), et l'écran de choix est un bloc `berger-nouveau`. Le processus principal garde une instance de la logique de l'hôte (`creerHote`, `src/hote/hote.ts`) par panneau d'agent, appelée directement, sans prise ni terminal. Chaque panneau d'agent reçoit une adresse fictive `agent:<id du bloc>`, et un faux `TerminalCore` est mêlé à ceux du core. La colonne, les sons, les notifications, les « vus » et la vue agent, tous rangés par adresse, marchent ainsi sans autre changement. Le pilotage d'un Claude de terminal (lecture d'écran, frappe) revient tel qu'il était au commit `3b0b548`.

**Tech Stack:** TypeScript, Electron 44, electron-vite, vitest, `@anthropic-ai/claude-agent-sdk` (déjà en dépendance).

**Spec:** `docs/superpowers/specs/2026-12-06-panneau-agent-design.md` (remplace la partie « hôte dans un terminal » de `2026-12-06-vue-agent-sdk-design.md`, dont le reste vaut toujours). Pas de maquette nouvelle : l'écran de choix suit le croquis de la spec et le style de l'écran de départ actuel (`.agent-depart`, `.agent-comptes`).

## Global Constraints

- Branche `feature/panneau-agent`, créée depuis `develop`. Pull request vers `develop` à la fin, sans la fusionner.
- Textes de l'interface en français avec les accents. Icônes lucide avec leur nom au survol (`title` et `aria-label`).
- Ne jamais utiliser les spaces ni les sessions d'Antoine : spaces `spbergertest…` et dossiers `berger-essai…` seulement, fermés ensuite. Ne rien modifier dans `~/.config/herdr-app/` ni dans `~/dev/playground/herdr-app-mod/`.
- Écrire le document `herdr-app` uniquement par `ecrireDoc` (`src/main/ecriture.ts`), jamais l'écraser.
- Lancer le compte `~/.claude` **sans** `CLAUDE_CONFIG_DIR`, et les autres comptes avec (`src/shared/comptes.ts`). Claude est lancé par `pathToClaudeCodeExecutable` (cible de `~/.local/bin/claude`), avec `settingSources: ['user', 'project', 'local']`.
- Un panneau d'agent ne dépend d'aucun terminal : ni shell caché, ni programme lancé dans un shell, ni prise Unix.
- Ne jamais perdre une conversation : en cas de doute, Claude s'arrête et la conversation se reprend par `resume`.
- Le réglage « Vue par défaut » (`vueAgent.vueParDefaut`) disparaît, sans réglage qui le remplace. Une valeur déjà écrite dans `reglages.json` est ignorée.
- Garder les règles dans des modules purs de `src/shared/`, testés dans `tests/`.
- Chaque tâche finit par `npm run typecheck`, `npm test`, puis un commit. Les tâches 3 à 5 finissent aussi par l'application vue : `npm run dev` avec un scénario, et les captures `BERGER_CAPTURE` relues.
- La vérification visuelle se fait dans Electron, avec `BERGER_CAPTURE` et les scénarios : Claude in Chrome ne peut pas atteindre une fenêtre Electron. Aucun identifiant de test n'est nécessaire, car les comptes Claude d'Antoine sont déjà connectés. Garder les essais réels courts, car ils consomment un peu des limites de Claude.

## Review Focus

- **Deux Berger ouverts (installé et `npm run dev`).** Le Berger qui ne possède pas un panneau ne lance jamais son Claude, même si on y tape un message : vue en lecture seule (tâche 3, test `panneau d'un autre Berger : jamais lancé`).
- **Panneau d'agent fermé depuis l'app Herdr.** Le bloc disparaît du document, et le Claude de ce panneau est arrêté (tâche 3, test `bloc disparu : Claude arrêté`).
- **`/clear` ou `/resume`, puis Berger relancé.** Le panneau reprend la dernière conversation, pas la première (tâche 3, test `session changée : props suivies`).
- **Berger relancé avec plusieurs panneaux d'agent.** Aucun Claude n'est lancé avant le premier message ou réglage (tâche 3, test `relance de Berger : aucun Claude lancé`).
- **Space ou onglet sans terminal (seulement des agents ou des écrans de choix).** Il garde sa place, son nom et son dossier, et fermer un écran de choix ne tue aucun terminal (tâche 1, tests `space sans terminal` et `fermer un écran de choix`).

---

### Task 1: Les règles des panneaux d'agent et des écrans de choix

**Files:**
- Create: `src/shared/panneau-agent.ts`
- Modify: `src/shared/document.ts` (actions `space.nouveau`, `onglet.nouveau`, `panneau.diviser`, nouvelle action `panneau.contenu`, `placeDe`)
- Modify: `src/shared/spaces.ts` (`terminauxDeLArbre`)
- Test: `tests/panneau-agent.test.ts`, `tests/document.test.ts`, `tests/spaces.test.ts`

**Interfaces — Produces:**

```ts
// src/shared/panneau-agent.ts
export const MOD_AGENT = 'berger-agent'
export const MOD_NOUVEAU = 'berger-nouveau'
export type PropsAgent = { compte: string; dossier: string; session: string | null; berger: string }
export type Contenu = { terminal: string } | { mod: string; props: unknown }
export type Panneau =
  | { genre: 'terminal'; adresse: string }
  | { genre: 'nouveau'; dossier: string }
  | { genre: 'agent'; props: PropsAgent }
  | { genre: 'autre' } // mod de l'app Herdr, contenu illisible
export function lirePanneau(content: unknown): Panneau // props invalides → 'autre'
export const adresseAgent = (panneau: string): string => `agent:${panneau}`
export const estAdresseAgent = (adresse: string): boolean // commence par 'agent:'
export const panneauDeAdresse = (adresse: string): string | null
export type PlaceAgent = { space: string; onglet: string; panneau: string; props: PropsAgent }
export function panneauxAgent(doc: unknown): PlaceAgent[]
export type EtatCore = 'idle' | 'working' | 'blocked' | 'done' | 'error'
export function etatCoreDe(e: EtatHote): EtatCore // repris de src/shared/terminal-hote.ts, même règle
export function terminalDePanneau(
  p: PlaceAgent,
  etat: EtatHote | null, // null : Claude pas lancé, ou panneau d'un autre Berger
  depuis: number | null, // ms du dernier changement d'état
  tour: number
): TerminalCore
```

`terminalDePanneau` rend `address: adresseAgent(p.panneau)`, `state: 'live'`, `labels: { 'herdr.space': p.space, 'herdr.tab': p.onglet }`, `cwd` et `foreground.cwd` égaux à `p.props.dossier`, `foreground.name: 'claude'` et `argv: ['claude']`, pour que `programme()` donne « Claude Code » avec l'icône `bot`. Il rend aussi `status: { state: etat ? etatCoreDe(etat) : 'idle', app: 'claude', title }`, où `title` est le sujet donné par l'état, sinon le dernier segment du compte. Il rend enfin `status_ms: depuis` et `turn: tour`.

Dans `document.ts`, le champ `adresse: string` de `space.nouveau`, `onglet.nouveau` et `panneau.diviser` devient `contenu: Contenu`. Il y a aussi une nouvelle action `{ type: 'panneau.contenu'; space; onglet; panneau; contenu: Contenu }`, qui remplace le contenu d'un bloc et garde son id et sa taille. Enfin, `placeDuPanneau(doc, panneau): { space; onglet; panneau } | null` est ajoutée à côté de `placeDe`.

`terminauxDeLArbre` rend aussi `adresseAgent(bloc.id)` pour un bloc `berger-agent`, et rien pour un bloc `berger-nouveau`.

- [ ] **Step 1: Write the failing tests**

`tests/panneau-agent.test.ts` :
- `lirePanneau` : `{terminal:'t1'}` → terminal ; `{mod:'berger-nouveau',props:{dossier:'/a'}}` → nouveau ; `{mod:'berger-agent',props:{compte:'/h/.claude',dossier:'/a',session:null,berger:'Berger'}}` → agent ; `{mod:'files',props:{}}` → autre ; `{mod:'berger-agent',props:{}}` → autre.
- `adresseAgent('p1') === 'agent:p1'`, `panneauDeAdresse('agent:p1') === 'p1'`, `panneauDeAdresse('t1') === null`.
- `panneauxAgent` trouve un bloc d'agent au fond d'un `row` / `column`, avec son space et son onglet.
- `terminalDePanneau` avec `etat: null` → `status.state === 'idle'` ; avec une demande en attente → `'blocked'` ; quand Claude travaille → `'working'` ; `programme(terminal).nom === 'Claude Code'`.

`tests/document.test.ts` :
- `panneau.diviser` avec `contenu: { mod: MOD_NOUVEAU, props: { dossier: '/a' } }` pose ce bloc.
- `panneau.contenu` remplace un bloc `berger-nouveau` par `{ terminal: 't9' }` en gardant `id` et `size`.
- `fermer un écran de choix` : `terminauxRetires(avant, appliquer(avant, panneau.fermer))` rend `[]`.

`tests/spaces.test.ts` :
- `space sans terminal` : un doc dont le seul onglet contient un bloc `berger-agent`, et le `TerminalCore` de `terminalDePanneau`. `construireVue` garde le space et l'onglet, son `dossier` vaut `props.dossier`, et l'agent est dans `space.terminaux`.

- [ ] **Step 2: Run them, expect FAIL** — `npx vitest run tests/panneau-agent.test.ts tests/document.test.ts tests/spaces.test.ts`

- [ ] **Step 3: Implement** the interfaces above. Then adjust the callers of the renamed field (`src/main/actions.ts` passes `contenu: { terminal: adresse }`): no change in behavior yet.

- [ ] **Step 4: Run `npm run typecheck` and `npm test`, expect PASS**

- [ ] **Step 5: Commit** — `git commit -m "Panneau d'agent : règles des blocs d'agent et d'écran de choix"`

---

### Task 2: Le Claude d'un terminal retrouve la vue d'avant la PR #25

The goal is to bring back, for a terminal where Claude Code runs, everything the PR #25 removed. Do it file by file from `git diff 3b0b548 c5a671f -- <file>`, without touching the path where the hôte pilots Claude (`pilote: 'hote'`). Task 3 moves that path out of the terminal.

**Files:**
- Restore: `src/main/agent-reglage.ts`, deleted by the PR. Take it back with `git show 3b0b548:src/main/agent-reglage.ts`.
- Modify: `src/main/agent.ts`, `src/main/agent-envoi.ts`, `src/shared/conversation.ts`, `src/shared/ecran-agent.ts`, `src/shared/jauges.ts`, `src/shared/commandes.ts`. These bring back reading the screen (`lireChoix`, `lireMode`), typing keys, the « Reprendre » / « Forcer » queue, the `/usage` screen, and gauges read from the status line, all for `pilote: 'terminal'`.
- Modify: `src/renderer/src/vue-agent.ts`, `agent-ecrans.ts`, `agent-jauges.ts`, `src/renderer/assets/vue-agent.css`. These bring back the cards answered by typing keys, the queue, the selectors that work by typing, and the `/usage` screen. They also remove the read-only banner and « Reprendre dans la vue agent ».
- Modify: `src/shared/vue-agent-pilote.ts`. `Pilote` becomes `'hote' | 'terminal' | 'lecture'`. `'lecture'` is a panel driven by another Berger (task 3). `bascule()` no longer returns `'vers-vue'`.
- Modify: `src/shared/reglages.ts`, `src/renderer/src/reglages.ts`, `src/shared/vue-panneau.ts`. These remove `vueParDefaut`: a terminal where Claude runs is always shown as a terminal first.
- Remove: the `berger:agent-vers-vue` IPC handler.
- Remove: the départ screen in a shell (`agent-depart.ts`, `berger:agent-lancer` on a terminal address). Keep the account-listing code (`berger:agent-comptes`), which task 4 reuses.
- Test: restore the tests from `3b0b548` that pinned this behavior (`tests/agent-envoi.test.ts`, `tests/conversation.test.ts`, `tests/ecran-agent.test.ts`, `tests/jauges.test.ts`), next to the tests the PR added for the hôte.

**Interfaces — Produces:** `EnvoiAgent` (`src/shared/vue-agent-pilote.ts`) carries both families of fields: those from before the PR for `pilote: 'terminal'` (screen choices, queue, mode read from the screen), and those added by the PR for `'hote'`. The renderer chooses what to show by `pilote`.

- [ ] **Step 1: Restore the old tests**, run them, expect FAIL where the code has moved — `npm test`
- [ ] **Step 2: Bring the main-process and shared code back** for `pilote: 'terminal'` until those tests pass. When a shared function changed shape in the PR and both uses need it, keep two names rather than one function with a flag.
- [ ] **Step 3: Bring the renderer back** for `pilote: 'terminal'`. Remove `vueParDefaut` and update `tests/reglages.test.ts` if it pins it. A `reglages.json` that still contains `vueParDefaut` must load without error.
- [ ] **Step 4: Run `npm run typecheck` and `npm test`, expect PASS**
- [ ] **Step 5: Look at the app.** Use `npm run dev` with `BERGER_SCENARIO=agent` and the steps from `3b0b548` that test a Claude in a terminal (`bascule,frappe,file,touches,question,usage`). Bring back those scenario steps in `src/main/scenario-agent.ts` from `3b0b548` if the PR removed them. Expected result: the scenario ends without « échec », and the `BERGER_CAPTURE` captures show the terminal toggle, a card answered by typing keys, and the `/usage` screen.
- [ ] **Step 6: Commit** — `git commit -m "Vue agent : le Claude d'un terminal retrouve la lecture d'écran et la frappe"`

---

### Task 3: Berger pilote les panneaux d'agent lui-même (processus principal)

**Files:**
- Modify: `src/hote/hote.ts`. Remove `ecrire`, `saisie`, the OSC 7501 reports, the event lines and the exit through `sortir`. `OptionsHote` loses `ecrire`, `sortir` and `delaiSortie`, and gains `fini?: () => void`, called after `quitter` or when Claude cannot start, once the error is in the state.
- Delete: `src/hote/index.ts`, `src/main/hote-client.ts`, `src/shared/terminal-hote.ts`, the second build entry in `electron.vite.config.ts`, `commandeHote` / `estHote` (`src/shared/comptes.ts`, `src/shared/spaces.ts`), and their tests (`tests/terminal-hote.test.ts`, `tests/hote-client.test.ts`). Keep `etatCoreDe`, which task 1 moved. In `src/shared/hote.ts`, keep only what is still used (`Ordre`, `Nouvelle`, `EtatHote`, `Demande`, `Reponse`, `MODES_HOTE`); `encoder`, `decoupeur`, `lireOrdre` and `cheminPrise` go.
- Create: `src/main/agents-panneau.ts`
- Modify: `src/main/agent.ts`. The `pilote: 'hote'` path reads the state and sends the orders through `agents-panneau` for an address `agent:…`, and is never taken for a terminal address. Every `terminal.*` call is guarded by `estAdresseAgent`.
- Modify: `src/main/vue.ts`. `suivreLaVue` takes `agents: () => TerminalCore[]` and mixes them into the table before `construireVue`. It also exposes `publier` so that `agents-panneau` can call it on every change.
- Modify: `src/main/actions.ts`. `space.nouveau`, `onglet.nouveau` and `panneau.diviser` write a `berger-nouveau` block (`props.dossier` = the requested folder, `homedir()` for a new space) and launch no terminal. They return the place of the new panel. New request `panneau.choisir`. `brancherActions` also returns `lancerTerminal(space, onglet, dossier): Promise<string>`.
- Modify: `src/main/index.ts` (wiring, confirmation on ⌘Q), `tests/faux/sdk.ts` if needed.
- Test: `tests/hote.test.ts` (adjusted), `tests/agents-panneau.test.ts`

**Interfaces — Consumes:** task 1 (`panneauxAgent`, `terminalDePanneau`, `adresseAgent`, `MOD_AGENT`, `PropsAgent`, `panneau.contenu`).

**Interfaces — Produces:**

```ts
// src/main/agents-panneau.ts
export type AgentsPanneau = {
  synchroniser(doc: unknown): void      // à chaque relecture du document
  terminaux(): TerminalCore[]           // pour suivreLaVue
  etat(panneau: string): EtatHote | null
  proprietaire(panneau: string): boolean // props.berger === nom de ce Berger
  props(panneau: string): PropsAgent | null
  ordre(panneau: string, o: Ordre): Promise<Nouvelle> // lance Claude au besoin (resume: props.session)
  lancer(panneau: string): void          // tout de suite (écran de choix)
  arreter(panneau: string): Promise<void>
  auTravail(): number                    // pour la confirmation de ⌘Q
  fermerTout(): Promise<void>
  surChangement(f: () => void): () => void
}
export function creerAgentsPanneau(o: {
  berger: string // basename(app.getPath('userData'))
  query: QueryFn
  claude: () => string
  ecrireProps(place: PlaceAgent, props: PropsAgent): Promise<void> // par ecrireDoc + panneau.contenu
  trace?: (ligne: string) => void
}): AgentsPanneau
```

```ts
// DemandeStructure, src/main/actions.ts
| { type: 'panneau.choisir'; space: string; onglet: string; panneau: string; dossier: string;
    choix: { genre: 'terminal' } | { genre: 'agent'; compte: string } }
```

`panneau.choisir` with `terminal` calls `lancerTerminal`, then writes `panneau.contenu { terminal }`. The new terminal is closed if the write fails, as in `ecrireEtPlacer`. With `agent`, it writes `panneau.contenu { mod: MOD_AGENT, props: { compte, dossier, session: null, berger } }`, then calls `agents.lancer(panneau)`.

The rules of `agents-panneau`:
- **Lazy start.** `synchroniser` creates an entry without a Claude for each agent block. `ordre` starts Claude (`creerHote` with `reprendre: props.session`) only when needed. The orders `envoyer`, `regler`, `commandes`, `nouvelle`, `reprendre` and `relancer` need it. `arreter`, and `quitter` with no Claude running, resolve without starting one.
- **Ownership.** If `props.berger` is not this Berger's name, `ordre` rejects with « Ce panneau est piloté par un autre Berger (<nom>). » and never starts a Claude.
- **Panel gone.** If a block is no longer in the document at `synchroniser`, its Claude is closed (`fermer()`).
- **Session followed.** When `etat.session` changes, `ecrireProps` is called with the new session (once per change).
- **Change notice.** On each state change, `surChangement` notifies, which leads to `publier` in `vue.ts` and to the update of the agent view in `agent.ts`.
- **Quitting Berger.** On `before-quit`, if `auTravail() > 0` and the quit does not come from an update or `install-app`, a single dialog asks « Arrêter les agents au travail ? » with « Quitter » and « Annuler ». Then `fermerTout()` runs.

`berger:agent-vers-terminal` for an address `agent:…`: Claude must be at rest. Berger sends the `quitter` order, then calls `lancerTerminal` in `props.dossier`, then writes `panneau.contenu { terminal }`. It then types `commandeReprise(compte, session)` into the new terminal, as the current code does in the hôte's shell.

- [ ] **Step 1: Write the failing tests** in `tests/agents-panneau.test.ts`, with the fake SDK from `tests/faux/sdk.ts`:
  - `relance de Berger : aucun Claude lancé`: `synchroniser` with two agent blocks, so the fake `query` is called 0 times; then `ordre(p1, envoyer)` calls it once with `resume` equal to `props.session`.
  - `panneau d'un autre Berger : jamais lancé`: `props.berger = 'Berger-dev'` while this Berger is `'Berger'`, so `ordre(envoyer)` rejects with the message above and `query` is never called; `terminaux()` shows the panel at `idle`.
  - `bloc disparu : Claude arrêté`: after `synchroniser` with a document that no longer has the block, the fake query is closed.
  - `session changée : props suivies`: the fake SDK gives `session: 's2'`, so `ecrireProps` is called with `session: 's2'`.
  - `etat bloqué`: a permission request makes `terminaux()[0].status.state === 'blocked'`.
- [ ] **Step 2: Run, expect FAIL** — `npx vitest run tests/agents-panneau.test.ts`
- [ ] **Step 3: Strip the terminal out of `hote.ts`**, adjust `tests/hote.test.ts`, and delete the files listed above
- [ ] **Step 4: Implement `agents-panneau.ts`**, then wire it into `index.ts`, `vue.ts`, `agent.ts` and `actions.ts`
- [ ] **Step 5: Run `npm run typecheck` and `npm test`, expect PASS**
- [ ] **Step 6: Commit** — `git commit -m "Panneau d'agent : Claude piloté par Berger, sans terminal"`

---

### Task 4: L'écran de choix et le panneau d'agent (fenêtre)

**Files:**
- Create: `src/renderer/src/panneau-choix.ts`, which replaces `agent-depart.ts` (already deleted in task 2). Take its account code from it: `berger:agent-comptes`, the last account first (`localStorage` key `berger.agent-compte`), and `cheminCompte`.
- Modify: `src/renderer/src/panneaux.ts`. A block is shown according to `lirePanneau(bloc.content)`:
  - `terminal`: as today.
  - `nouveau`: the choice screen.
  - `agent`: the agent view for `adresseAgent(bloc.id)`, with no toggle icon and with « Ouvrir dans le terminal » in the panel's menu.
  - `autre`: « Panneau de l'app Herdr », gray.
  Closing a working agent panel (`etat().vue.terminaux[adresse].agent` is `'travail'` or `'attente'`) first asks « Arrêter cet agent ? ».
- Modify: `src/renderer/src/vue-agent.ts`. For `pilote: 'lecture'`, show the conversation without the input field, with the line « Piloté par un autre Berger (<nom>) ».
- Modify: `src/renderer/assets/vue-agent.css`, reusing the `.agent-depart` and `.agent-comptes` style for `.panneau-choix`.

**Interfaces — Consumes:** `berger:structure` `panneau.choisir` (task 3); `lirePanneau`, `adresseAgent` (task 1).

The choice screen:
- One « Terminal » button (icon `terminal`), then one « Agent · <cheminCompte> » button per account (icon `bot`), then the folder (`props.dossier`, as `dossierAffiche`).
- « Terminal » has the keyboard when the panel appears: Enter launches it. ↑ and ↓ move between the buttons. Escape closes the empty panel (`panneau.fermer`). A click launches.
- While a request is pending, the buttons are disabled. An error is shown in red under the buttons for 8 s, as in the current départ screen.

- [ ] **Step 1: Implement the choice screen and the block display**
- [ ] **Step 2: Run `npm run typecheck` and `npm test`, expect PASS**
- [ ] **Step 3: Look at the app.** Use `npm run dev` with `BERGER_SCENARIO=cadre` in a test space: the splits now show the choice screen. Update the `cadre`, `selection`, `liens`, `copie`, `depot`, `defilement` and `reglages` scenarios that open a panel and expect a terminal: they choose « Terminal » through `panneau.choisir`. Expected result: each of these scenarios ends as before. A `BERGER_CAPTURE` of a split shows the choice screen as in the spec's sketch.
- [ ] **Step 4: Commit** — `git commit -m "Panneau d'agent : écran de choix et affichage du panneau"`

---

### Task 5: Le scénario agent, la vérification complète, le bilan

**Files:**
- Modify: `src/main/scenario-agent.ts`. In the panel steps (`permission`, `question`, `plan`, `pendant`, `reglages-hote`, `commandes`…), launch from the choice screen (account `~/.claude-antoine`, Haiku, manual mode) instead of the départ screen. New steps:
  - `choix`: Enter launches a terminal; an agent button launches an agent panel; `hc list` shows no new terminal for the agent panel.
  - `relance-berger`: steps 1 then 2, as `BERGER_SCENARIO=reprise`. The panel is back with its conversation, and the first message continues it.
  - `onglet-seul`: a tab that holds only an agent panel survives the relaunch, with its name and folder.
  - `autre-berger`: an agent block with `berger: 'Berger-essai'` is shown read-only.
  
  The `hc-send`, `lecture-seule` and `depart-claude` steps go away. `aller-retour` becomes « Ouvrir dans le terminal », after which the terminal shows `claude --resume`.
- Modify: `CLAUDE.md`. Update the paragraph on the agent view (no more hôte in a terminal, choice screen, agent panel), the list of steps, and remove `vueParDefaut`.
- Create: `docs/notes/bilan-panneau-agent.md`. It records what was seen, in particular whether the core or the Herdr app keeps a space with no terminal (its name and folder), and what was done about it per the spec.
- Modify: `docs/suivi/ROADMAP.md` (the agent view line).

- [ ] **Step 1: Write the new steps**, then run `npm run typecheck`
- [ ] **Step 2: Play all the agent-panel steps, then the terminal steps from task 2.** Expected result: no « échec », and the captures read back show the cards, the column with the right state, and the choice screen.
- [ ] **Step 3: Check the case of a space without a terminal** with Berger and the Herdr app both open. If its name or folder is lost, Berger writes them itself in the document through `ecrireDoc` (spec, « Où est rangé un panneau d'agent »), with a test in `tests/document.test.ts`.
- [ ] **Step 4: Write the bilan, ROADMAP and `CLAUDE.md`**, then run `npm test` and `npm run typecheck`
- [ ] **Step 5: Commit, push, and open the pull request to `develop`** without merging it
