# Vue agent : revenir en arrière et démarrer plus vite — plan d'implémentation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Dans un panneau d'agent, revenir à un de ses messages (code, conversation, ou les deux, comme le double Échap de Claude Code), et démarrer un panneau neuf sans attendre le lancement de Claude.

**Architecture:** L'hôte (`src/hote/hote.ts`) lance Claude avec le suivi des fichiers (`enableFileCheckpointing`) et sait prévisualiser et appliquer `rewindFiles`, et relancer Claude sur une conversation coupée (`resume` + `resumeSessionAt` + `forkSession`). Le processus principal trouve le point de coupure dans le journal (règle pure). Un module « réserve » garde un Claude d'avance par compte (`prewarm()` du SDK) qu'un panneau neuf prend, avec repli sur le lancement habituel.

**Tech Stack:** Electron, TypeScript, `@anthropic-ai/claude-agent-sdk` 0.3.337, vitest.

**Spec:** `docs/superpowers/specs/2026-12-06-agent-retour-demarrage-design.md` (à lire en entier avant de commencer).

## Global Constraints

- Lire d'abord `CLAUDE.md`, `docs/suivi/ROADMAP.md`, la spec, et le bilan du direct (`docs/notes/bilan-agent-direct.md`) : la PR #28 vient de changer l'hôte et la vue.
- Règles dans des modules purs, testés à part (`npm test`), `npm run typecheck` propre. Textes en français, avec les accents.
- Berger n'écrit jamais dans les journaux de Claude Code.
- Rien pour un Claude Code lancé dans un terminal ; rien en lecture seule (panneau piloté par un autre Berger).
- Retour en arrière impossible pendant que Claude travaille ou attend une réponse.
- Libellés de la carte : « Revenir à « <début du message> » », « n fichiers modifiés depuis (+i −d) », « Restaurer le code et la conversation », « Restaurer la conversation », « Restaurer le code », « Annuler », « Aucun fichier à restaurer ». Bouton au survol : « Revenir ici ». Double Échap : deux appuis en moins de 500 ms dans le champ vide.
- Refus de coupure : message commençant par `Resume rejected by --resume-drops-turn:` → la conversation n'est pas changée, Claude est rouvert sur la conversation d'avant sans coupure, une bulle le dit ; jamais de nouvel essai de la même coupure.
- Réserve : `prewarm()` est « alpha » ; tout refus (`claimed` rejeté, `prewarm` qui lève) retombe sur le lancement habituel sans rien montrer, journalisé avec `BERGER_TRACE=1`. `option_not_applied` : ne pas relancer, redonner le modèle par `setModel`. Une reprise (`resume`) ne passe jamais par la réserve.
- La vérification visuelle se fait dans l'application Electron lancée (`npm run dev`, `BERGER_CAPTURE`, scénario `agent`), pas avec claude-in-chrome : pas de page web ni de compte de test (compte Claude `~/.claude-antoine`, Haiku).
- Jamais les terminaux, spaces ni workspaces d'Antoine : dossiers `berger-essai…` et `BERGER_DONNEES` à part.

## Review Focus

- Retour au tout premier message (pas d'entrée avant lui) : « Restaurer la conversation » ouvre une conversation neuve (comme `/clear`) avec le message dans le champ. Test : `retour.test.ts` « premier message : pas de point de coupure ».
- Message choisi venu d'avant le suivi des fichiers (conversation reprise d'avant cette version) : seuls « Restaurer la conversation » et « Annuler » sont proposés. Test : `retour.test.ts` « canRewind faux : pas de choix code ».
- Claude qui travaille entre l'ouverture de la carte et le clic : l'ordre est refusé (« Claude travaille. ») et rien ne change. Test : `hote.test.ts` « retour refusé pendant le travail ».
- Le Claude d'avance meurt pendant qu'il attend : le panneau neuf se lance quand même. Test : `reserve.test.ts` « réserve morte : lancement habituel ».
- Mise à jour de Claude Code arrivée pendant que la réserve attend : le Claude d'avance de l'ancienne version n'est pas pris, il est fermé et refait. Test : `reserve.test.ts` « ancienne version : refait ».

---

### Task 1: Règles pures du retour

**Files:**
- Create: `src/shared/retour.ts`
- Test: `tests/retour.test.ts`

**Interfaces:**
- Produces :

