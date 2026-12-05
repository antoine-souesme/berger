// Règles pures des jauges (contexte, 5 h, semaine) : du JSON que Claude Code
// donne à la ligne d'état, gardé par `scripts/ligne-etat.sh`.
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

// Le panneau de `/usage` dans Claude Code : la session (5 h) et la semaine (tous
// modèles), chacune suivie, une ligne plus bas, de « N% used ». Null tant que
// les deux ne sont pas à l'écran.
export type Usage = { cinqHeures: number; semaine: number }
export function lireUsage(ecran: string): Usage | null {
  const lignes = ecran.split('\n').map((l) => l.trim())
  const apres = (titre: RegExp): number | null => {
    const i = lignes.findIndex((l) => titre.test(l))
    if (i < 0) return null
    for (const l of lignes.slice(i + 1, i + 3)) {
      const m = /(\d+(?:\.\d+)?)%\s+used\b/.exec(l)
      if (m) return Number(m[1])
    }
    return null
  }
  const cinqHeures = apres(/^Current session$/)
  const semaine = apres(/^Current week \(all models\)$/)
  return cinqHeures === null || semaine === null ? null : { cinqHeures, semaine }
}

// Un relevé de `/usage` plus récent que la ligne d'état la remplace.
export function avecUsage(j: Jauges, u: Usage, date: number, maintenant: number): Jauges {
  const age = Math.max(0, maintenant - date)
  const relevee = (avant: Jauge | null, pct: number): Jauge => ({
    pct,
    remise: avant?.remise ?? null,
    age
  })
  return {
    ...j,
    cinqHeures: relevee(j.cinqHeures, u.cinqHeures),
    semaine: relevee(j.semaine, u.semaine)
  }
}
