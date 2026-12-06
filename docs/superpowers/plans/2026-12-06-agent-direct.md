# Vue agent : le direct — plan d'implémentation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** La vue agent montre ce que Claude n'annonce qu'en direct (texte en cours, nouvel essai, temps écoulé, résumés des sous-agents, refus automatiques), peut mettre une commande en arrière-plan, et envoie les images jointes comme des images.

**Architecture:** L'hôte (`src/hote/hote.ts`) lit les messages en direct du SDK et tient un « direct » (règles pures dans `src/shared/direct.ts`), à part de `EtatHote`. Le processus principal l'envoie à la vue par un canal IPC à part (`berger:agent-direct`), au plus toutes les 100 ms. La vue le montre par-dessus la conversation lue dans le journal, qui reste la seule mémoire : le direct s'efface dès que le journal apporte le vrai bloc.

**Tech Stack:** Electron, TypeScript, `@anthropic-ai/claude-agent-sdk` 0.3.337, vitest.

**Spec:** `docs/superpowers/specs/2026-12-06-agent-direct-design.md` (à lire en entier avant de commencer).

## Global Constraints

- Lire d'abord `CLAUDE.md`, `docs/suivi/ROADMAP.md` et la spec. Textes de l'interface en français, avec les accents.
- Règles dans des modules purs, testés à part de l'interface (`npm test`), `npm run typecheck` propre.
- Rien pour un Claude Code lancé dans un terminal : il reste un terminal du core.
- Le journal reste la seule mémoire ; le direct n'est gardé qu'en mémoire, tant que le panneau vit.
- Seul le Berger qui pilote le panneau (`pilote: 'hote'`) a le direct ; en lecture seule, rien ne change.
- Texte au fil de l'eau : conversation principale seulement (`parent_tool_use_id` nul), texte seulement (pas la réflexion).
- Valeurs fixées par la spec : envoi du direct au plus ~10 fois par seconde ; temps écoulé affiché à partir de 5 s ; bouton « Mettre en arrière-plan » sur un outil en cours depuis plus de 2 s ; ⌃B met en arrière-plan tout ce qui bloque ; image envoyée comme image si png, jpeg, gif ou webp et moins de 5 Mo, son chemin restant dans le texte.
- Libellés : « Serveur surchargé, nouvel essai dans 8 s (2 sur 10) », « Erreur du serveur (500), nouvel essai dans 8 s (2 sur 10) », « Refusé automatiquement », « Mettre en arrière-plan ».
- Ne jamais toucher aux terminaux ni aux spaces d'Antoine ; essais dans un dossier `berger-essai…` et un dossier de données à part (`BERGER_DONNEES`), comme le décrit `CLAUDE.md`.
- La vérification visuelle se fait dans l'application Electron lancée (`npm run dev`, `BERGER_CAPTURE`, scénario `agent`), pas avec claude-in-chrome : Berger n'est pas une page web et n'a pas de compte de test (le compte Claude utilisé est `~/.claude-antoine`, modèle Haiku).

## Review Focus