```ts
export type ApercuRetour = { canRewind: boolean; error?: string; filesChanged?: string[]; insertions?: number; deletions?: number } // forme de RewindFilesResult
export type QuoiRetour = 'les-deux' | 'conversation' | 'code'
export function pointDeRetour(lignes: unknown[], uuid: string): string | null // parentUuid de l'entrée `uuid` du journal ; null si elle n'a pas de parent ou est absente
export function choixRetour(a: ApercuRetour | null): { quoi: QuoiRetour | 'annuler'; libelle: string }[] // ordre de la spec ; sans les choix « code » si !a?.canRewind
export function resumeRetour(texte: string, a: ApercuRetour | null): { titre: string; detail: string } // titre : « Revenir à « … » » (60 caractères au plus, …) ; detail : « 3 fichiers modifiés depuis (+12 −40) », « 1 fichier modifié depuis (+1 −0) », « Aucun fichier à restaurer », ou `a.error`
export function estRefusCoupure(message: string): boolean
```

- [ ] **Step 1:** Tests : `pointDeRetour` sur un journal de trois entrées (u1 sans parent, u2 parent u1, u3 parent u2) → `pointDeRetour(l, 'u3') === 'u2'`, « premier message : pas de point de coupure » `pointDeRetour(l, 'u1') === null`, uuid inconnu → null ; « canRewind faux : pas de choix code » `choixRetour({ canRewind: false })` ne contient que `conversation` et `annuler` ; `choixRetour({ canRewind: true, filesChanged: ['a'] })` donne les quatre dans l'ordre de la spec ; libellés de `resumeRetour` (pluriel, singulier, aucun, erreur) ; `estRefusCoupure('Resume rejected by --resume-drops-turn: x')` vrai.
- [ ] **Step 2:** FAIL. **Step 3:** Implémenter. **Step 4:** PASS.
- [ ] **Step 5:** Commit `feat(agent): règles pures du retour en arrière`.

### Task 2: L'hôte revient en arrière

**Files:**
- Modify: `src/hote/hote.ts`, `src/shared/hote.ts`, `tests/faux/sdk.ts` (`rewindFiles` programmable, enregistré dans `appels`)
- Test: `tests/hote.test.ts`

