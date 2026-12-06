# Vue agent : écrans, commandes et réglages venus du SDK — plan d'implémentation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** La vue agent gère elle-même `/mcp`, `/agents`, `/context`, `/cost`, `/status` et `/reload`, propose un réglage de la réflexion, et montre le dialogue de Claude quand le modèle refuse une demande.

**Architecture:** Comme `/resume` et `/permissions` : la commande ne part pas à Claude, la vue ouvre un écran (`src/renderer/src/agent-ecrans.ts`) rempli par de nouveaux ordres de l'hôte (`src/hote/hote.ts`) qui appellent les méthodes du SDK. Le dialogue de refus devient un nouveau genre de `Demande`, répondu dans une carte comme les autorisations. La réflexion devient un quatrième réglage (`regler` `quoi: 'reflexion'`).

**Tech Stack:** Electron, TypeScript, `@anthropic-ai/claude-agent-sdk` 0.3.337, vitest.

**Spec:** `docs/superpowers/specs/2026-12-06-agent-ecrans-commandes-design.md` (à lire en entier avant de commencer).

## Global Constraints

- Lire d'abord `CLAUDE.md`, `docs/suivi/ROADMAP.md`, la spec, et les bilans `docs/notes/bilan-agent-direct.md` et `docs/notes/bilan-agent-retour-demarrage.md` : les PR #28 et #29 viennent de changer l'hôte et la vue.
- Règles dans des modules purs, testés à part (`npm test`), `npm run typecheck` propre. Textes en français, avec les accents.
- Les six commandes ne partent jamais à Claude. En lecture seule, les écrans s'ouvrent avec leurs boutons d'action inactifs.
- Dialogue de refus : `supportedDialogKinds: ['refusal_fallback_prompt']` ; réponses `{ behavior: 'completed', result: 'retry_fallback' | 'edit_prompt' | 'cancelled' }` ; tout autre `dialogKind` → `{ behavior: 'cancelled' }` sans rien montrer. Libellés : « <Modèle> a refusé cette demande. », « Réessayer avec <Modèle> », « Modifier mon message », « Annuler », « En savoir plus ».
- Réflexion : libellés « Résumée », « Masquée », « Coupée » ; défaut des réglages de Berger « Résumée ».
- États MCP : `connected` « Connecté », `failed` « En échec », `needs-auth` « Connexion nécessaire », `pending` « En attente », `disabled` « Coupé ».
- `/cost` pour un abonnement : « Équivalent au tarif de l'API, non facturé ».
- La vérification visuelle se fait dans l'application Electron lancée (`npm run dev`, `BERGER_CAPTURE`, scénario `agent`), pas avec claude-in-chrome : pas de page web ni de compte de test (compte Claude `~/.claude-antoine`, Haiku).
- Jamais les terminaux, spaces ni workspaces d'Antoine : dossiers `berger-essai…` et `BERGER_DONNEES` à part.

## Review Focus

- Un écran ouvert quand Claude n'est pas encore lancé (panneau neuf) : Claude est lancé d'abord (comme `commandes`), l'écran attend sans erreur. Test : `hote.test.ts` « écran sans Claude lancé ».
- Le dialogue de refus annulé par Claude (signal `abort`) pendant que la carte est montrée : la carte disparaît, aucune réponse n'est envoyée deux fois. Test : `hote.test.ts` « dialogue annulé ».
- `/reload` pendant que Claude travaille : refusé, rien n'est rechargé. Test : `hote.test.ts` « recharger refusé pendant le travail ».
- Réflexion choisie puis `/clear`, `/resume` ou retour en arrière : le choix est redonné au nouveau Claude. Test : `hote.test.ts` « réflexion redonnée à la relance ».
- `getContextUsage` sans certaines catégories (champs optionnels absents) : l'écran montre ce qui est là sans planter. Test : `ecrans-agent.test.ts` « contexte partiel ».

---

### Task 1: Règles pures des écrans

**Files:**
- Create: `src/shared/ecrans-agent.ts`
- Test: `tests/ecrans-agent.test.ts`

**Interfaces:**
- Produces :

```ts
export type LigneMcp = { nom: string; etat: string; origine: string | null; outils: number; erreur: string | null; actions: ('couper' | 'rallumer' | 'reconnecter')[]; aConnecter: boolean }
export function lignesMcp(statuts: unknown[]): LigneMcp[] // d'après McpServerStatus ; tri : en échec et à connecter d'abord, puis par nom
export type PartContexte = { nom: string; jetons: number; pct: number }
export function partsContexte(r: unknown): { total: number; max: number; pct: number; parts: PartContexte[]; seuil: number | null } | null // d'après SDKControlGetContextUsageResponse, défensif
export function jetonsCourts(n: number): string // 48000 → « 48 k », 1200000 → « 1,2 M », 950 → « 950 »
export function cumulCout(tours: { total_cost_usd?: number; usage?: unknown }[]): { dollars: number; lus: number; ecrits: number }
export function prixAffiche(dollars: number): string // « 0,42 $ »
export function carteRefus(payload: unknown): { titre: string; texte: string | null; lien: string | null; modele: string } | null // null si la forme est inattendue
```

