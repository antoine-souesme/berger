// Règles pures des jauges (contexte, 5 h, semaine) : du JSON que Claude Code
// donne à la ligne d'état, gardé par `scripts/ligne-etat.sh`.
export type Jauge = { pct: number; remise: number | null; age: number }
export type Jauges = {
  modele: string | null
  effort: string | null
  version: string | null
  dossier: string | null
  contexte: Jauge | null
  cinqHeures: Jauge | null
  semaine: Jauge | null
}

// Au-delà, une valeur est grisée avec son âge.
export const AGE_MAX = 10 * 60_000

const objet = (v: unknown): Record<string, unknown> =>
  v && typeof v === 'object' ? (v as Record<string, unknown>) : {}

function dateDe(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v * 1000 : null
  if (typeof v !== 'string' || !v) return null
  const d = /^\d+(\.\d+)?$/.test(v) ? Number(v) * 1000 : Date.parse(v)
  return Number.isFinite(d) ? d : null
}

export function lireJauges(texte: string, date: number, maintenant: number): Jauges {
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
    contexte: jauge(objet(brut)['context_window']),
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
