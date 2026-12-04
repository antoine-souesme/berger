// Règles pures de `/permissions` dans la vue agent : les règles des fichiers de
// réglages de Claude Code, et leur réécriture (le reste du fichier est gardé).

export type Genre = 'allow' | 'ask' | 'deny' | 'additionalDirectories'
export const GENRES: Genre[] = ['allow', 'ask', 'deny', 'additionalDirectories']

// Du plus proche au plus large : `.claude/settings.local.json`,
// `.claude/settings.json` du dossier de la session, `settings.json` du compte.
export type Portee = 'local' | 'projet' | 'compte'
export const PORTEES: Portee[] = ['local', 'projet', 'compte']

export type Regle = { genre: Genre; regle: string; portee: Portee }

type Obj = Record<string, unknown>
const objet = (v: unknown): Obj | null =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : null

export class ReglagesMalFormes extends Error {}

// Un fichier absent ou vide compte comme `{}` ; mal formé, il ne se réécrit pas.
function lire(texte: string | null): Obj {
  if (texte === null || !texte.trim()) return {}
  let v: unknown
  try {
    v = JSON.parse(texte)
  } catch {
    throw new ReglagesMalFormes('Ce fichier de réglages est mal formé : corrige-le d’abord.')
  }
  const o = objet(v)
  if (!o) throw new ReglagesMalFormes('Ce fichier de réglages est mal formé : corrige-le d’abord.')
  return o
}

const liste = (o: Obj, genre: Genre): string[] => {
  const v = objet(o['permissions'])?.[genre]
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []
}

// Les règles de chaque fichier ; un fichier mal formé est signalé à part.
export function lireRegles(textes: Record<Portee, string | null>): {
  regles: Regle[]
  malFormes: Portee[]
} {
  const regles: Regle[] = []
  const malFormes: Portee[] = []
  for (const portee of PORTEES) {
    let o: Obj
    try {
      o = lire(textes[portee])
    } catch {
      malFormes.push(portee)
      continue
    }
    for (const genre of GENRES)
      for (const regle of liste(o, genre)) regles.push({ genre, regle, portee })
  }
  return { regles, malFormes }
}

// `Outil` ou `Outil(précision)` ; un dossier : chemin absolu, `~/…` ou relatif.
export function verifierRegle(genre: Genre, regle: string): string | null {
  const r = regle.trim()
  if (!r) return 'Écris d’abord une règle.'
  if (r.includes('\n')) return 'Une règle tient sur une ligne.'
  if (genre === 'additionalDirectories') return null
  if (!/^[A-Za-z_][\w:.*-]*(\(.*\))?$/.test(r))
    return 'Une règle s’écrit Outil ou Outil(précision), par exemple Bash(npm test *).'
  return null
}

const ecrire = (o: Obj): string => `${JSON.stringify(o, null, 2)}\n`

// Le texte du fichier avec la règle en plus (sans doublon).
export function ajouterRegle(texte: string | null, genre: Genre, regle: string): string {
  const erreur = verifierRegle(genre, regle)
  if (erreur) throw new Error(erreur)
  const o = lire(texte)
  const permissions = objet(o['permissions']) ?? {}
  const avant = liste(o, genre)
  const r = regle.trim()
  if (avant.includes(r)) return texte ?? ecrire(o)
  return ecrire({ ...o, permissions: { ...permissions, [genre]: [...avant, r] } })
}

// Le texte du fichier sans la règle ; une liste vidée disparaît.
export function retirerRegle(texte: string | null, genre: Genre, regle: string): string {
  const o = lire(texte)
  const permissions = objet(o['permissions'])
  if (!permissions || !liste(o, genre).includes(regle))
    throw new Error('Cette règle n’y est plus : la liste est relue.')
  // Les clés gardent leur place ; une liste vidée disparaît.
  const garde = Object.entries(permissions).flatMap(([k, v]): [string, unknown][] => {
    if (k !== genre) return [[k, v]]
    const reste = (v as unknown[]).filter((x) => x !== regle)
    return reste.length ? [[k, reste]] : []
  })
  return ecrire({ ...o, permissions: Object.fromEntries(garde) })
}
