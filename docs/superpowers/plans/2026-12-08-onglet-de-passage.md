# Onglet de passage — plan d'implémentation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Un clic dans l'explorateur ou ⌘P ouvre le fichier dans un onglet « de passage » (titre en italique), remplacé par l'ouverture suivante, et gardé au double clic, à la modification, au glissement ou à l'épinglage.

**Architecture:** Un champ `passage` (liste d'au plus un chemin, aussi présent dans `ouverts`) dans l'état des fichiers de chaque workspace (`src/shared/etat-fichiers.ts`), avec des règles pures testées. L'interface (`etat.ts`, `explorateur.ts`, `recherche-fichiers.ts`, `barre-onglets.ts`, `editeur.ts`) appelle ces règles ; le modèle Monaco du fichier remplacé est oublié par un rappel branché depuis l'éditeur.

**Tech Stack:** TypeScript, Electron (electron-vite), Monaco, vitest.

**Spec:** `docs/superpowers/specs/2026-12-08-onglet-de-passage-design.md`

## Global Constraints

- Textes de l'interface en français, avec les accents (CLAUDE.md du dépôt).
- Règles dans des modules purs, testés à part de l'interface (`tests/*.test.ts`, `npm test`).
- Un seul onglet de passage par workspace ; « Sans titre » (⌘N) n'est jamais de passage.
- Ouvrent en passage : clic simple sur un fichier de l'explorateur, ⌘P. Toutes les autres ouvertures (`ouvrirChemins`) restent gardées.
- Ne touche jamais aux terminaux d'Antoine ; pour tester, un dossier `berger-essai…` à toi et `npm run dev` (dossier de données `Berger-dev`).
- Avant de dire que ça marche : lancer l'application et regarder (captures `BERGER_CAPTURE` / scénario).

## Review Focus

- Double clic sur un fichier dans l'explorateur : le premier clic l'ouvre en passage, le double clic le garde ; il ne doit ni remplacer un autre onglet gardé ni laisser deux onglets (test pur Task 1 : `ouvrirEnPassage` puis `ouvrirFichiers` sur le même chemin).
- Clic sur un fichier déjà ouvert et gardé (ou épinglé) : il s'affiche, l'onglet de passage existant reste en place (test Task 1).
- `fichiers.json` écrit par une version précédente (sans `passage`), ou dont `passage` vise un fichier absent d'`ouverts` : relu sans erreur, `passage` vide ou nettoyé (test Task 1).
- Fichier de passage renommé : reste de passage sous son nouveau chemin ; supprimé : plus d'onglet de passage (tests Task 1 via `suivreDeplacement` et `retirerAbsents`).
- Remplacer l'onglet de passage qui est l'onglet affiché : le nouveau fichier s'affiche à la même place dans la barre, et le modèle de l'ancien est libéré (vérifié dans le scénario Task 4).

---

### Task 1: Règles pures de l'onglet de passage

**Files:**
- Modify: `src/shared/etat-fichiers.ts`
- Test: `tests/etat-fichiers.test.ts`

**Interfaces:**
- Produces:
  - `FichiersWorkspace.passage: string[]` (0 ou 1 chemin, toujours aussi dans `ouverts`), ajouté à `CHAMPS` et à `vide()` (donc lu, comparé et suivi aux déplacements comme les autres champs).
  - `OngletFichier = { chemin: string; epingle: boolean; passage: boolean }`.
  - `ouvrirEnPassage(e: EtatFichiers, ws: string, chemin: string): EtatFichiers`
  - `garderFichier(e: EtatFichiers, ws: string, chemin: string): EtatFichiers` — retire `chemin` de `passage` (rend `e` tel quel s'il n'y est pas).
  - `ouvrirFichiers`, `epingler`, `deplacerOnglet`, `fermerFichierWs`, `retirerAbsents` retirent aussi le chemin concerné de `passage`.

- [ ] **Step 1: Écrire les tests qui échouent** (dans `tests/etat-fichiers.test.ts`, `ws = 'ws-a'`)

```ts
test('ouvrir en passage ajoute un onglet de passage à la fin des ouverts', () => {
  const e = ouvrirEnPassage(ouvrirFichiers({}, ws, ['/p/a.ts']), ws, '/p/b.ts')
  expect(deWorkspace(e, ws).ouverts).toEqual(['/p/a.ts', '/p/b.ts'])
  expect(deWorkspace(e, ws).passage).toEqual(['/p/b.ts'])
  expect(deWorkspace(e, ws).recents[0]).toBe('/p/b.ts')
  expect(ongletsFichiers(e, ws).map((o) => o.passage)).toEqual([false, true])
})

test("un nouveau passage prend la place de l'ancien dans la barre", () => {
  let e = ouvrirEnPassage(ouvrirFichiers({}, ws, ['/p/a.ts']), ws, '/p/b.ts')
  e = ouvrirFichiers(e, ws, ['/p/c.ts'])
  e = ouvrirEnPassage(e, ws, '/p/d.ts')
  expect(deWorkspace(e, ws).ouverts).toEqual(['/p/a.ts', '/p/d.ts', '/p/c.ts'])
  expect(deWorkspace(e, ws).passage).toEqual(['/p/d.ts'])
})

test('ouvrir en passage un fichier déjà ouvert ou épinglé ne change pas les onglets', () => {
  let e = ouvrirEnPassage(ouvrirFichiers({}, ws, ['/p/a.ts']), ws, '/p/b.ts')
  e = epingler(ouvrirFichiers(e, ws, ['/p/c.ts']), ws, '/p/c.ts')
  for (const c of ['/p/a.ts', '/p/b.ts', '/p/c.ts']) {
    const apres = ouvrirEnPassage(e, ws, c)
    expect(deWorkspace(apres, ws).ouverts).toEqual(deWorkspace(e, ws).ouverts)
    expect(deWorkspace(apres, ws).epingles).toEqual(['/p/c.ts'])
    expect(deWorkspace(apres, ws).passage).toEqual(['/p/b.ts'])
  }
})

test('ouvrir (gardé) le fichier de passage le garde, sans doublon', () => {
  let e = ouvrirEnPassage({}, ws, '/p/a.ts')
  e = ouvrirFichiers(e, ws, ['/p/a.ts'])
  expect(deWorkspace(e, ws).ouverts).toEqual(['/p/a.ts'])
  expect(deWorkspace(e, ws).passage).toEqual([])
})

test('garder, épingler, déplacer ou fermer met fin au passage', () => {
  const base = ouvrirEnPassage(ouvrirFichiers({}, ws, ['/p/a.ts']), ws, '/p/b.ts')
  expect(deWorkspace(garderFichier(base, ws, '/p/b.ts'), ws).passage).toEqual([])
  expect(deWorkspace(epingler(base, ws, '/p/b.ts'), ws).passage).toEqual([])
  expect(deWorkspace(deplacerOnglet(base, ws, '/p/b.ts', 0), ws).passage).toEqual([])
  const ferme = fermerFichierWs(base, ws, '/p/b.ts')
  expect(deWorkspace(ferme, ws).passage).toEqual([])
  expect(deWorkspace(ferme, ws).ouverts).toEqual(['/p/a.ts'])
  expect(garderFichier(base, ws, '/p/a.ts')).toBe(base)
})

test('le passage suit un renommage et disparaît avec un fichier supprimé', () => {
  const base = ouvrirEnPassage({}, ws, '/p/a.ts')
  expect(deWorkspace(suivreDeplacement(base, [['/p/a.ts', '/q/a.ts']]), ws).passage).toEqual(['/q/a.ts'])
  expect(deWorkspace(retirerAbsents(base, () => false), ws).passage).toEqual([])
})

test('un état sans passage, ou au passage hors des ouverts, se relit proprement', () => {
  expect(lireEtatFichiers({ [ws]: { ouverts: ['/p/a.ts'] } })![ws].passage).toEqual([])
  expect(lireEtatFichiers({ [ws]: { ouverts: ['/p/a.ts'], passage: ['/p/z.ts'] } })![ws].passage).toEqual([])
  expect(lireEtatFichiers({ [ws]: { ouverts: ['/p/a.ts', '/p/b.ts'], passage: ['/p/a.ts', '/p/b.ts'] } })![ws].passage).toEqual(['/p/a.ts'])
})
```

- [ ] **Step 2: Lancer les tests et les voir échouer**

Run: `npx vitest run tests/etat-fichiers.test.ts`
Expected: FAIL (`ouvrirEnPassage` / `garderFichier` n'existent pas, `passage` indéfini).

- [ ] **Step 3: Implémenter dans `src/shared/etat-fichiers.ts`**

`passage` ajouté à `FichiersWorkspace`, `CHAMPS`, `vide()`. `lireEtatFichiers` ne garde de `passage` que le premier chemin présent dans `ouverts`. `ongletsFichiers` remplit `passage`. `ouvrirEnPassage` : déjà dans `epingles` ou `ouverts` → seulement les récents (comme `ouvrirFichiers`) ; sinon, s'il y a un passage, `chemin` remplace l'ancien à son index dans `ouverts`, sinon il s'ajoute à la fin ; `passage = [chemin]` ; jamais pour un `estSansTitre` (dans ce cas, se comporter comme `ouvrirFichiers`). `ouvrirFichiers`, `epingler`, `deplacerOnglet`, `fermerFichierWs`, `retirerAbsents` filtrent aussi `passage`. Mettre à jour le commentaire d'en-tête du module (onglet de passage). `reprendreFichiersDeHerdr` passe par `vide()`, rien d'autre à faire.

- [ ] **Step 4: Lancer tous les tests**

Run: `npm test && npm run typecheck`
Expected: PASS. (`typecheck` peut signaler `OngletFichier.passage` manquant ailleurs : il n'est construit que par `ongletsFichiers`, donc rien d'autre.)

- [ ] **Step 5: Commit**

```bash
git add src/shared/etat-fichiers.ts tests/etat-fichiers.test.ts
git commit -m "feat(fichiers): règles de l'onglet de passage"
```

### Task 2: Ouvrir en passage depuis l'explorateur et ⌘P

**Files:**
- Modify: `src/renderer/src/etat.ts`, `src/renderer/src/explorateur.ts:218-229,376`, `src/renderer/src/recherche-fichiers.ts:102`, `src/renderer/src/editeur.ts` (branchement du rappel), `src/renderer/src/main.ts` (si c'est là qu'on branche)

**Interfaces:**
- Consumes: `ouvrirEnPassage`, `garderFichier` (Task 1) ; `oublierFichier(chemin)` de `editeur.ts`.
- Produces (dans `etat.ts`) :
  - `ouvrirEnPassageUi(chemin: string): void` — applique `ouvrirEnPassage` au workspace ouvert, affiche `chemin` (comme `ouvrirChemins`), et si l'ancien chemin de passage n'est plus dans les onglets du workspace, appelle le rappel d'oubli.
  - `brancherOubliFichier(f: (chemin: string) => void): void` — branché avec `oublierFichier` (même façon que `brancherFichiers` dans `barre-onglets.ts` ; `etat.ts` n'importe pas `editeur.ts`).
  - `garderFichierUi(chemin: string): void` — `changerFichiers((x, ws) => garderFichier(x, ws, chemin))`.

- [ ] **Step 1: Implémenter `ouvrirEnPassageUi`, `brancherOubliFichier`, `garderFichierUi` dans `etat.ts`, et brancher l'oubli au démarrage de l'éditeur.**

- [ ] **Step 2: Explorateur.** Dans `cliquer`, le clic simple sur un fichier appelle `ouvrirEnPassageUi(l.chemin)` au lieu de `ouvrirChemins`. Ajouter sur la ligne (à côté du `click`, ligne ~376) un `dblclick` qui, pour un fichier sans ⌘ ni ⇧, appelle `ouvrirChemins([l.chemin])` (ouverture gardée : garde l'onglet de passage).

- [ ] **Step 3: ⌘P.** `recherche-fichiers.ts:102` : `ouvrirEnPassageUi(cheminDe(t.fichier))`.

- [ ] **Step 4: Vérifier**

Run: `npm run typecheck && npm test`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/renderer/src
git commit -m "feat(fichiers): clic dans l'explorateur et ⌘P ouvrent un onglet de passage"
```

### Task 3: Onglet en italique, gardé au double clic et à la modification

**Files:**
- Modify: `src/renderer/src/barre-onglets.ts:122-210`, `src/renderer/assets/main.css` (près de `.onglet-fichier.glisse`, ligne ~357), `src/renderer/src/editeur.ts:154-160`

**Interfaces:**
- Consumes: `OngletFichier.passage` (Task 1), `garderFichierUi` (Task 2).

- [ ] **Step 1: Barre.** `ongletFichier` ajoute la classe `passage` quand `o.passage` ; un `dblclick` sur l'onglet appelle `garderFichierUi(chemin)` et `stopPropagation()` (pour ne pas créer de « Sans titre » par le `dblclick` de la barre, qui l'ignore déjà hors `.onglet`). Mettre à jour le commentaire de `ongletFichier`.

- [ ] **Step 2: CSS.** `.onglet-fichier.passage > span:not(.fermer):not(.dossier-onglet)` (le nom) en `font-style: italic` ; rien d'autre ne change.

- [ ] **Step 3: Modification.** Dans `suivreModifies` (`editeur.ts`), quand le fichier devient modifié, appeler `garderFichierUi(chemin)`.

- [ ] **Step 4: Vérifier**

Run: `npm run typecheck && npm test`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/renderer
git commit -m "feat(onglets): onglet de passage en italique, gardé au double clic et à la modification"
```

### Task 4: Scénario `passage` et vérification visuelle dans l'application

L'application est une application Electron : la vérification visuelle se fait par un scénario de développement et des captures (`BERGER_CAPTURE` / `capture(...)` de `src/main/scenario.ts`), pas par claude-in-chrome, et sans compte de test (aucune connexion n'est demandée).

**Files:**
- Modify: `src/main/scenario.ts` (nouveau bloc `if (scenario === 'passage')`, sur le modèle de `temporaire`, ligne ~901), `CLAUDE.md` (ligne « Vérifier sans cliquer » : ajouter `BERGER_SCENARIO=passage`)

- [ ] **Step 1: Écrire le scénario.** Refuser sans `BERGER_SCENARIO_DOSSIER` contenant `berger-essai` (dossier avec `a.md`, `b.md`, `c.md`, déjà racine de l'explorateur ou ouvert par `berger:scenario-fichier` d'un premier fichier gardé). Une fonction `lire(nom)` journalise chaque onglet de fichier : nom, `[passage]` si la classe `passage`, `[actif]`, et `getComputedStyle(nom).fontStyle`. Étapes, chacune suivie de `lire` :
  1. clic sur `a.md` dans l'explorateur → `a.md [passage]` italique ; capture `01-passage` ;
  2. clic sur `b.md` → `b.md [passage]` à la place de `a.md`, plus de `a.md` ;
  3. double clic sur l'onglet `b.md` → `b.md` droit ;
  4. clic sur `c.md` → `c.md [passage]` ; frappe d'un caractère dans l'éditeur → `c.md` droit et modifié ; capture `02-garde` ; ⌘Z : le fichier n'est plus modifié et l'onglet reste gardé ;
  5. clic sur `a.md`, puis double clic sur `a.md` dans l'explorateur → `a.md` gardé, un seul onglet `a.md` ;
  6. ⌘P, `d`, Entrée sur `d.md` (quatrième fichier du dossier, pas encore ouvert) → `d.md [passage]` ; capture `03-palette`.

- [ ] **Step 2: Jouer le scénario et lire le journal**

Run: `BERGER_SCENARIO=passage BERGER_SCENARIO_DOSSIER=<dossier berger-essai…> npm run dev`
Expected: le journal `[berger] scenario: passage …` montre exactement les états des étapes 1 à 6 ; ouvrir les captures (outil Read) et voir le nom en italique pour l'onglet de passage seulement.

- [ ] **Step 3: Rejouer les scénarios touchés.** `explorateur` et `fichiers` cliquent dans l'explorateur : ils attendaient peut-être plusieurs onglets ouverts par des clics. Les rejouer ; si une étape comptait sur plusieurs onglets ouverts par clic simple, la passer en double clic, et le dire dans le compte rendu.

- [ ] **Step 4: Relancement.** Lancer `npm run dev`, ouvrir un fichier en passage, quitter, relancer : l'onglet revient en italique (`fichiers.json` de `Berger-dev` contient `passage`).

- [ ] **Step 5: Commit**

```bash
git add src/main/scenario.ts CLAUDE.md
git commit -m "test(scenario): onglet de passage"
```
