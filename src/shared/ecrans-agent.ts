// Règles pures des écrans de la vue agent remplis par le SDK (`/mcp`, `/context`, `/cost`),
// de la carte « le modèle refuse » et du réglage de la réflexion.
import { lienWeb } from './liens'
import { nomModele } from './sous-agents'
import { REFLEXIONS, type EcranHote, type Reflexion } from './hote'

type Obj = Record<string, unknown>
const estObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v)
const chaine = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null)
const nombre = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) ? v : null

// --- Commandes ------------------------------------------------------------------------

export type EcranVue = EcranHote | 'recharger'
const COMMANDES_ECRANS: Record<string, EcranVue> = {
  mcp: 'mcp',
  agents: 'agents',
  context: 'contexte',
  cost: 'cout',
  status: 'statut',
  reload: 'recharger'
}

// Une commande que la vue fait elle-même (jamais envoyée à Claude) ; `reste` : ce qui suit
// (le filtre de `/agents`).
export function commandeEcran(texte: string): { ecran: EcranVue; reste: string } | null {
  const m = /^\/([a-z]+)(?:\s+([\s\S]*))?$/.exec(texte.trim())
  const ecran = m ? COMMANDES_ECRANS[m[1]] : undefined
  return ecran ? { ecran, reste: (m![2] ?? '').trim() } : null
}

// --- Serveurs MCP ---------------------------------------------------------------------

export type ActionMcp = 'couper' | 'rallumer' | 'reconnecter'
export type LigneMcp = {
  nom: string
  etat: string
  origine: string | null
  outils: number
  erreur: string | null
  actions: ActionMcp[]
  aConnecter: boolean
}

const ETATS_MCP: Record<string, { libelle: string; actions: ActionMcp[]; rang: number }> = {
  failed: { libelle: 'En échec', actions: ['reconnecter', 'couper'], rang: 0 },
  'needs-auth': { libelle: 'Connexion nécessaire', actions: ['couper'], rang: 0 },
  connected: { libelle: 'Connecté', actions: ['couper'], rang: 1 },
  pending: { libelle: 'En attente', actions: [], rang: 1 },
  disabled: { libelle: 'Coupé', actions: ['rallumer'], rang: 1 }
}

const ORIGINES: Record<string, string> = {
  project: 'projet',
  local: 'ce projet, pour moi',
  user: 'compte',
  plugin: 'plugin',
  claudeai: 'claude.ai',
  managed: 'géré',
  enterprise: 'géré',
  dynamic: 'ajouté en cours',
  sdk: 'Berger',
  agent: 'agent'
}

// D'après `McpServerStatus[]` : en échec et à connecter d'abord, puis par nom.
export function lignesMcp(statuts: unknown[]): LigneMcp[] {
  if (!Array.isArray(statuts)) return []
  const lignes = statuts.flatMap((s) => {
    if (!estObj(s)) return []
    const nom = chaine(s['name'])
    const e = ETATS_MCP[String(s['status'])]
    if (!nom || !e) return []
    const source = chaine(s['source']) ?? chaine(s['scope'])
    const ligne: LigneMcp = {
      nom,
      etat: e.libelle,
      origine: source ? (ORIGINES[source] ?? source) : null,
      outils: Array.isArray(s['tools']) ? s['tools'].length : 0,
      erreur: chaine(s['error']),
      actions: [...e.actions],
      aConnecter: s['status'] === 'needs-auth'
    }
    return [{ ligne, rang: e.rang }]
  })
  return lignes
    .sort((a, b) => a.rang - b.rang || a.ligne.nom.localeCompare(b.ligne.nom, 'fr'))
    .map((x) => x.ligne)
}

export const mcpEnAttente = (statuts: unknown[]): boolean =>
  Array.isArray(statuts) && statuts.some((s) => estObj(s) && s['status'] === 'pending')

// --- Contexte -------------------------------------------------------------------------

export type PartContexte = { nom: string; jetons: number; pct: number; sorte: string }
export type Contexte = {
  total: number
  max: number
  pct: number
  parts: PartContexte[]
  seuil: number | null // résumé automatique, en jetons
}

const CATEGORIES: Record<string, string> = {
  system_prompt: 'Instructions système',
  system_tools: 'Outils intégrés',
  mcp_tools: 'Outils MCP',
  mcp_instructions: 'Instructions des serveurs MCP',
  custom_agents: 'Agents',
  memory_files: 'Fichiers mémoire',
  skills: 'Skills',
  messages: 'Messages',
  autocompact_buffer: 'Réserve du résumé automatique',
  compact_buffer: 'Réserve du résumé',
  free_space: 'Libre'
}

