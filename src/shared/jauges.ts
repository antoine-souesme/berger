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

// Le panneau de `/usage` dans Claude Code, tel qu'il est à l'écran : les limites
// (chacune suivie de « N% used » puis de « Resets … »), ce qui consomme le plus
// (« 97%  texte », parfois sur deux lignes) et des tableaux « Nom  % of usage ».
// Null tant que la semaine n'est pas à l'écran.
export type Limite = { nom: string; pct: number; remise: string | null }
export type Conseil = { pct: number; texte: string }
export type Tableau = { nom: string; lignes: { nom: string; pct: number }[]; reste: number }
export type PanneauUsage = { limites: Limite[]; conseils: Conseil[]; tableaux: Tableau[] }
export type Usage = { cinqHeures: number; semaine: number }

const MOIS: Record<string, string> = {
  Jan: 'janv.',
  Feb: 'févr.',
  Mar: 'mars',
  Apr: 'avr.',
  May: 'mai',
  Jun: 'juin',
  Jul: 'juil.',
  Aug: 'août',
  Sep: 'sept.',
  Oct: 'oct.',
  Nov: 'nov.',
  Dec: 'déc.'
}

// « 2:49pm » → « 14 h 49 », « 9pm » → « 21 h ».
function heure(t: string): string | null {
  const m = /^(\d{1,2})(?::(\d{2}))?\s*(am|pm)$/i.exec(t)
  if (!m) return null
  const h = (Number(m[1]) % 12) + (m[3]!.toLowerCase() === 'pm' ? 12 : 0)
  return m[2] && m[2] !== '00' ? `${h} h ${m[2]}` : `${h} h`
}

// « Resets Dec 7 at 8:59pm (Europe/Paris) » → « le 7 déc. à 20 h 59 ».
export function texteRemise(ligne: string): string {
  const t = ligne.replace(/^Resets\s+/, '').replace(/\s*\([^)]*\)\s*$/, '')
  const seule = heure(t)
  if (seule) return `à ${seule}`
  const m = /^([A-Z][a-z]{2}) (\d{1,2})(?:,? \d{4})?(?: at (.+))?$/.exec(t)
  const mois = m ? MOIS[m[1]!] : undefined
  if (m && mois) {
    const h = m[3] ? heure(m[3]) : null
    if (!m[3] || h) return `le ${m[2]} ${mois}${h ? ` à ${h}` : ''}`
  }
  return t
}

function nomLimite(t: string): string {
  if (t === 'Current session') return 'Session (5 h)'
  if (t === 'Current week (all models)') return 'Semaine'
  const m = /^Current week \((.+)\)$/.exec(t)
  return m ? `Semaine (${m[1]})` : t
}

const NOMS_TABLEAUX: Record<string, string> = { Subagents: 'Sous-agents' }

export function lirePanneauUsage(ecran: string): PanneauUsage | null {
  const lignes = ecran.split('\n').map((l) => l.trim())
  const limites: Limite[] = []
  const conseils: Conseil[] = []
  const tableaux: Tableau[] = []
  let partie: 'conseils' | 'tableau' | null = null
  for (const [i, l] of lignes.entries()) {
    if (/^Current (session|week\b.*)$/.test(l)) {
      partie = null
      const suite = lignes.slice(i + 1, i + 4)
      const pct = suite.map((x) => /(\d+(?:\.\d+)?)%\s+used\b/.exec(x)).find(Boolean)
      if (!pct) continue
      const remise = suite.find((x) => /^Resets\b/.test(x))
      limites.push({
        nom: nomLimite(l),
        pct: Number(pct[1]),
        remise: remise ? texteRemise(remise) : null
      })
      continue
    }
    if (/^What's contributing to your usage\?$/.test(l)) {
      partie = 'conseils'
      continue
    }
    const tete = /^(.+?)\s{2,}% of usage$/.exec(l)
    if (tete) {
      partie = 'tableau'
      tableaux.push({ nom: NOMS_TABLEAUX[tete[1]!] ?? tete[1]!, lignes: [], reste: 0 })
      continue
    }
    if (partie === 'conseils') {
      const m = /^(\d+)%\s{2,}(.+)$/.exec(l)
      const dernier = conseils.at(-1)
      if (m) conseils.push({ pct: Number(m[1]), texte: m[2]! })
      else if (dernier && l) dernier.texte += ` ${l}`
      else if (dernier) partie = null
      continue
    }
    if (partie === 'tableau') {
      const t = tableaux.at(-1)!
      const m = /^(.+?)\s{2,}(\d+)%$/.exec(l)
      const reste = /^… \+(\d+) rows?$/.exec(l)
      if (m) t.lignes.push({ nom: m[1]!, pct: Number(m[2]) })
      else if (reste) t.reste = Number(reste[1])
      else if (l) partie = null
    }
  }
  // Sans « Current session », la fenêtre de 5 h n'a pas commencé : la semaine suffit.
  const semaine = limites.find((x) => x.nom === 'Semaine')
  if (!semaine) return null
  return { limites, conseils, tableaux: tableaux.filter((t) => t.lignes.length) }
}

export function usageDe(p: PanneauUsage): Usage {
  const pct = (nom: string): number => p.limites.find((x) => x.nom === nom)?.pct ?? 0
  return { cinqHeures: pct('Session (5 h)'), semaine: pct('Semaine') }
}

export function lireUsage(ecran: string): Usage | null {
  const p = lirePanneauUsage(ecran)
  return p ? usageDe(p) : null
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
