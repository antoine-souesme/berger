# Vue agent pilotée directement (Agent SDK) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** La vue agent ne renvoie plus jamais au terminal : Claude Code est lancé et piloté par un petit programme, l'hôte, qui tourne dans le terminal du panneau et parle à Claude par l'Agent SDK ; Berger se branche à l'hôte.

**Architecture:** L'hôte (`src/hote/`) est un programme Node lancé par le shell du panneau avec le Node d'Electron (`ELECTRON_RUN_AS_NODE=1`). Il appelle `query()` de `@anthropic-ai/claude-agent-sdk` avec le `claude` installé, annonce son état au core par OSC 7501, et ouvre une prise Unix où Berger (processus principal) se branche en NDJSON. La conversation affichée vient toujours du journal `.jsonl` (code actuel de `src/shared/conversation.ts`) ; l'hôte donne seulement ce que le journal n'a pas (demande en attente, travail, mode, modèle, effort, jauges, commandes). La lecture d'écran et la frappe de touches disparaissent ; un Claude lancé dans le terminal reste visible en lecture seule.

**Tech Stack:** TypeScript, Electron 44, electron-vite, vitest, `@anthropic-ai/claude-agent-sdk` (nouvelle dépendance, dernière version publiée ; 0.3.337 au 6 décembre 2026), `net` de Node pour la prise Unix.