// D'après `getContextUsage()` : ce qui est dans la fenêtre (les outils différés n'y sont
// pas), en part du maximum. Les champs absents ne font rien planter.
export function partsContexte(r: unknown): Contexte | null {
  if (!estObj(r)) return null
  const total = nombre(r['totalTokens'])
  const max = nombre(r['maxTokens'])
  if (total === null || !max) return null
  const pct = nombre(r['percentage']) ?? Math.round((total / max) * 100)
  const categories = Array.isArray(r['categories']) ? r['categories'] : []
  const parts = categories.flatMap((c): PartContexte[] => {
    if (!estObj(c)) return []
    const jetons = nombre(c['tokens'])
    const sorte = chaine(c['kind']) ?? 'used'
    if (!jetons || jetons <= 0 || sorte === 'deferred' || c['isDeferred'] === true) return []
    const id = chaine(c['id'])
    const nom = (id && CATEGORIES[id]) || chaine(c['name']) || 'Autre'
    return [{ nom, jetons, pct: Math.round((jetons / max) * 1000) / 10, sorte }]
  })
  const seuil = r['isAutoCompactEnabled'] === false ? null : nombre(r['autoCompactThreshold'])
  return { total, max, pct, parts, seuil }
}

const virgule = (n: number): string => String(n).replace('.', ',')

// 950 → « 950 », 1500 → « 1,5 k », 48 000 → « 48 k », 1 200 000 → « 1,2 M ».
export function jetonsCourts(n: number): string {
  if (n < 1000) return String(Math.round(n))
  if (n < 1_000_000) {
    const k = n / 1000
    return `${virgule(k < 10 ? Math.round(k * 10) / 10 : Math.round(k))} k`
  }
  return `${virgule(Math.round(n / 100_000) / 10)} M`
}

// --- Coût -----------------------------------------------------------------------------

export type Tour = { total_cost_usd?: number; usage?: unknown; modelUsage?: unknown }

// Les messages `result` depuis le lancement de ce Claude. Le SDK donne à chaque tour le
// total courant (coût et `modelUsage`) : le dernier fait foi. Sans `modelUsage`, les
// jetons de chaque tour (`usage`) sont additionnés.
export function cumulCout(tours: Tour[]): { dollars: number; lus: number; ecrits: number } {
  let dollars = 0
  for (const t of tours) dollars = nombre(t.total_cost_usd) ?? dollars
  const parModele = [...tours].reverse().find((t) => estObj(t.modelUsage))?.modelUsage
  let lus = 0
  let ecrits = 0
  const n = (o: Obj, k: string): number => nombre(o[k]) ?? 0
  if (estObj(parModele)) {
    for (const u of Object.values(parModele)) {
      if (!estObj(u)) continue
      lus += n(u, 'inputTokens') + n(u, 'cacheReadInputTokens') + n(u, 'cacheCreationInputTokens')
      ecrits += n(u, 'outputTokens')
    }
  } else
    for (const t of tours) {
      if (!estObj(t.usage)) continue
      const u = t.usage
      lus +=
        n(u, 'input_tokens') + n(u, 'cache_read_input_tokens') + n(u, 'cache_creation_input_tokens')
      ecrits += n(u, 'output_tokens')
    }
  return { dollars, lus, ecrits }
}

export function prixAffiche(dollars: number): string {
  if (dollars > 0 && dollars < 0.005) return 'moins de 0,01 $'
  return `${dollars.toFixed(2).replace('.', ',')} $`
}

// --- Dialogue « le modèle refuse » ----------------------------------------------------

export type CarteRefus = {
  titre: string
  texte: string | null
  lien: string | null
  modele: string
}

// D'après le contenu d'un dialogue `refusal_fallback_prompt` ; null s'il n'a pas de modèle
// de repli (rien à proposer).
export function carteRefus(payload: unknown): CarteRefus | null {
  if (!estObj(payload)) return null
  const repli = chaine(payload['fallbackModel'])
  if (!repli) return null
  const original = chaine(payload['originalModel'])
  const avis = estObj(payload['servedNotice']) ? payload['servedNotice'] : {}
  const url = chaine(avis['learnMoreUrl'])
  return {
    titre: `${original ? nomModele(original) : 'Le modèle'} a refusé cette demande.`,
    texte: chaine(payload['guidanceText']) ?? chaine(avis['text']),
    lien: url ? lienWeb(url) : null,
    modele: nomModele(repli) ?? repli
  }
}

// --- Réflexion ------------------------------------------------------------------------

export const LIBELLES_REFLEXION: Record<Reflexion, string> = {
  resumee: 'Résumée',
  masquee: 'Masquée',
  coupee: 'Coupée'
}

export const reflexionDe = (v: unknown): Reflexion =>
  REFLEXIONS.includes(v as Reflexion) ? (v as Reflexion) : 'resumee'

// L'option `thinking` du lancement de Claude.
export function thinkingDe(
  r: Reflexion
): { type: 'adaptive'; display: 'summarized' | 'omitted' } | { type: 'disabled' } {
  if (r === 'coupee') return { type: 'disabled' }
  return { type: 'adaptive', display: r === 'masquee' ? 'omitted' : 'summarized' }
}
