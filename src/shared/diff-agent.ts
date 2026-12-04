// Règles pures des modifications montrées dans la vue agent : des morceaux de
// fichier (comme un diff de git), leurs lignes numérotées et les mots changés.
import { blocs } from './diff-lignes'

// `null` : place inconnue tant que Claude Code n'a pas fait la modification.
export type Morceau = { ancien: number | null; nouveau: number | null; lignes: string[] }
export type Diff = { morceaux: Morceau[]; plus: number; moins: number }

export const CONTEXTE = 3
// Au-delà, le reste est coupé : l'éditeur montre le fichier entier.
export const LIGNES_MAX = 400
const LARGEUR_MAX = 2000

const decouper = (t: string): string[] =>
  t ? t.replace(/\r\n/g, '\n').replace(/\n$/, '').split('\n') : []

function diffDe(morceaux: Morceau[]): Diff {
  let plus = 0
  let moins = 0
  let reste = LIGNES_MAX
  const gardes: Morceau[] = []
  for (const m of morceaux) {
    for (const l of m.lignes) {
      if (l[0] === '+') plus++
      else if (l[0] === '-') moins++
    }
    if (reste <= 0) continue
    const lignes = m.lignes.slice(0, reste).map((l) => l.slice(0, LARGEUR_MAX))
    reste -= lignes.length
    gardes.push({ ...m, lignes })
  }
  return { morceaux: gardes, plus, moins }
}

// La modification que Claude Code a faite (`structuredPatch` du journal).
export function lirePatch(brut: unknown): Diff | null {
  if (!Array.isArray(brut) || !brut.length) return null
  const morceaux: Morceau[] = []
  for (const m of brut as Record<string, unknown>[]) {
    const { oldStart, newStart, lines } = m ?? {}
    if (typeof oldStart !== 'number' || typeof newStart !== 'number' || !Array.isArray(lines))
      return null
    morceaux.push({
      ancien: oldStart,
      nouveau: newStart,
      // « \ No newline at end of file » n'est pas une ligne.
      lignes: lines
        .filter((l): l is string => typeof l === 'string' && /^[ +-]/.test(l))
        .map((l) => l.replace(/\r$/, ''))
    })
  }
  return diffDe(morceaux)
}

// Un fichier créé : tout est ajouté.
export function diffCreation(contenu: string): Diff {
  const lignes = decouper(contenu).map((l) => `+${l}`)
  return diffDe(lignes.length ? [{ ancien: 0, nouveau: 1, lignes }] : [])
}

// Avant que Claude Code n'ait répondu : les deux textes, sans leur place.
export function diffTextes(avant: string, apres: string): Diff {
  const a = decouper(avant)
  const b = decouper(apres)
  const morceaux: Morceau[] = []
  let fin = 0 // dans `a`, ce qui est déjà montré
  const tous = blocs(a, b)
  for (const [i, x] of tous.entries()) {
    const debut = Math.max(fin, x.ancien - CONTEXTE)
    let m = morceaux.at(-1)
    if (m && debut === fin) m.lignes.push(...a.slice(fin, x.ancien).map((l) => ` ${l}`))
    else {
      m = {
        ancien: null,
        nouveau: null,
        lignes: a.slice(debut, x.ancien).map((l) => ` ${l}`)
      }
      morceaux.push(m)
    }
    m.lignes.push(
      ...a.slice(x.ancien, x.ancien + x.nbAncien).map((l) => `-${l}`),
      ...b.slice(x.nouveau, x.nouveau + x.nbNouveau).map((l) => `+${l}`)
    )
    // Le contexte d'après, jusqu'au bloc suivant.
    fin = x.ancien + x.nbAncien
    const jusque = Math.min(fin + CONTEXTE, tous[i + 1]?.ancien ?? a.length)
    m.lignes.push(...a.slice(fin, jusque).map((l) => ` ${l}`))
    fin = jusque
  }
  return diffDe(morceaux)
}

export type LigneDiff = {
  type: 'plus' | 'moins' | 'egale'
  ancien: number | null
  nouveau: number | null // pour une ligne retirée : là où elle était
  texte: string
  mots: [number, number][] // les bouts changés
}

const mots = (t: string): string[] => t.match(/[\p{L}\p{N}_]+|\s+|./gu) ?? []

// Les bouts qui changent entre deux lignes qui se ressemblent ; rien sinon.
export function motsChanges(
  avant: string,
  apres: string
): { avant: [number, number][]; apres: [number, number][] } {
  const a = mots(avant)
  const b = mots(apres)
  const rien = { avant: [], apres: [] }
  if (a.length > 300 || b.length > 300) return rien
  const x = blocs(a, b)
  const plein = (l: string[]): number => l.join('').replace(/\s/g, '').length
  const change = x.reduce(
    (s, c) =>
      s +
      plein(a.slice(c.ancien, c.ancien + c.nbAncien)) +
      plein(b.slice(c.nouveau, c.nouveau + c.nbNouveau)),
    0
  )
  if (change > (plein(a) + plein(b)) * 0.6) return rien
  const place = (l: string[], i: number): number => l.slice(0, i).join('').length
  const bouts = (
    l: string[],
    i: (c: (typeof x)[0]) => number,
    n: (c: (typeof x)[0]) => number
  ): [number, number][] =>
    x.flatMap((c): [number, number][] => (n(c) ? [[place(l, i(c)), place(l, i(c) + n(c))]] : []))
  return {
    avant: bouts(
      a,
      (c) => c.ancien,
      (c) => c.nbAncien
    ),
    apres: bouts(
      b,
      (c) => c.nouveau,
      (c) => c.nbNouveau
    )
  }
}

export function lignesDe(m: Morceau): LigneDiff[] {
  let ancien = m.ancien
  let nouveau = m.nouveau
  const r = m.lignes.map((l): LigneDiff => {
    const type = l[0] === '+' ? 'plus' : l[0] === '-' ? 'moins' : 'egale'
    const x: LigneDiff = {
      type,
      ancien: type === 'plus' ? null : ancien,
      nouveau,
      texte: l.slice(1).replace(/\t/g, '  '),
      mots: []
    }
    if (type !== 'plus' && ancien !== null) ancien++
    if (type !== 'moins' && nouveau !== null) nouveau++
    return x
  })
  // Des lignes retirées suivies d'ajoutées : comparées deux à deux.
  for (let i = 0; i < r.length; i++) {
    if (r[i].type !== 'moins') continue
    let j = i
    while (r[j]?.type === 'moins') j++
    let k = j
    while (r[k]?.type === 'plus') k++
    for (let p = 0; p < Math.min(j - i, k - j); p++) {
      const c = motsChanges(r[i + p].texte, r[j + p].texte)
      r[i + p].mots = c.avant
      r[j + p].mots = c.apres
    }
    i = k - 1
  }
  return r
}