- [ ] **Step 1:** Tests : chaque état MCP et ses actions (`connected` → `couper` ; `disabled` → `rallumer` ; `failed` → `reconnecter` et `couper` ; `needs-auth` → `aConnecter`) ; « contexte partiel » (sans `categories` ni `seuil`) ; `jetonsCourts` ; `cumulCout` sur deux tours ; `prixAffiche(0.4234)` = « 0,42 $ » ; `carteRefus({ originalModel: 'claude-opus-5-5', fallbackModel: 'claude-sonnet-4-6', guidanceText: 'x' })` → titre « Opus 5.5 a refusé cette demande. », modèle « Sonnet 4.6 » (`nomModele` de `src/shared/sous-agents.ts`).
- [ ] **Step 2:** FAIL. **Step 3:** Implémenter. **Step 4:** PASS.
- [ ] **Step 5:** Commit `feat(agent): règles pures des écrans`.

### Task 2: L'hôte : écrans, rechargement, réflexion, dialogue de refus

**Files:**
- Modify: `src/hote/hote.ts`, `src/shared/hote.ts`, `tests/faux/sdk.ts` (méthodes programmables : `mcpServerStatus`, `toggleMcpServer`, `reconnectMcpServer`, `supportedAgents`, `accountInfo`, `reloadSkills`, `reloadPlugins`, `reloadOutputStyles`, `setMaxThinkingTokens` ; `onUserDialog` appelable par le test)
- Test: `tests/hote.test.ts`