- Un tour arrêté (bouton carré) pendant que le texte s'écrit : le texte en cours disparaît à la fin du tour, rien ne reste en double. Test : `direct.test.ts` « fin de tour efface le texte en cours ».
- `/clear`, `/resume` ou une relance pendant le direct : le direct repart de zéro (pas de texte ni de minuterie de l'ancienne conversation). Test : `hote.test.ts` « une nouvelle requête remet le direct à zéro ».
- Deux blocs de texte dans la même réponse de Claude (texte, outil, texte) : chacun est remplacé par le sien, le second n'efface pas le premier. Test : `direct.test.ts` « rang des blocs de texte d'un même message ».
- Une image jointe illisible ou supprimée entre le choix et l'envoi : le message part quand même, avec son chemin seul. Test : `agent-fichiers.test.ts` « image illisible : chemin seul ».
- Le panneau pas affiché pendant que le direct change : rien n'est envoyé pour lui, et à son retour il reçoit le direct courant. Vérifié dans la tâche 4 (le canal envoie le dernier direct à `berger:agent-suivre`).

---

### Task 1: Les règles pures du direct

**Files:**
- Create: `src/shared/direct.ts`
- Test: `tests/direct.test.ts`

**Interfaces:**
- Produces :

```ts
export type TexteEnCours = { msg: string; rang: number; texte: string } // msg : id du message de l'API ; rang : n-ième bloc de texte de ce message (0, 1…)
export type Essai = { tentative: number; max: number; jusqua: number; statut: number | null } // jusqua : ms depuis l'époque
export type Direct = {
  texte: TexteEnCours | null
  essai: Essai | null
  outils: Record<string, number> // tool_use_id → secondes écoulées
  resumes: Record<string, string> // tool_use_id du sous-agent → dernier résumé
  refus: Record<string, string> // tool_use_id → raison
}
export const DIRECT_VIDE: Direct
export function appliquerDirect(d: Direct, m: unknown, maintenant: number): Direct // renvoie `d` lui-même si rien ne change
export function libelleEssai(e: Essai, maintenant: number): string
export function dureeOutil(secondes: number): string | null // null sous 5 s ; « 42 s », « 3 min 10 »
export function texteCouvert(t: TexteEnCours, elements: { type: string; msg?: string }[]): boolean
```

- [ ] **Step 1: Write the failing tests** (`tests/direct.test.ts`)

  - « texte au fil de l'eau » : `stream_event` `message_start` (message.id `msg_1`), `content_block_start` texte index 0, deux `content_block_delta` `text_delta` « Bon » et « jour » → `texte` = `{ msg: 'msg_1', rang: 0, texte: 'Bonjour' }`.
  - « rang des blocs de texte d'un même message » : après le texte, un `content_block_start` `tool_use` index 1 puis un texte index 2 → `rang: 1`, texte repart de « ».
  - « sous-agent ignoré » : un `stream_event` avec `parent_tool_use_id: 'x'` ne change rien (même objet renvoyé).
  - « nouveau message » : un `assistant` complet ou un nouveau `message_start` remet `texte` à null / au nouveau message.
  - « fin de tour efface le texte en cours » : un `result` remet `texte`, `essai` et `outils` à vide (les `refus` et `resumes` restent jusqu'à `DIRECT_VIDE`).
  - « nouvel essai » : `{ type: 'system', subtype: 'api_retry', attempt: 2, max_retries: 10, retry_delay_ms: 8000, error_status: 529 }` à `maintenant = 1000` → `essai = { tentative: 2, max: 10, jusqua: 9000, statut: 529 }` ; le message suivant de Claude (`assistant` ou `stream_event`) le remet à null.
  - « libellé de l'essai » : `libelleEssai({ tentative: 2, max: 10, jusqua: 9000, statut: 529 }, 1000)` = « Serveur surchargé, nouvel essai dans 8 s (2 sur 10) » ; statut 500 → « Erreur du serveur (500), nouvel essai dans 8 s (2 sur 10) » ; statut null → « Erreur du serveur, nouvel essai… » ; jamais de nombre négatif (0 s).
  - « temps écoulé » : `tool_progress` `{ tool_use_id: 't1', elapsed_time_seconds: 42 }` → `outils.t1 = 42` ; `dureeOutil(4)` = null, `dureeOutil(42)` = « 42 s », `dureeOutil(190)` = « 3 min 10 ».
  - « résumé de sous-agent » : `system/task_progress` `{ tool_use_id: 'a1', summary: 'Lit les tests' }` → `resumes.a1 = 'Lit les tests'` ; sans `summary`, `description` est prise.
  - « refus automatique » : `system/permission_denied` `{ tool_use_id: 't2', decision_reason: 'règle deny', message: '…' }` → `refus.t2 = 'règle deny'` (à défaut `message`).
  - « texte couvert » : `texteCouvert({ msg: 'msg_1', rang: 1, texte: '…' }, [{ type: 'texte', msg: 'msg_1' }, { type: 'outil', msg: 'msg_1' }, { type: 'texte', msg: 'msg_1' }])` = true ; avec un seul élément texte de `msg_1` = false.

- [ ] **Step 2:** `npx vitest run tests/direct.test.ts` → FAIL (module absent).
- [ ] **Step 3:** Implémenter `src/shared/direct.ts` (lecture défensive des messages, comme `conversation.ts`).
- [ ] **Step 4:** `npx vitest run tests/direct.test.ts` → PASS.
- [ ] **Step 5:** Commit `feat(agent): règles pures du direct`.

### Task 2: L'hôte tient le direct et met en arrière-plan

**Files:**
- Modify: `src/hote/hote.ts`, `src/shared/hote.ts`
- Modify: `tests/faux/sdk.ts` (enregistrer `backgroundTasks` dans `appels`)
- Test: `tests/hote.test.ts`

**Interfaces:**
- Consumes : `Direct`, `DIRECT_VIDE`, `appliquerDirect` (tâche 1).
- Produces :
  - `Hote.direct(): Direct` et `Hote.surDirect(f: (d: Direct) => void): () => void` (appelé au plus toutes les 100 ms, toujours avec le dernier direct ; rien si inchangé).
  - Ordre `{ n: number; type: 'arriere-plan'; outil?: string }` (`outil` : tool_use_id ; absent : tout ce qui bloque) → `Query.backgroundTasks(outil)` ; résultat `ok(n, true|false)`, erreur si Claude refuse.
  - Ordre `envoyer` étendu : `{ n; type: 'envoyer'; texte: string; images?: { media: string; donnees: string }[] }` (`donnees` en base64) → contenu `[{ type: 'text', text }, …{ type: 'image', source: { type: 'base64', media_type, data } }]` ; sans images, le contenu reste la chaîne.

- [ ] **Step 1: Write the failing tests** dans `tests/hote.test.ts` :
  - « options du direct » : `r().options.includePartialMessages === true` et `r().options.agentProgressSummaries === true`.
  - « le direct suit les messages » (minuteries factices de vitest) : `emettre` deux `stream_event` de texte → après 100 ms, `surDirect` a reçu `texte.texte === 'Bonjour'`, une seule fois.
  - « une nouvelle requête remet le direct à zéro » : texte en cours, puis ordre `nouvelle` → `hote.direct()` égale `DIRECT_VIDE`.
  - « mise en arrière-plan » : ordre `{ type: 'arriere-plan', outil: 't1' }` → appel `backgroundTasks` avec `['t1']`, résultat ok ; sans Claude lancé → erreur « Claude n’est pas lancé. ».
  - « images dans le message » : ordre `envoyer` avec une image → le message reçu par la file a un contenu tableau, texte puis bloc image base64 avec son `media_type`.
- [ ] **Step 2:** `npx vitest run tests/hote.test.ts` → FAIL.
- [ ] **Step 3:** Implémenter : options, `direct` mis à jour dans `traiter` (tous les messages passent par `appliquerDirect`, y compris `stream_event`, `tool_progress`), remise à `DIRECT_VIDE` dans `ouvrir`, envoi groupé par une minuterie de 100 ms ; nouvel ordre ; contenu à images dans `pousser`.
- [ ] **Step 4:** `npx vitest run tests/hote.test.ts` → PASS ; `npm run typecheck` propre.
- [ ] **Step 5:** Commit `feat(agent): l'hôte suit le direct et met en arrière-plan`.

### Task 3: Images jointes envoyées comme images

**Files:**
- Modify: `src/shared/agent-fichiers.ts` (règle pure), `src/main/agent.ts` (`berger:agent-envoyer` lit les images), `src/renderer/src/vue-agent.ts` (`envoyerMessage` passe les chemins des images jointes)
- Test: `tests/agent-fichiers.test.ts`

**Interfaces:**
- Produces : `export function mediaImage(chemin: string, taille: number): string | null` — `'image/png' | 'image/jpeg' | 'image/gif' | 'image/webp'` si l'extension convient et `taille < 5 * 1024 * 1024`, sinon null.
- IPC : `berger:agent-envoyer` reçoit `{ adresse, texte, images?: string[] }` (chemins) ; le processus principal lit chaque fichier (`stat` puis `readFile`), garde ceux pour qui `mediaImage` n'est pas null, et passe `images` à l'ordre `envoyer`. Le texte garde les chemins comme aujourd'hui.

- [ ] **Step 1:** Tests : `mediaImage('/a/b.PNG', 10)` = `'image/png'` ; `.jpg` et `.jpeg` → `'image/jpeg'` ; `.webp`, `.gif` ; `.mp4` → null ; `.png` de 5 Mo pile → null ; « image illisible : chemin seul » : la fonction du processus principal qui prépare les images (exportée et testée, ex. `imagesAEnvoyer(chemins, lire)` avec un `lire` factice qui lève) renvoie une liste vide sans lever.
- [ ] **Step 2:** FAIL. **Step 3:** Implémenter. **Step 4:** PASS + typecheck.
- [ ] **Step 5:** Commit `feat(agent): images jointes envoyées comme images`.

### Task 4: Le canal du direct jusqu'à la vue

**Files:**
- Modify: `src/main/agents-panneau.ts` (`direct(panneau): Direct | null`, abonnement de chaque hôte à `surDirect`), `src/main/agent.ts` (envoi `berger:agent-direct`, ordre `arriere-plan`), `src/preload/` si la liste des canaux y est filtrée.

**Interfaces:**
- Produces : message IPC `berger:agent-direct` `{ adresse: string; direct: Direct }`, envoyé seulement pour les adresses suivies (`suivis`) et pilotées ici ; envoyé aussi une fois à `berger:agent-suivre` (direct courant). IPC `berger:agent-arriere-plan` `{ adresse, outil? }` → `{ ok: true, valeur: boolean } | { erreur }` (même forme que `repondre`).

- [ ] **Step 1:** Implémenter (pas de règle nouvelle : code de liaison).
- [ ] **Step 2:** `npm test` et `npm run typecheck` propres.
- [ ] **Step 3:** Commit `feat(agent): canal du direct vers la vue`.

### Task 5: La vue montre le direct

**Files:**
- Create: `src/renderer/src/agent-direct.ts` (affichage du texte en cours et du nouvel essai)
- Modify: `src/renderer/src/vue-agent.ts` (écoute de `berger:agent-direct`, ligne de travail, lignes d'outils), `src/renderer/src/agent-sous-agents.ts` (résumé sous le nom), `src/shared/conversation.ts` (l'élément `outil` gagne `idOutil?: string`, le `tool_use_id` du journal, s'il n'existe pas déjà), `src/renderer/src/vue-agent.css`
- Test: `tests/conversation.test.ts` (l'élément outil porte `idOutil`)

**Interfaces:**
- Consumes : `Direct`, `libelleEssai`, `dureeOutil`, `texteCouvert` (tâche 1) ; `berger:agent-direct` (tâche 4).

- [ ] **Step 1:** Test `conversation.test.ts` : un `tool_use` `{ id: 'toolu_1' }` donne un élément outil avec `idOutil: 'toolu_1'` → FAIL, puis implémenter, PASS.
- [ ] **Step 2:** Texte en cours : un bloc de réponse (même rendu Markdown que les réponses du journal) posé après le dernier élément, mis à jour à chaque direct ; retiré dès que `texteCouvert(direct.texte, éléments)` est vrai ou que `direct.texte` est null. Le défilement le suit comme un nouveau message (rien ne bouge si Antoine lit plus haut).
- [ ] **Step 3:** Nouvel essai : tant que `direct.essai` existe, `v.travail.action` montre `libelleEssai(essai, Date.now())`, rafraîchi par la boucle existante de la ligne de travail.
- [ ] **Step 4:** Lignes d'outils (trouvées par `idOutil`) : temps écoulé à droite (`dureeOutil`) ; bandeau « Refusé automatiquement » (raison au survol et dans le détail) ; bouton « Mettre en arrière-plan » au survol d'un `Bash` ou d'un `Agent`/`Task` en cours depuis plus de 2 s, qui appelle `berger:agent-arriere-plan` avec `outil`. Si la réponse est une erreur ou `false`, une bulle (`notifications.ts`) le dit.
- [ ] **Step 5:** Sous-agents : le dernier résumé (`direct.resumes[id]`) sous le nom, une ligne coupée.
- [ ] **Step 6:** ⌃B dans la vue agent (champ ou fil) → `berger:agent-arriere-plan` sans `outil` ; ajouté à `src/shared/raccourcis.ts` (table et réglages) sous le nom « Mettre en arrière-plan (vue agent) ».
- [ ] **Step 7:** `npm test`, `npm run typecheck` propres. Commit `feat(agent): la vue montre le direct`.

### Task 6: Scénario, vérification dans l'application et bilan

**Files:**
- Modify: `src/main/scenario-agent.ts`, `CLAUDE.md` (liste des étapes), `docs/suivi/ROADMAP.md` (section « Hors phase : la vue agent »)
- Create: `docs/notes/bilan-agent-direct.md`, captures dans `docs/captures/` ou à côté du bilan

- [ ] **Step 1:** Nouvelles étapes du scénario `agent` : `direct` (demande à Claude un texte d'une vingtaine de lignes ; journalise au moins deux textes en cours de longueurs différentes avant le bloc du journal, puis vérifie qu'un seul bloc de cette réponse reste dans le fil), `arriere-plan` (fait lancer `sleep 30` à Claude, clique « Mettre en arrière-plan », vérifie que le tour finit avant 30 s et que la commande est dans la ligne des commandes en arrière-plan ; puis même chose avec ⌃B), `image-directe` (joint une image d'une seule couleur créée dans le dossier d'essai, demande sa couleur, vérifie la réponse), `refus` (règle `deny` sur `Bash(touch:*)` dans `.claude/settings.local.json` du dossier d'essai, mode `auto` ou `dontAsk`, demande un `touch` ; vérifie le bandeau, puis retire la règle).
- [ ] **Step 2:** Les jouer, chacun avec `BERGER_CAPTURE`, comme le décrit `CLAUDE.md` (`BERGER_DONNEES` à part, `blanc` d'abord). Attendu : chaque étape journalise sa réussite ; regarder chaque capture.
- [ ] **Step 3:** Rejouer les étapes existantes qui touchent la conversation et l'envoi (`base`, `pendant`, `lisibilite`, `fichiers`, `sous-agents`) pour vérifier qu'il n'y a pas de recul.
- [ ] **Step 4:** Vérifier aussi que l'outil de publication d'artifacts est là dans un panneau d'agent (corrigé juste avant ce plan, commit `27f8500`) : demander à Claude « liste les outils dont le nom contient artifacts » et voir `mcp__claude-artifacts__publish_files`.
- [ ] **Step 5:** Écrire le bilan (ce qui marche, captures, ce qui reste), mettre à jour la ROADMAP et la liste des étapes dans `CLAUDE.md`. Commit `docs(agent): bilan du direct`.
- [ ] **Step 6:** Ouvrir la PR vers `develop` (jamais `main`), la fusionner dans `develop` une fois `npm test` et `npm run typecheck` propres, puis rendre la main avec le numéro de la PR fusionnée.
