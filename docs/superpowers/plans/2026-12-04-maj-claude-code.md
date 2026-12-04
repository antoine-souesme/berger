# Mise à jour de Claude Code dans la vue agent — plan d'implémentation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal :** la vue agent montre qu'une version plus récente de Claude Code est installée, et `/restart` (ou un clic sur la pastille) relance Claude Code dans le même terminal en reprenant la même session.

**Architecture :** une règle pure compare la version de la session (`sessions/<pid>.json`) à la dernière installée (cible du lien `~/.local/bin/claude`). Le processus principal l'ajoute au relevé envoyé à la fenêtre. La relance est faite par Berger lui-même : `/exit` tapé dans Claude au repos, attente du shell, puis `claude --resume <session>` avec le même compte, par le mécanisme de lancement existant (`lancerClaude`).

**Tech Stack :** Electron, TypeScript, Vitest, herdr-core (`terminal.get`, `terminal.read`, `terminal.send`).

**Spec :** `docs/superpowers/specs/2026-12-03-vue-agent-design.md`, point 10.

## Global Constraints

- Textes de l'interface en français, avec les accents.
- Règles dans des modules purs, testés à part (`tests/`).
- Rien n'est tapé dans un terminal sans relecture de son état (règle de `src/main/agent-envoi.ts`).
- Aucune requête réseau pour connaître la version.
- Compte `~/.claude` : lancé sans `CLAUDE_CONFIG_DIR` ; les autres avec (`commandeLancement`).
- Ne jamais toucher aux terminaux d'Antoine pour tester : space de test (`CLAUDE.md`, « Space de test »).
- Avant de dire que ça marche : lancer l'application et regarder.

## Review Focus

- Claude au travail ou en attente d'une réponse quand on demande `/restart` : rien n'est tapé, message « Claude doit être au repos pour être relancé. ».
- Un brouillon dans le champ du terminal : rien n'est tapé, message « Le champ du terminal n'est pas vide : efface-le là-bas. ».
- Claude ne se ferme pas après `/exit` (10 s) : la relance s'arrête, message « Claude Code ne s'est pas fermé : regarde le terminal. », rien d'autre n'est tapé.
- Pendant la relance, la vue ne montre ni l'écran de départ ni « Session de Claude Code introuvable » ; à l'arrivée, la conversation complète réapparaît.
- Version de la session plus récente que le lien (lien pas encore mis à jour) ou illisible : pas de pastille.

---

### Task 1 : règles pures (versions et commande de reprise)

**Files :**
- Create : `src/shared/maj-claude.ts`
- Modify : `src/shared/comptes.ts` (ajout de `commandeReprise`)
- Modify : `src/shared/commandes.ts:6-9` (`INTEGREES`)
- Test : `tests/maj-claude.test.ts`, `tests/comptes.test.ts`, `tests/commandes.test.ts`

**Interfaces :**
- Produces :
  - `versionDuLien(cible: string): string | null` — `'/u/.local/share/claude/versions/2.1.337'` → `'2.1.337'` ; tout ce qui n'est pas `x.y.z` en dernier segment → `null`.
  - `miseAJourDispo(session: string | null, installee: string | null): string | null` — rend `installee` si elle est strictement plus récente (comparaison numérique par segment), sinon `null`.
  - `commandeReprise(c: Compte, maison: string, session: string): string` — `commandeLancement(c, maison) + ' --resume ' + session` ; lève une erreur si `session` ne respecte pas `/^[\w-]+$/`.
  - `INTEGREES` gagne `{ nom: 'restart', description: 'Relancer Claude Code et garder la session' }`.

- [ ] **Step 1 : tests qui échouent**

```ts
test('versionDuLien', () => {
  expect(versionDuLien('/u/.local/share/claude/versions/2.1.337')).toBe('2.1.337')
  expect(versionDuLien('/u/.local/share/claude/versions/latest')).toBeNull()
  expect(versionDuLien('')).toBeNull()
})
test('miseAJourDispo : seulement plus récente', () => {
  expect(miseAJourDispo('2.1.336', '2.1.337')).toBe('2.1.337')
  expect(miseAJourDispo('2.1.336', '2.1.336')).toBeNull()
  expect(miseAJourDispo('2.1.337', '2.1.336')).toBeNull()
  expect(miseAJourDispo('2.1.99', '2.1.100')).toBe('2.1.100') // pas de comparaison de texte
  expect(miseAJourDispo(null, '2.1.337')).toBeNull()
  expect(miseAJourDispo('2.1.336', null)).toBeNull()
})
test('commandeReprise', () => {
  expect(commandeReprise({ nom: 'claude', dossier: '/m/.claude' }, '/m', 'ab-12')).toBe('claude --resume ab-12')
  expect(commandeReprise({ nom: 'antoine', dossier: '/m/.claude-antoine' }, '/m', 'ab-12')).toBe(
    "CLAUDE_CONFIG_DIR='/m/.claude-antoine' claude --resume ab-12"
  )
  expect(() => commandeReprise({ nom: 'claude', dossier: '/m/.claude' }, '/m', 'a;b')).toThrow()
})
```