**Spec:** `docs/superpowers/specs/2026-12-06-vue-agent-sdk-design.md` (suite de `docs/superpowers/specs/2026-12-03-vue-agent-design.md`, dont l'apparence reste). Pas de maquette nouvelle : l'apparence suit la maquette du 3 décembre citée dans cette spec.

## Global Constraints

- Branche `feature/vue-agent-sdk`, créée depuis `develop` ; pull request vers `develop` à la fin, sans la fusionner.
- Textes de l'interface en français avec accents ; icônes lucide avec nom au survol (`title` et `aria-label`), comme le reste de la vue.
- Jamais les spaces ni les sessions d'Antoine : spaces `spbergertest…`, dossiers `berger-essai…`, fermés ensuite. Ne rien modifier dans `~/.config/herdr-app/` ni dans `~/dev/playground/herdr-app-mod/`.
- Compte `~/.claude` lancé **sans** `CLAUDE_CONFIG_DIR` (sinon sa connexion n'est pas retrouvée) ; les autres comptes avec (`src/shared/comptes.ts`).
- Claude lancé par `pathToClaudeCodeExecutable` = cible de `~/.local/bin/claude` ; `settingSources: ['user', 'project', 'local']`.
- Berger reste un outil personnel, jamais distribué (abonnement : voir la spec, Contraintes).
- Règles dans des modules purs de `src/shared/`, testés dans `tests/`.
- L'hôte ne doit jamais faire perdre une conversation : en cas de doute il s'arrête proprement, la conversation se reprend par `--resume`.
- Chaque tâche finit par `npm run typecheck`, `npm test`, puis un commit. Les tâches 6 à 8 finissent aussi par l'application vue (`npm run dev` avec le scénario, captures `BERGER_CAPTURE` relues).
- La vérification visuelle se fait dans Electron avec `BERGER_CAPTURE` et les scénarios (Claude in Chrome ne peut pas atteindre une fenêtre Electron) ; aucun identifiant de test n'est nécessaire, les comptes Claude d'Antoine sont déjà connectés. Les essais réels consomment un peu des limites de Claude : les garder courts.

## Review Focus

- Berger quitté pendant qu'une autorisation attend, puis relancé : la carte réapparaît telle quelle et la réponse part une seule fois (tâche 4, test `rebranchement renvoie la demande en attente`).
- Deux fenêtres (ou un Berger relancé) répondent à la même demande : seule la première réponse compte, la seconde reçoit une erreur (tâche 4, test `seconde réponse refusée`).
- Texte collé dans le terminal de l'hôte pendant une autorisation : gardé, puis envoyé après la réponse, jamais perdu (tâche 3 et tâche 4, test `saisie gardée pendant une demande`).
- Hôte d'une ancienne version du protocole (Berger réinstallé) : la vue le dit et propose la relance, ne plante pas et n'envoie rien (tâche 5, test `version différente`).
- `claude` absent ou compte déconnecté : l'hôte affiche l'erreur dans son terminal et la vue la montre, le shell revient (tâche 4, test `erreur de lancement`).

---

### Task 1: Le protocole entre Berger et l'hôte

**Files:**
- Create: `src/shared/hote.ts`
- Test: `tests/hote-protocole.test.ts`

**Interfaces — Produces:**

```ts
export const PROTOCOLE = 1
export type ModeHote = 'default' | 'acceptEdits' | 'plan' | 'auto' | 'bypassPermissions'
export type Demande =
  | { id: string; genre: 'permission'; outil: string; resume: string; detail: string; toujours: boolean }
  | { id: string; genre: 'question'; questions: { question: string; entete: string; options: { libelle: string; detail?: string }[]; plusieurs: boolean }[] }
  | { id: string; genre: 'plan'; plan: string; modes: ModeHote[] }
export type JaugeHote = { pct: number; remise: number | null } // remise : ms depuis l'époque
export type EtatHote = {
  protocole: number
  session: string | null   // identifiant de la conversation
  compte: string           // dossier du compte
  dossier: string          // dossier de travail
  travaille: boolean
  demande: Demande | null
  mode: ModeHote | null
  modele: string | null
  effort: string | null
  contexte: JaugeHote | null
  cinqHeures: JaugeHote | null
  semaine: JaugeHote | null
  suggestion: string | null
  erreur: string | null
}
// Berger → hôte. `n` : numéro de la requête, repris dans la réponse.
export type Ordre =
  | { n: number; type: 'envoyer'; texte: string } // fichiers et images joints : leurs chemins dans le texte, comme aujourd'hui
  | { n: number; type: 'arreter' }
  | { n: number; type: 'repondre'; id: string; reponse: Reponse }
  | { n: number; type: 'regler'; quoi: 'modele' | 'effort' | 'mode'; valeur: string }
  | { n: number; type: 'commandes' }
  | { n: number; type: 'nouvelle' }                 // /clear
  | { n: number; type: 'reprendre'; session: string } // /resume
  | { n: number; type: 'relancer' }                 // /restart, mise à jour
  | { n: number; type: 'quitter' }                  // « Ouvrir dans le terminal »
  | { n: number; type: 'arreter-fond'; tache: string }
export type Reponse =
  | { genre: 'permission'; choix: 'oui' | 'toujours' | 'non'; mot?: string }
  | { genre: 'question'; reponses: Record<string, string> }
  | { genre: 'plan'; choix: ModeHote | 'continuer'; mot?: string }
// Hôte → Berger.
export type Nouvelle =
  | { type: 'etat'; etat: EtatHote }
  | { type: 'resultat'; n: number; ok: true; valeur?: unknown }
  | { type: 'resultat'; n: number; ok: false; erreur: string }
export function encoder(m: Ordre | Nouvelle): string            // une ligne JSON + '\n'
export function decoupeur(): (morceau: string) => unknown[]       // lignes complètes, JSON parsé, lignes invalides ignorées
export function lireOrdre(v: unknown): Ordre | null               // null si la forme est mauvaise
export function lireNouvelle(v: unknown): Nouvelle | null
export function cheminPrise(cache: string, terminal: string): string // `${cache}/berger/hotes/${terminal}.sock`
```

- [ ] **Step 1: Write the failing tests** in `tests/hote-protocole.test.ts` :
  - `encoder puis decoupeur rend le message` : `decoupeur()(encoder(o))` vaut `[o]` pour un `Ordre` de chaque type.
  - `decoupeur garde une ligne coupée` : `d('{"n":1,"ty')` → `[]`, puis `d('pe":"arreter"}\n')` → `[{ n: 1, type: 'arreter' }]`.
  - `ligne invalide ignorée` : `d('pas du json\n{"n":2,"type":"commandes"}\n')` → un seul message.
  - `lireOrdre refuse une forme mauvaise` : `lireOrdre({ n: 1, type: 'envoyer' })` (sans `texte`) → `null` ; `lireOrdre({ n: 1, type: 'inconnu' })` → `null`.
  - `cheminPrise` : `cheminPrise('/Users/a/.cache', 't12')` → `'/Users/a/.cache/berger/hotes/t12.sock'` ; refuse (`throw`) un identifiant hors `/^[\w-]+$/`.
- [ ] **Step 2: Run `npx vitest run tests/hote-protocole.test.ts`** — Expected: FAIL (module absent).
- [ ] **Step 3: Implement `src/shared/hote.ts`** avec les signatures ci-dessus (validation à la main, sans bibliothèque).
- [ ] **Step 4: Run `npx vitest run tests/hote-protocole.test.ts`** — Expected: PASS.
- [ ] **Step 5: Commit** — `git commit -m "Hôte : protocole entre Berger et l'hôte de Claude"`

### Task 2: Traduire les demandes du SDK, et les réponses

**Files:**
- Create: `src/shared/demandes.ts`
- Test: `tests/demandes.test.ts`

**Interfaces:**
- Consumes: `Demande`, `Reponse`, `ModeHote` (tâche 1).
- Produces:

```ts
// `entree` : l'entrée de l'outil reçue par canUseTool ; `suggestions` : celles du SDK.
export function demandeDe(id: string, outil: string, entree: Record<string, unknown>, suggestions: unknown[] | undefined): Demande
// Le résultat à rendre à canUseTool (forme PermissionResult du SDK).
export function resultatDe(d: Demande, r: Reponse, entree: Record<string, unknown>, suggestions: unknown[] | undefined):
  | { behavior: 'allow'; updatedInput: Record<string, unknown>; updatedPermissions?: unknown[] }
  | { behavior: 'deny'; message: string; interrupt?: boolean }
export function resumeOutil(outil: string, entree: Record<string, unknown>): string // « Bash : npm test », « Edit : src/a.ts »
```

Règles (copiées de la spec, point « La conversation ») :
- `AskUserQuestion` → `genre: 'question'` ; la réponse rend `allow` avec `updatedInput = { ...entree, answers: reponses }` (forme exacte des `answers` : à vérifier dans `sdk-tools.d.ts` du paquet installé, `AskUserQuestionInput`).
- `ExitPlanMode` → `genre: 'plan'` avec `plan = entree.plan` et `modes = ['auto', 'acceptEdits', 'default']` (mêmes choix que Claude Code) ; un mode choisi rend `allow` avec `updatedPermissions: [{ type: 'setMode', mode, destination: 'session' }]` ; `continuer` rend `deny` avec le mot d'Antoine (ou « Continue à planifier. »).
- Tout autre outil → `genre: 'permission'`, `toujours = !!suggestions?.length` ; `oui` → `allow`, entrée inchangée ; `toujours` → `allow` + `updatedPermissions: suggestions` ; `non` → `deny` avec `mot ?? 'Refusé par Antoine.'`.

- [ ] **Step 1: Write the failing tests** : `question devient une carte à cases` (`multiSelect: true` → `plusieurs: true`), `réponse à une question`, `plan : mode choisi`, `plan : continuer avec un mot`, `permission sans suggestion : pas de toujours`, `toujours rend les suggestions`, `refus avec un mot`, `resumeOutil Bash et Edit`.
- [ ] **Step 2: Run `npx vitest run tests/demandes.test.ts`** — Expected: FAIL.
- [ ] **Step 3: Implement `src/shared/demandes.ts`.**
- [ ] **Step 4: Run `npx vitest run tests/demandes.test.ts`** — Expected: PASS.
- [ ] **Step 5: Commit** — `git commit -m "Hôte : demandes du SDK traduites en cartes"`

### Task 3: Le terminal de l'hôte (état pour le core, lignes, saisie)

**Files:**
- Create: `src/shared/terminal-hote.ts`
- Test: `tests/terminal-hote.test.ts`

**Interfaces — Produces:**

```ts
export type EtatCore = 'idle' | 'working' | 'blocked' | 'done' | 'error' | 'clear'
// OSC 7501 : ESC ] 7501 ; champs séparés par ':' ; BEL. Exemple : '\x1b]7501;state=blocked:kind=permission:app=claude\x07'
export function rapport7501(etat: EtatCore, kind?: 'permission' | 'question', msg?: string): string
export function etatCoreDe(e: EtatHote): EtatCore // demande → blocked, travaille → working, erreur → error, sinon idle
export function ligneTitre(e: EtatHote): string    // « Vue agent de Berger · compte antoine · ~/dev/x · conversation 1a2b »
export function ligneEvenement(avant: EtatHote | null, apres: EtatHote): string | null // « Message reçu », « Autorisation demandée : Bash », « Question posée », « Fini », « Erreur : … », sinon null
// Saisie brute (stdin en mode raw) : textes complets à envoyer, collages compris (ESC[200~ … ESC[201~), et touches.
export function lecteurSaisie(): (morceau: string) => ({ type: 'texte'; texte: string } | { type: 'arret' })[]
```

- Format OSC vérifié dans le binaire de Claude Code 2.1.337 : `ESC ] 7501 ; state=…` avec des champs `cle=valeur` joints par `:` ; `state=clear` efface. Avant d'écrire, confirmer les clés acceptées par herdr-core dans `docs/notes/hc-schema.json` (schéma `Status` : `app`, `kind`, `msg`, `progress`) et retirer `:` et caractères de contrôle de `msg`.
- Saisie : Entrée termine un texte tapé ; un collage entre `ESC[200~` et `ESC[201~` donne un texte entier (les `hc send` arrivent ainsi) ; Échap seul et Ctrl-C (`\x03`) donnent `arret` ; Retour arrière efface le dernier caractère ; le reste est ignoré.

- [ ] **Step 1: Write the failing tests** : `rapport blocked permission` (chaîne exacte ci-dessus), `msg nettoyé` (`'a:b\n'` → `'a b'`), `etatCoreDe` (quatre cas), `ligneEvenement` (`Autorisation demandée : Bash` quand une demande permission apparaît ; `null` quand rien ne change), `collage entier` (`'\x1b[200~bonjour\nà toi\x1b[201~'` → un texte `'bonjour\nà toi'`), `texte tapé puis Entrée`, `Échap et Ctrl-C arrêtent`, `collage coupé en deux morceaux`.
- [ ] **Step 2: Run `npx vitest run tests/terminal-hote.test.ts`** — Expected: FAIL.
- [ ] **Step 3: Implement `src/shared/terminal-hote.ts`.**
- [ ] **Step 4: Run `npx vitest run tests/terminal-hote.test.ts`** — Expected: PASS.
- [ ] **Step 5: Commit** — `git commit -m "Hôte : état pour le core, lignes et saisie du terminal"`

### Task 4: L'hôte

**Files:**
- Create: `src/hote/hote.ts` (logique, testable), `src/hote/index.ts` (point d'entrée : arguments, stdin, stdout, prise)
- Modify: `electron.vite.config.ts` (deuxième entrée du processus principal : `build.rollupOptions.input = { index: 'src/main/index.ts', hote: 'src/hote/index.ts' }`, SDK inclus dans le fichier de l'hôte pour que tout soit chargé au démarrage), `package.json` (dépendance `@anthropic-ai/claude-agent-sdk`)
- Test: `tests/hote.test.ts`, faux SDK `tests/faux/sdk.ts`

**Interfaces:**
- Consumes: tâches 1 à 3.
- Produces:

```ts
export type QueryFn = typeof import('@anthropic-ai/claude-agent-sdk').query
export type OptionsHote = {
  compte: string; maison: string; dossier: string; reprendre: string | null
  claude: string            // chemin de l'exécutable
  query: QueryFn            // le vrai, ou un faux en test
  ecrire: (s: string) => void // stdout du terminal
}
export type Hote = {
  etat(): EtatHote
  ordre(o: Ordre): Promise<Nouvelle>        // la réponse à renvoyer
  saisie(t: { type: 'texte'; texte: string } | { type: 'arret' }): void
  surEtat(f: (e: EtatHote) => void): () => void
  fermer(): Promise<void>
}
export function creerHote(o: OptionsHote): Hote
```

Comportement (spec, « L'hôte » et « Ce qui change pour Antoine ») :
- `query({ prompt: file, options })` en entrée continue : `file` est un `AsyncIterable<SDKUserMessage>` ; options : `cwd: dossier`, `pathToClaudeCodeExecutable: claude`, `settingSources: ['user','project','local']`, `env` = `process.env` plus `CLAUDE_CONFIG_DIR: compte` sauf si `compte === maison + '/.claude'` (alors la variable est retirée), `resume` si `reprendre`, `canUseTool`, `includePartialMessages: false`, `promptSuggestions: true`.
- `envoyer` pendant le travail : message poussé avec `priority: 'next'` ; au repos, sans priorité.
- `canUseTool` → `demandeDe`, `etat.demande` posé, état diffusé ; attend la première `repondre` dont l'`id` correspond ; une seconde réponse au même `id` reçoit `{ ok: false, erreur: 'Déjà répondu.' }`.
- `arreter` → `interrupt()` ; une demande en attente reçoit `deny` avec `interrupt: true`.
- `regler` : `modele` → `setModel`, `mode` → `setPermissionMode`, `effort` → `applyFlagSettings({ effortLevel })`.
- `commandes` → `supportedCommands()`.
- `nouvelle` / `reprendre` / `relancer` : au repos seulement (sinon `ok: false`, « Claude travaille. ») ; ferme la requête en cours et en ouvre une autre (sans `resume`, avec `resume: session`, avec `resume` de la session courante).
- `quitter` : au repos seulement ; ferme la requête, rend `ok`, puis le processus sort avec le code 0.
- `arreter-fond` → `stopTask(tache)`.
- Messages du SDK : `system/init` donne `session`, `model`, `permissionMode` ; `result` remet `travaille = false` et donne `contexte` (via `getContextUsage()`) ; `rate_limit_event` donne `cinqHeures` et `semaine` ; `prompt_suggestion` donne `suggestion` ; une erreur de lancement pose `erreur` et l'écrit dans le terminal.
- Chaque changement d'état : `rapport7501(etatCoreDe(e), …)` et `ligneEvenement` écrits sur `ecrire`.
- Saisie : `texte` → comme `envoyer` ; pendant une demande, gardé et envoyé juste après la réponse ; `arret` → comme `arreter`.
- `index.ts` : lit `--berger-hote --compte <dossier> [--reprendre <id>]`, `cwd` = dossier de travail, `HC_TERMINAL_ID` pour la prise (`cheminPrise(~/.cache, id)`, ancien fichier supprimé, droits `0600`) ; stdin en raw ; à chaque branchement, envoie d'abord `{ type: 'etat' }` ; écrit `ligneTitre` au départ. Ctrl-C ne tue pas le processus (pris par la saisie). Sortie propre sur `quitter`, sur SIGTERM et SIGHUP (prise supprimée, `rapport7501('clear')`).

- [ ] **Step 1: Write the fake SDK** `tests/faux/sdk.ts` : une `query` qui lit la file d'entrée, rend des messages programmés par le test, enregistre `interrupt`, `setModel`, `setPermissionMode`, `applyFlagSettings`, `stopTask`, et appelle `canUseTool` quand le test le demande.
- [ ] **Step 2: Write the failing tests** in `tests/hote.test.ts` :
  - `compte par défaut sans CLAUDE_CONFIG_DIR` et `autre compte avec` (options reçues par le faux).
  - `envoi au repos puis pendant le travail` (le second a `priority: 'next'`).
  - `autorisation : état bloqué puis réponse` (`rapport7501('blocked','permission')` écrit, puis `idle`).
  - `rebranchement renvoie la demande en attente` (un second `surEtat` reçoit `demande` non nulle tant qu'on n'a pas répondu).
  - `seconde réponse refusée`.
  - `saisie gardée pendant une demande` (texte reçu par `saisie` pendant la demande, envoyé au faux seulement après `repondre`).
  - `arrêt refuse la demande en attente` (`deny` avec `interrupt: true`).
  - `nouvelle conversation refusée au travail`, `reprendre ouvre une requête avec resume`.
  - `erreur de lancement` (le faux lève une erreur : `etat.erreur` posé, ligne écrite, `rapport7501('error')`).
- [ ] **Step 3: Run `npx vitest run tests/hote.test.ts`** — Expected: FAIL.
- [ ] **Step 4: Implement `src/hote/hote.ts` puis `src/hote/index.ts`**, et la config de build.
- [ ] **Step 5: Run `npx vitest run tests/hote.test.ts`, puis `npm run typecheck` et `npx electron-vite build`** — Expected: PASS ; `out/main/hote.js` existe.
- [ ] **Step 6: Essai réel, sans Berger** : dans un space de test (`hc run --bg --keep --no-parent --label herdr.space=spbergertest<hex> --label herdr.tab=tbbergertest<hex> -- zsh`, `--cwd` sur un dossier `berger-essai…`), taper `ELECTRON_RUN_AS_NODE=1 <chemin d'Electron> out/main/hote.js --berger-hote --compte ~/.claude-antoine` par `hc send`, puis `hc send <t> "Dis juste bonjour."`. Expected : `hc get <t>` montre `status.state` passer à `working` puis `idle` ; `hc read <t>` montre la ligne de titre et « Message reçu » / « Fini » ; le journal `~/.claude-antoine/projects/<dossier>/<session>.jsonl` contient la réponse. Fermer le space.
- [ ] **Step 7: Commit** — `git commit -m "Hôte : Claude piloté par l'Agent SDK dans un terminal du core"`

### Task 5: Berger se branche à l'hôte, et le lance

**Files:**
- Create: `src/main/hote-client.ts`
- Modify: `src/shared/comptes.ts` (commande de lancement de l'hôte)
- Test: `tests/comptes.test.ts` (ajouts), `tests/hote-client.test.ts`

**Interfaces:**
- Consumes: tâche 1 ; `Compte` de `src/shared/comptes.ts`.
- Produces:

```ts
// src/shared/comptes.ts
export function commandeHote(c: Compte, maison: string, electron: string, script: string, reprendre: string | null): string
// → "ELECTRON_RUN_AS_NODE=1 '<electron>' '<script>' --berger-hote --compte '<dossier>'" [+ " --reprendre <id>"]
export const estHote = (argv: string[] | undefined): boolean // argv contient '--berger-hote'

// src/main/hote-client.ts
export type Branchement = {
  etat(): EtatHote | null           // null tant que rien n'est reçu
  ordre(o: Omit<Ordre, 'n'>): Promise<{ ok: true; valeur?: unknown } | { ok: false; erreur: string }>
  fermer(): void
}
export function brancher(prise: string, surEtat: (e: EtatHote) => void, surFin: () => void): Branchement
```

- `commandeHote` échappe comme `commandeLancement` (refuse un `'` dans un chemin), `reprendre` validé par `/^[\w-]+$/`.
- `brancher` : se rebranche toutes les 500 ms tant que `fermer` n'est pas appelé (hôte pas encore prêt, ou relancé) ; `ordre` rejette après 10 s sans réponse (« L'hôte ne répond pas. ») ; un état dont `protocole !== PROTOCOLE` est rendu tel quel et la vue décide (tâche 6).

- [ ] **Step 1: Write the failing tests** : `commandeHote compte par défaut` (pas de `CLAUDE_CONFIG_DIR` dans la chaîne, c'est l'hôte qui décide), `commandeHote avec reprise`, `commandeHote refuse un identifiant suspect`, `estHote`. Dans `tests/hote-client.test.ts`, avec un vrai serveur `net` sur une prise du dossier temporaire : `premier état reçu`, `ordre et réponse appariés par n`, `rebranchement après fermeture du serveur`, `ordre sans réponse rejeté` (minuterie factice), `version différente` (état avec `protocole: 0` rendu sans erreur).
- [ ] **Step 2: Run `npx vitest run tests/comptes.test.ts tests/hote-client.test.ts`** — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run the same tests** — Expected: PASS.
- [ ] **Step 5: Commit** — `git commit -m "Berger : branchement à l'hôte et commande de lancement"`

### Task 6: La vue agent passe par l'hôte (processus principal)

**Files:**
- Modify: `src/main/agent.ts`, `src/main/agent-envoi.ts`, `src/main/agent-reglage.ts`, `src/preload/index.ts` si une méthode change
- Delete (ce qui ne sert plus qu'à la lecture d'écran) : `lireChoix`, `sansCurseur`, `memeChoix` de `src/shared/conversation.ts` ; `src/shared/ecran-agent.ts` sauf `MODELES` et `EFFORTS` ; `lirePanneauUsage`, `lireUsage`, `usageDe`, `avecUsage` de `src/shared/jauges.ts` ; dans `agent-envoi.ts` : `envoyerMessage`, `reprendreFile`, `forcerFile`, `repondreChoix`, `changerConversation`, `releverUsage`, `arreterTour`, et leurs tests
- Test: `tests/jauges.test.ts` (ajout), tests supprimés avec leur code

**Interfaces:**
- Consumes: tâches 1, 5.
- Produces — nouveau message poussé à la fenêtre (remplace `Envoi` de `agent.ts`) :

```ts
type Envoi = {
  adresse: string
  pilote: 'hote' | 'terminal' | null   // hôte au premier plan, Claude Code en terminal, ou shell
  session: boolean
  remise?: boolean
  elements: Element[]
  sousAgents: SousAgent[]
  fonds: CommandeFond[]
  jetons: number
  artefact: Artefact | null
  miseAJour: string | null
  attente: boolean
  travaille: boolean                    // pilote 'hote' seulement
  demande: Demande | null               // pilote 'hote' seulement
  mode: ModeHote | null
  modele: string | null
  effort: string | null
  jauges: Jauges | null
  suggestion: string | null
  versionHote: 'ok' | 'ancienne' | null // protocole différent : relance proposée
  erreur: string | null
}
// src/shared/jauges.ts
export function jaugesDeHote(e: EtatHote, maintenant: number): Jauges // même forme qu'avant, `age: 0`
```

- `relever` : `terminal.get` ; si `estHote(foreground.argv)` → branchement (un par adresse, gardé dans le `Suivi`, fermé dans `berger:agent-oublier`) ; session et journal à partir de `etat.session` et `etat.compte` (journal : `<compte>/projects/<dossier encodé>/<session>.jsonl`, même règle que `journalDe`) ; sinon, Claude Code en terminal : suivi du journal comme aujourd'hui (`sessionDe`), **sans** `terminal.read` ; `pilote: 'terminal'`, `demande: null`.
- IPC, toutes au format `{ ok: true } | { erreur: string }` actuel :
  - gardés et reroutés vers l'hôte : `berger:agent-envoyer` (`envoyer` ; les chemins joints restent dans le texte comme aujourd'hui), `berger:agent-arreter`, `berger:agent-regler` (`regler`), `berger:agent-commandes` (liste de l'hôte + `INTEGREES` de Berger), `berger:agent-relancer` (`relancer`), `berger:agent-changer-conversation` (`reprendre`), `berger:agent-fond-arreter` (`arreter-fond`, avec l'identifiant de tâche du journal).
  - `berger:agent-choisir` devient `berger:agent-repondre` `{ adresse, id, reponse: Reponse }`.
  - `berger:agent-lancer` : `shellPret` puis `lancerClaude` (inchangés) avec `commandeHote(compte, homedir(), process.execPath, <chemin de out/main/hote.js>, null)`.
  - nouveaux : `berger:agent-vers-terminal` (ordre `quitter`, puis attente du shell comme `relancerClaude`, puis `commandeReprise(compte, maison, session)`), `berger:agent-vers-vue` (Claude Code en terminal au repos : `/exit` puis `commandeHote(…, session)`, même mécanique que `relancerClaude`).
  - supprimés : `berger:agent-usage`, `berger:agent-forcer`, `berger:agent-reprendre`.
- Le chemin de `hote.js` vient de `join(__dirname, 'hote.js')` (même dossier `out/main/` en dev et dans `Berger.app`).

- [ ] **Step 1: Write the failing test** `jaugesDeHote` : contexte 62 % → `contexte.pct === 62` ; `cinqHeures: null` → jauge absente ; `remise` gardée.
- [ ] **Step 2: Run `npx vitest run tests/jauges.test.ts`** — Expected: FAIL.
- [ ] **Step 3: Implement** `jaugesDeHote`, puis le nouveau `relever`, les IPC, et les suppressions.
- [ ] **Step 4: Run `npm run typecheck && npm test`** — Expected: PASS (les tests de code supprimé sont partis avec lui).
- [ ] **Step 5: Commit** — `git commit -m "Vue agent : passe par l'hôte, plus de lecture d'écran"`

### Task 7: La vue agent passe par l'hôte (fenêtre)

**Files:**
- Modify: `src/renderer/src/vue-agent.ts`, `src/renderer/src/agent-ecrans.ts` (retrait de l'écran `/usage`), `src/renderer/src/agent-depart.ts`, `src/renderer/src/agent-jauges.ts`, `src/renderer/src/panneaux.ts` (icônes de bascule), `src/renderer/src/main.css` si besoin
- Test: `tests/vue-panneau.test.ts` si la règle de bascule y vit, sinon règle pure nouvelle dans `src/shared/vue-agent-pilote.ts` + `tests/vue-agent-pilote.test.ts`

**Interfaces:**
- Consumes: `Envoi` (tâche 6), `Demande`, `Reponse` (tâche 1).
- Produces: `export function boutonsDemande(d: Demande): { libelle: string; reponse: Reponse | null; mot?: true }[]` dans `src/shared/vue-agent-pilote.ts` (`reponse: null` + `mot` = bouton qui ouvre un champ pour un mot), et `export function bascule(pilote: Envoi['pilote']): 'vers-terminal' | 'vers-vue' | 'depart' | null`.

Comportement :
- Carte (remplace `carteChoix`) : permission → « Autoriser », « Toujours autoriser » (si `toujours`), « Refuser », « Refuser avec un mot » ; question → une rangée par question, boutons ou cases (`plusieurs`), « Autre » avec champ libre, puis « Répondre » ; plan → le plan en Markdown (même rendu que les réponses), un bouton par mode (« Lancer en auto », « Lancer en validant les modifications », « Lancer en validant tout »), « Continuer à planifier » avec un mot. Même apparence que la carte actuelle (bord qui pulse deux fois, lueur).
- Plus de file « Reprendre / Forcer » : un message envoyé pendant le travail part tout de suite ; il reste grisé jusqu'à ce qu'il apparaisse dans le journal, et revient dans le champ si l'hôte répond une erreur.
- Sélecteurs modèle / effort / mode : actifs aussi pendant le travail ; valeurs de l'hôte ; `MODES` remplacés par `ModeHote` avec les libellés actuels (manuel = `default`, modifications = `acceptEdits`, plan, auto ; `bypassPermissions` non proposé, comme `sans-limite` aujourd'hui).
- `/usage` est retirée de la liste des commandes (spec) ; les jauges suffisent.
- La pastille « Mise à jour » appelle `berger:agent-relancer`.
- `pilote: 'terminal'` : conversation en lecture seule ; à la place du champ, un bandeau « Claude tourne dans le terminal » avec le bouton « Reprendre dans la vue agent » (`berger:agent-vers-vue`), inactif quand Claude travaille.
- `pilote: 'hote'` : l'icône terminal du bandeau du panneau devient « Ouvrir dans le terminal » (`berger:agent-vers-terminal`), inactive quand Claude travaille.
- `versionHote: 'ancienne'` : bandeau « L'hôte vient d'une ancienne version de Berger » avec « Relancer » (`berger:agent-relancer`), inactif au travail.
- `erreur` : affichée au-dessus du champ en rouge, comme les erreurs actuelles.
- Écran de départ : inchangé à l'œil ; le clic lance l'hôte.

- [ ] **Step 1: Write the failing tests** `boutonsDemande` (permission avec et sans `toujours`, plan : trois modes + continuer) et `bascule` (quatre cas).
- [ ] **Step 2: Run `npx vitest run tests/vue-agent-pilote.test.ts`** — Expected: FAIL.
- [ ] **Step 3: Implement** la règle pure, puis la fenêtre.
- [ ] **Step 4: Run `npm run typecheck && npm test`** — Expected: PASS.
- [ ] **Step 5: Vue dans l'application** : `npm run dev` avec `BERGER_DONNEES=<dossier à part>` (workspace vide, comme le scénario `agent`), lancer l'hôte depuis l'écran de départ dans un space de test, demander « Lance `ls` » pour avoir une autorisation ; `BERGER_CAPTURE` sur la carte, puis sur le bandeau d'un `claude` lancé par `hc run` (lecture seule). Relire les captures : carte lisible, aucun texte anglais, aucune icône sans nom au survol.
- [ ] **Step 6: Commit** — `git commit -m "Vue agent : cartes, bascule et lecture seule pour l'hôte"`

### Task 8: Le scénario, la vérification complète, le bilan

**Files:**
- Modify: `src/main/scenario-agent.ts` (étapes qui tapaient des touches ou lisaient l'écran : `bascule`, `permissions` côté carte, `question`, `relance`, `reprise`, `usage` retirée, `touches`), `CLAUDE.md` (description du scénario `agent` et de ses étapes, mention de l'hôte), `docs/suivi/ROADMAP.md` (ligne « Hors phase : la vue agent » : pilotage par l'hôte), `docs/superpowers/specs/2026-12-06-vue-agent-sdk-design.md` (rien sauf si un « (choix) » a changé)
- Create: `docs/notes/bilan-vue-agent-sdk.md`

- [ ] **Step 1: Réécrire les étapes du scénario** pour qu'elles passent par l'hôte : `depart` (lancer avec chaque compte), `permission`, `question` (cases à cocher), `plan`, `pendant` (message envoyé pendant le travail), `reglages` (modèle, effort, mode pendant le travail), `commandes` (`/clear`, `/resume`, `/restart`, une skill), `hc-send` (un `hc send` vers le terminal de l'hôte s'affiche dans la vue), `lecture-seule` (`hc run … claude` en lecture seule puis « Reprendre dans la vue agent »), `aller-retour` (« Ouvrir dans le terminal » puis retour, même session). Chaque envoi vérifié comme aujourd'hui (adresse venue du document, `BERGER_DONNEES` exigé).
- [ ] **Step 2: Jouer chaque étape** dans l'application de développement et relire les captures. Expected : chaque point de « Comment on saura que c'est fini » de la spec vu, sauf le suivant.
- [ ] **Step 3: Berger quitté pendant un tour** : lancer un tour long (« Compte jusqu'à 30 avec `sleep 1` entre chaque nombre »), quitter `npm run dev`, attendre 5 s, relancer. Expected : `hc get` montre `working` pendant l'absence ; la vue se rebranche et montre la suite ; si une autorisation attendait, la carte réapparaît.
- [ ] **Step 4: Liste des agents et notification** : l'agent de l'hôte apparaît avec le bon état ; une autorisation déclenche la notification « attend ».
- [ ] **Step 5: `npm run install-app` pendant un tour** (version installée, dossier de données `Berger`, space de test) : le tour continue, la vue de la nouvelle version se rebranche.
- [ ] **Step 6: Écrire `docs/notes/bilan-vue-agent-sdk.md`** : ce qui a été vu, ce qui est seulement testé, ce que le SDK n'offrait pas (effort, limites, arrêt d'une commande de fond), versions (Claude Code, SDK, herdr-core).
- [ ] **Step 7: `npm run typecheck && npm test`, commit, push, pull request vers `develop`** (sans la fusionner) — `git commit -m "Vue agent : scénario, bilan et suivi du pilotage par l'hôte"`