**Interfaces:**
- Produces :
  - Ordre `{ n; type: 'ecran'; quoi: 'mcp' | 'agents' | 'contexte' | 'cout' | 'statut' }` → `ok(n, données brutes)` : `mcpServerStatus()`, `supportedAgents()`, `getContextUsage()` (détail complet), `{ tours, debut }` pour le coût (l'hôte cumule les messages `result` depuis le lancement de ce Claude), `{ compte: accountInfo(), version, modele, dossier, compteDossier: o.compte, session, mcp: mcpServerStatus() }`. Claude lancé d'abord s'il ne l'est pas.
  - Ordre `{ n; type: 'mcp'; action: 'couper' | 'rallumer' | 'reconnecter'; serveur: string }`.
  - Ordre `{ n; type: 'recharger' }` → refusé « Claude travaille. » pendant le travail ; sinon les trois rechargements, `ok(n, { skills: number; plugins: number })`.
  - `regler` accepte `quoi: 'reflexion'` avec `'resumee' | 'masquee' | 'coupee'` ; gardé dans `choisis` et redonné par `redonner` ; au lancement, `thinking` selon le choix (ou le défaut passé par `OptionsHote.reflexion?: 'resumee' | 'masquee' | 'coupee'`). `EtatHote.reflexion` porte la valeur courante.
  - `Demande` gagne `{ id: string; genre: 'refus'; titre: string; texte: string | null; lien: string | null; modele: string }` et `Reponse` gagne `{ genre: 'refus'; choix: 'retry_fallback' | 'edit_prompt' | 'cancelled' }`, répondue par l'ordre `repondre` existant.

- [ ] **Step 1:** Tests : options `supportedDialogKinds` et `onUserDialog` présentes ; dialogue de refus → `etat.demande.genre === 'refus'`, `repondre` → la promesse d'`onUserDialog` rend `{ behavior: 'completed', result: 'retry_fallback' }` ; dialogue d'un autre genre → `{ behavior: 'cancelled' }` et aucune demande ; « dialogue annulé » ; « écran sans Claude lancé » ; « recharger refusé pendant le travail » ; « réflexion redonnée à la relance » (`setMaxThinkingTokens` rappelé après `nouvelle`) ; ordre `mcp` appelle `toggleMcpServer('x', false)`.
- [ ] **Step 2:** FAIL. **Step 3:** Implémenter. **Step 4:** PASS + typecheck.
- [ ] **Step 5:** Commit `feat(agent): l'hôte sert les écrans, le rechargement, la réflexion et le dialogue de refus`.

### Task 3: Les écrans et commandes dans la vue

**Files:**
- Modify: `src/shared/commandes.ts` (`INTEGREES`), `src/main/agent.ts` (IPC `berger:agent-ecran`, `berger:agent-mcp`, `berger:agent-recharger`), `src/renderer/src/agent-ecrans.ts` (cinq écrans), `src/renderer/src/vue-agent.ts`, `src/renderer/src/agent-jauges.ts` (clic sur la jauge de contexte), `src/renderer/src/vue-agent.css`

**Interfaces:**
- Consumes : tâches 1 et 2.
- `INTEGREES` gagne : `mcp` « Voir et gérer les serveurs MCP », `agents` « Voir les agents disponibles », `context` « Voir ce qui remplit le contexte », `cost` « Voir le coût de la session », `status` « Voir l'état de Claude et du compte », `reload` « Recharger les skills, les plugins et les styles de réponse ».

- [ ] **Step 1:** Chaque commande ouvre son écran (même cadre, flèche de retour et Échap que `/resume`) ; `/reload` ne montre qu'une bulle (`notifications.ts`) avec le résultat ou l'erreur, puis relit la liste des commandes.
- [ ] **Step 2:** `/mcp` : lignes de `lignesMcp`, boutons d'action, texte pour « Connexion nécessaire », rafraîchi après chaque action et toutes les 2 s tant qu'un serveur est « En attente ». `/agents` : liste filtrable, clic → `@agent-<nom> ` dans le champ. `/context` : total, barre par catégorie (couleurs du thème), liste. `/cost` : dollars, durée, jetons, mention d'abonnement (`etat.abonnement` non nul). `/status` : les champs de la spec, l'identifiant copiable, lien vers `/mcp`.
- [ ] **Step 3:** Clic sur la jauge de contexte → écran `/context`.
- [ ] **Step 4:** En lecture seule, boutons d'action inactifs.
- [ ] **Step 5:** `npm test`, `npm run typecheck`. Commit `feat(agent): écrans /mcp, /agents, /context, /cost, /status et /reload`.

### Task 4: Réflexion et carte de refus dans la vue

**Files:**
- Modify: `src/renderer/src/vue-agent.ts` (ligne des réglages sous le champ, carte `refus`), `src/shared/vue-agent-pilote.ts` (`boutonsDemande` pour `refus`), `src/shared/reglages.ts` et la fenêtre des réglages (`src/renderer/src/reglages.ts`) pour le défaut, `src/main/agents-panneau.ts` (passe le défaut à l'hôte)
- Test: `tests/vue-agent-pilote.test.ts` (boutons de la carte `refus`), `tests/reglages.test.ts` (défaut « Résumée », valeur inconnue → défaut)

- [ ] **Step 1:** Tests des boutons : `refus` → « Réessayer avec Sonnet 4.6 » (`retry_fallback`), « Modifier mon message » (`edit_prompt`), « Annuler » (`cancelled`). FAIL, implémenter, PASS.
- [ ] **Step 2:** Carte de refus : titre, texte, lien « En savoir plus » (navigateur, `berger:ouvrir-lien`), boutons ; « Modifier mon message » remet le dernier message envoyé dans le champ. Les textes en cours dont l'id est dans `retractedMessageUuids` disparaissent du direct (si le direct garde ces id ; sinon le texte en cours est simplement vidé).
- [ ] **Step 3:** Le choix « Réflexion » dans la ligne sous le champ, avec les trois valeurs ; le défaut dans la rubrique de la vue agent des réglages.
- [ ] **Step 4:** `npm test`, `npm run typecheck`. Commit `feat(agent): réglage de la réflexion et dialogue de refus`.

### Task 5: Scénario, vérification dans l'application et bilan

**Files:**
- Modify: `src/main/scenario-agent.ts`, `CLAUDE.md` (liste des étapes), `docs/suivi/ROADMAP.md`
- Create: `docs/notes/bilan-agent-ecrans-commandes.md` (+ captures)

- [ ] **Step 1:** Étapes `ecrans` et `reflexion` décrites dans la spec (section « Vérifier ») ; le serveur MCP de test est un petit serveur stdio déclaré dans `.mcp.json` du dossier d'essai (par exemple un script Node minimal du dossier d'essai), jamais dans les réglages du compte.
- [ ] **Step 2:** Les jouer avec `BERGER_CAPTURE` (`blanc` d'abord, `BERGER_DONNEES` à part) ; regarder chaque capture (un écran par capture). Rejouer `base`, `commandes`, `permissions`, `reprise`, `direct`, `retour` pour vérifier qu'il n'y a pas de recul.
- [ ] **Step 3:** Bilan (ce qui marche, captures, ce que « Résumée » montre vraiment, ce qui reste), ROADMAP, `CLAUDE.md`. Commit `docs(agent): bilan écrans et commandes`.
- [ ] **Step 4:** PR vers `develop` (jamais `main`), fusionnée une fois `npm test` et `npm run typecheck` propres.
