// Règles pures des jauges (contexte, 5 h, semaine) : du JSON que Claude Code
// donne à la ligne d'état, gardé par `scripts/ligne-etat.sh`.
import type { EtatHote, JaugeHote } from './hote'

// `seuil` (contexte seul) : où Claude Code résume tout seul la conversation, en %.
export type Jauge = { pct: number; remise: number | null; age: number; seuil?: number }
export type Jauges = {
  modele: string | null
  effort: string | null
  version: string | null
  dossier: string | null
  contexte: Jauge | null
  cinqHeures: Jauge | null
  semaine: Jauge | null
}

// Au-delà, une valeur est grisée.
export const AGE_MAX = 10 * 60_000

const objet = (v: unknown): Record<string, unknown> =>
  v && typeof v === 'object' ? (v as Record<string, unknown>) : {}

function dateDe(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v * 1000 : null
  if (typeof v !== 'string' || !v) return null
  const d = /^\d+(\.\d+)?$/.test(v) ? Number(v) * 1000 : Date.parse(v)
  return Number.isFinite(d) ? d : null
}

const nombre = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null

// Le seuil du résumé automatique, en jetons, dans les réglages de Claude Code (du
// moins au plus prioritaire) : `modelSettings.<modèle>.autoCompactWindow` ou
// `autoCompactWindow` ; `false` si `autoCompactEnabled` est coupé.
function fenetreReglee(reglages: string[], modele: string | null): number | false | null {
  let fenetre: number | null = null
  let actif = true
  for (const t of reglages) {
    let r: Record<string, unknown>
    try {
      r = objet(JSON.parse(t))
    } catch {
      continue
    }
    if (typeof r['autoCompactEnabled'] === 'boolean') actif = r['autoCompactEnabled']
    fenetre = nombre(r['autoCompactWindow']) ?? fenetre
    if (modele)
      fenetre = nombre(objet(objet(r['modelSettings'])[modele])['autoCompactWindow']) ?? fenetre
  }
  return actif ? fenetre : false
}

// Depuis 2.1.336, `used_percentage` compte jusqu'au seuil du résumé automatique :
// la jauge se rapporte à la taille du contexte, et le seuil devient un trait. Sans
// réglage, le seuil se déduit de `used_percentage` quand il est assez grand pour
// que l'arrondi compte peu.
function jaugeContexte(
  v: unknown,
  modele: string | null,
  reglages: string[],
  age: number
): Jauge | null {
  const o = objet(v)
  const pctClaude =
    typeof o['used_percentage'] === 'number' && Number.isFinite(o['used_percentage'])
      ? o['used_percentage']
      : null
  const jetons = typeof o['total_input_tokens'] === 'number' ? o['total_input_tokens'] : null
  const taille = nombre(o['context_window_size'])
  if (jetons === null || !taille)
    return pctClaude === null ? null : { pct: pctClaude, remise: null, age }
  const j: Jauge = { pct: (jetons / taille) * 100, remise: null, age }
  const reglee = fenetreReglee(reglages, modele)
  const fenetre =
    reglee === false
      ? null
      : (reglee ?? (pctClaude !== null && pctClaude >= 5 ? (jetons * 100) / pctClaude : null))
  if (fenetre !== null && fenetre < taille) j.seuil = (fenetre / taille) * 100
  return j
}

export function lireJauges(
  texte: string,
  date: number,
  maintenant: number,
  reglages: string[] = []
): Jauges {
  let brut: unknown
  try {
    brut = JSON.parse(texte)
  } catch {
    brut = null
  }
  const age = Math.max(0, maintenant - date)
  const jauge = (v: unknown): Jauge | null => {
    const o = objet(v)
    const pct = o['used_percentage']
    if (typeof pct !== 'number' || !Number.isFinite(pct)) return null
    return { pct, remise: dateDe(o['resets_at']), age }
  }
  const texteOu = (v: unknown): string | null => (typeof v === 'string' && v ? v : null)
  const limites = objet(objet(brut)['rate_limits'])
  return {
    modele: texteOu(objet(objet(brut)['model'])['display_name']),
    effort: texteOu(objet(objet(brut)['effort'])['level']),
    version: texteOu(objet(brut)['version']),
    dossier: texteOu(objet(objet(brut)['workspace'])['project_dir']) ?? texteOu(objet(brut)['cwd']),
    contexte: jaugeContexte(
      objet(brut)['context_window'],
      texteOu(objet(objet(brut)['model'])['id']),
      reglages,
      age
    ),
    cinqHeures: jauge(limites['five_hour']),
    semaine: jauge(limites['seven_day'])
  }
}

export function texteAge(ms: number): string {
  const min = Math.floor(ms / 60_000)
  if (min < 60) return `il y a ${min} min`
  const h = Math.floor(min / 60)
  return h < 48 ? `il y a ${h} h` : `il y a ${Math.floor(h / 24)} j`
}

// Les jauges données par l'hôte de la vue agent : relevées à l'instant.
export function jaugesDeHote(e: EtatHote, maintenant: number): Jauges {
  void maintenant
  const j = (v: JaugeHote | null): Jauge | null =>
    v ? { pct: v.pct, remise: v.remise, age: 0 } : null
  return {
    modele: e.modele,
    effort: e.effort,
    version: e.version,
    dossier: e.dossier,
    contexte: j(e.contexte),
    cinqHeures: j(e.cinqHeures),
    semaine: j(e.semaine)
  }
}