**Interfaces:**
- Consumes : `ApercuRetour`, `estRefusCoupure` (tâche 1).
- Produces (ordres) :
  - `{ n; type: 'apercu-retour'; message: string }` → `ok(n, ApercuRetour)` (`rewindFiles(message, { dryRun: true })` ; si Claude n'est pas lancé, il est lancé d'abord, comme `envoyer`).
  - `{ n; type: 'retour-code'; message: string }` → `ok(n, ApercuRetour)` du vrai `rewindFiles(message)`.
  - `{ n; type: 'retour-conversation'; point: string | null }` → ferme la requête et rouvre : `point` nul → conversation neuve (comme `nouvelle`) ; sinon `resume: etat.session`, `resumeSessionAt: point`, `forkSession: true`. La session suivie devient celle que Claude annonce (`init`), comme pour `/resume`. Refus de coupure (`estRefusCoupure` sur l'erreur de la requête) → rouvre sur l'ancienne session sans coupure, et l'état porte l'erreur « Claude a refusé de revenir à ce message. » (choix de libellé).
  - Les trois refusent avec « Claude travaille. » si `etat.travaille` ou une demande attend.

- [ ] **Step 1:** Tests : `enableFileCheckpointing === true` dans les options ; aperçu appelle `rewindFiles` avec `dryRun: true` ; « retour refusé pendant le travail » ; `retour-conversation` avec point → nouvelle requête avec `resume`, `resumeSessionAt`, `forkSession: true`, et modèle, mode, effort choisis redonnés ; point nul → requête sans `resume` ; refus de coupure → troisième requête avec `resume` sans `resumeSessionAt`.
- [ ] **Step 2:** FAIL. **Step 3:** Implémenter. **Step 4:** PASS + typecheck.
- [ ] **Step 5:** Commit `feat(agent): l'hôte revient en arrière`.

### Task 3: Retour en arrière de bout en bout

**Files:**
- Modify: `src/main/agent.ts` (IPC), `src/renderer/src/vue-agent.ts`, `src/renderer/src/vue-agent.css`, `src/shared/raccourcis.ts` si le double Échap doit figurer dans la table (choix : le mentionner dans la table, non modifiable)
- Create (si `vue-agent.ts` grossit trop) : `src/renderer/src/agent-retour.ts`

**Interfaces:**
- Consumes : tâches 1 et 2.
- Produces : IPC `berger:agent-retour-apercu` `{ adresse, message }` → `{ ok: true, valeur: ApercuRetour } | { erreur }` ; IPC `berger:agent-retour` `{ adresse, message, quoi: QuoiRetour }` → `{ ok: true } | { erreur }`. Le processus principal lit le journal de la session suivie pour `pointDeRetour`, puis enchaîne `retour-code` et/ou `retour-conversation` (code d'abord pour « les-deux »).

- [ ] **Step 1:** Bouton « Revenir ici » au survol de chaque message `moi` de la conversation principale (pas les commandes `!`, pas en lecture seule) ; inactif pendant le travail (titre « Claude travaille »). Double Échap dans le champ vide → même chose sur le dernier message `moi`.
- [ ] **Step 2:** La carte au-dessus du champ (même place et même allure que les cartes d'autorisation) : `resumeRetour` puis les boutons de `choixRetour` ; Échap ou « Annuler » la ferme.
- [ ] **Step 3:** Après « conversation » ou « les deux » : la vue repart comme après `/resume`, et le texte du message revient dans le champ (avec ses fichiers joints s'ils sont retrouvables dans le texte du message). Après « code » : une note dans le fil (« Fichiers restaurés : 3 (+12 −40) »), gardée en mémoire seulement. Erreur → bulle (`notifications.ts`).
- [ ] **Step 4:** `npm test`, `npm run typecheck`. Commit `feat(agent): revenir à un de ses messages`.

### Task 4: Le Claude d'avance

**Files:**
- Create: `src/main/reserve-claude.ts`
- Modify: `src/hote/hote.ts` (`OptionsHote.prendre?`), `src/main/agents-panneau.ts`, `src/main/index.ts` (création et arrêt), `tests/faux/sdk.ts` (faux `prewarm`)
- Test: `tests/reserve.test.ts`, `tests/hote.test.ts`

**Interfaces:**
- Produces :

```ts
// src/main/reserve-claude.ts
export type Prise = { requete: Query; claimed: Promise<unknown> }
export type Reserve = {
  preparer(compte: string): void // garde un Claude d'avance pour ce compte (un seul à la fois)
  prendre(compte: string, claim: { prompt: AsyncIterable<SDKUserMessage>; options: ClaimOptions }, relais: Relais): Prise | null // null : rien de prêt (ou version périmée), lancement habituel
  fermer(): Promise<void>
}
export type Relais = { canUseTool: CanUseTool; hooks: Options['hooks'] } // ce vers quoi renvoient les fonctions figées au prewarm
export function creerReserve(o: { prewarm: typeof import('@anthropic-ai/claude-agent-sdk').prewarm; claude: () => string; maison: string; env: (compte: string) => Record<string, string | undefined>; trace?: (l: string) => void }): Reserve
```

  - `OptionsHote.prendre?: (claim, relais) => Prise | null`. Dans `ouvrir(reprendre)` sans `reprendre`, l'hôte essaie `prendre` d'abord ; si `claimed` rejette (sauf `option_not_applied`), il ferme ce qu'il a et lance comme aujourd'hui avec la même file d'entrée (aucun message perdu). La fonction `env` de l'hôte devient partagée (exportée) pour que la réserve lance Claude avec le même environnement (compte, `CLAUDE_CODE_ARTIFACT`, sans `ELECTRON_RUN_AS_NODE`).
  - `agents-panneau.ts` : `preparer(compte)` au lancement de Berger pour les comptes des panneaux d'agent du document, et après chaque prise.

- [ ] **Step 1:** Tests `reserve.test.ts` (faux `prewarm`) : `prendre` sans `preparer` → null ; après `preparer`, `prendre` renvoie la prise et prépare le suivant ; « réserve morte : lancement habituel » (le faux rejette `claimed`) → l'hôte relance par `query` ; « ancienne version : refait » (`claude()` renvoie un autre chemin que celui du prewarm) → null, ancien fermé, nouveau préparé ; les fonctions `canUseTool` et hooks figées renvoient vers le `relais` de la prise.
- [ ] **Step 2:** Tests `hote.test.ts` : panneau neuf avec `prendre` → aucune requête par `query` ; reprise → toujours `query`.
- [ ] **Step 3:** FAIL. **Step 4:** Implémenter. **Step 5:** PASS + typecheck.
- [ ] **Step 6:** Commit `feat(agent): un Claude d'avance par compte`.

### Task 5: Scénario, vérification dans l'application et bilan

**Files:**
- Modify: `src/main/scenario-agent.ts`, `CLAUDE.md` (liste des étapes), `docs/suivi/ROADMAP.md`
- Create: `docs/notes/bilan-agent-retour-demarrage.md` (+ captures)

- [ ] **Step 1:** Étapes `retour` et `demarrage` décrites dans la spec (section « Vérifier ») ; `demarrage` journalise les deux temps (avec et sans Claude d'avance).
- [ ] **Step 2:** Les jouer avec `BERGER_CAPTURE` (`blanc` d'abord, `BERGER_DONNEES` à part) ; regarder chaque capture. Rejouer `base`, `reprise`, `relance`, `direct` pour vérifier qu'il n'y a pas de recul.
- [ ] **Step 3:** Bilan (ce qui marche, les temps mesurés, captures, ce qui reste), ROADMAP, `CLAUDE.md`. Commit `docs(agent): bilan retour et démarrage`.
- [ ] **Step 4:** PR vers `develop` (jamais `main`), fusionnée une fois `npm test` et `npm run typecheck` propres.