Plus, dans `tests/commandes.test.ts`, que `INTEGREES` contient `restart`.

- [ ] **Step 2 :** `npm test` → ces tests échouent.
- [ ] **Step 3 :** écrire les trois fonctions et l'entrée de `INTEGREES`.
- [ ] **Step 4 :** `npm test` et `npm run typecheck` passent.
- [ ] **Step 5 :** commit « Vue agent : règles de la mise à jour de Claude Code ».

### Task 2 : la version dans le relevé

**Files :**
- Modify : `src/main/agent.ts` (`SessionLue`, `sessionDe`, `relever`, type `Envoi`)

**Interfaces :**
- Consumes : `versionDuLien`, `miseAJourDispo` (Task 1).
- Produces : le message `berger:agent` gagne `miseAJour: string | null` (la version à laquelle on peut passer).

- [ ] **Step 1 :** `SessionLue` gagne `version: string | null` (champ `version` de `sessions/<pid>.json` s'il est une chaîne).
- [ ] **Step 2 :** fonction `versionInstallee(): Promise<string | null>` dans `agent.ts` : `process.env['BERGER_VERSION_CLAUDE']` s'il est posé (pour vérifier sans vraie mise à jour, comme `BERGER_VERSION_CORE`), sinon `versionDuLien(await readlink(join(homedir(), '.local/bin/claude')))`, `null` en cas d'erreur.
- [ ] **Step 3 :** dans `relever`, `miseAJour = session ? miseAJourDispo(session.version, await versionInstallee()) : null` ; ajouté à la comparaison « rien n'a changé » (champ `miseAJour` de `Suivi`) et à l'envoi.
- [ ] **Step 4 :** `npm run typecheck` passe.
- [ ] **Step 5 :** commit « Vue agent : la version de Claude Code dans le relevé ».

### Task 3 : relancer Claude Code

**Files :**
- Modify : `src/main/agent-envoi.ts` (nouvelle fonction exportée)
- Modify : `src/main/agent.ts` (IPC `berger:agent-relancer`)
- Test : `tests/agent-envoi.test.ts` (suivre la façon dont ce fichier simule `requete`)

**Interfaces :**
- Consumes : `commandeReprise` (Task 1), `lancerClaude`, `shellPret`, `etatDeClaude`, `lireChamp`, `aLaSuite`, `ecrire` (existants).
- Produces :
  - `relancerClaude(requete: Requete, sessionDe: SessionDe, adresse: string, commande: (s: Session) => string, ouvrir: OuvrirEnvoi): Promise<void>`.
  - IPC `berger:agent-relancer` `{ adresse }` → `{ ok: true } | { erreur: string }`, par `repondre`. La commande est refaite dans le processus principal à partir de la session (`commandeReprise({ nom: '', dossier: s.dossier }, homedir(), s.id)`) : la fenêtre ne donne que l'adresse.

Déroulé, dans `aLaSuite(adresse, …)` : lire la session (`terminal.get` → `foreground.pid` → `sessionDe`), absente → « Claude Code ne tourne plus dans ce terminal. » ; `etatDeClaude` différent de `idle` → « Claude doit être au repos pour être relancé. » ; champ du terminal non vide (`lireChamp`) → « Le champ du terminal n'est pas vide : efface-le là-bas. » ; `ecrire(…, 'terminal.send', { text: '/exit', if: 'idle' })` avec `etatDeClaude` comme vérification ; attendre `shellPret` toutes les 200 ms, 10 s au plus, sinon « Claude Code ne s'est pas fermé : regarde le terminal. » ; enfin `lancerClaude(requete, adresse, commande(session), ouvrir)`.

- [ ] **Step 1 : tests qui échouent** — `relancerClaude` : (a) Claude au travail → rejet avec le message du repos et aucun `terminal.send` ; (b) champ non vide → rejet, aucun envoi ; (c) au repos : un `terminal.send` de `/exit`, puis, une fois le shell libre, un `terminal.send` de la commande `claude --resume <id>` ; (d) le shell ne revient pas → rejet « ne s'est pas fermé », un seul envoi (`/exit`). Le délai de 10 s est un paramètre optionnel (`attente = 10_000`) pour que le test reste court.
- [ ] **Step 2 :** `npm test` → échouent.
- [ ] **Step 3 :** écrire `relancerClaude` et l'IPC.
- [ ] **Step 4 :** `npm test`, `npm run typecheck` passent.
- [ ] **Step 5 :** commit « Vue agent : relancer Claude Code en gardant la session ».

### Task 4 : la pastille et `/restart` dans la vue

**Files :**
- Modify : `src/renderer/src/agent-jauges.ts` (`remplirJauges`)
- Modify : `src/renderer/src/vue-agent.ts` (`recevoir`, `envoyerMessage`, `poserDepart`)
- Modify : `src/renderer/assets/vue-agent.css`

**Interfaces :**
- Consumes : `miseAJour` du message `berger:agent` (Task 2), IPC `berger:agent-relancer` (Task 3).
- Produces : `relancer(v: Vue, adresse: string): Promise<void>` dans `vue-agent.ts`.

- [ ] **Step 1 :** `remplirJauges` gagne deux paramètres `miseAJour: string | null` et `relancer: () => void` (avant `artefact`). Avec une version : un bouton `.agent-maj`, texte « Mise à jour 2.1.337 », titre « Relancer Claude Code sur la version 2.1.337 et garder la session », placé avant le lien de l'artefact. Style discret dans `vue-agent.css`, couleur d'accent du thème, comme `.agent-artefact`.
- [ ] **Step 2 :** `relancer(v, adresse)` : ajoute la classe `relance` à `v.el`, montre la ligne d'activité « Relance de Claude Code… » (au même endroit que « Réfléchit »), appelle `berger:agent-relancer` ; en cas d'erreur, retire `relance` et `montrerErreur(v, r.erreur)`. La classe est retirée quand un message arrive avec `session: true` après le relancement (30 s au plus, puis retirée avec l'erreur « Claude Code n'est pas revenu : regarde le terminal. »).
- [ ] **Step 3 :** tant que `relance` est posée : `recevoir` ignore les messages `session: false` (pas de remise à blanc, pas de « Session de Claude Code introuvable ») et `poserDepart` ne montre pas l'écran de départ.
- [ ] **Step 4 :** dans `envoyerMessage`, un texte égal à `/restart` ou `/update` (sans fichiers joints, après `trim`) n'est pas envoyé : le champ est vidé et `relancer` est appelé.
- [ ] **Step 5 :** `npm run typecheck` passe ; commit « Vue agent : pastille de mise à jour et /restart ».

### Task 5 : vérifier dans l'application

**Files :**
- Modify : `src/main/scenario-agent.ts` (étape `relance`)
- Modify : `CLAUDE.md` (ajouter `relance` à la liste des étapes, et `BERGER_VERSION_CLAUDE`)

- [ ] **Step 1 :** étape `relance` du scénario agent, sur le modèle des autres étapes : avec `BERGER_VERSION_CLAUDE=99.0.0`, vérifier que `.agent-maj` existe et dit « Mise à jour 99.0.0 » ; noter le nombre d'éléments du fil ; cliquer la pastille ; attendre (60 s au plus) que la classe `relance` disparaisse ; vérifier que le fil a au moins autant d'éléments, et journaliser l'identifiant de session avant et après (vérifie que `--resume` garde le même identifiant ; s'il change, le fil doit quand même être complet). Puis envoyer `/restart` tapé dans le champ et refaire les mêmes vérifications.
- [ ] **Step 2 :** jouer `BERGER_SCENARIO=agent BERGER_SCENARIO_ETAPES=relance` (dossier de données à part, comme dit `CLAUDE.md`) ; prendre une capture (`BERGER_CAPTURE`) et la regarder : pastille visible, conversation complète après relance, pas d'écran de départ pendant.
- [ ] **Step 3 :** `npm test`, `npm run typecheck` passent ; commit « Scénario agent : étape relance ».
