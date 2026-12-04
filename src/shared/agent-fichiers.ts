// Règles pures des fichiers joints à un message de la vue agent : leurs chemins
// partent devant le texte, échappés comme un dépôt dans le terminal.
import { echapperChemin } from './depot'

export function messageAvecFichiers(texte: string, chemins: string[]): string {
  return [...chemins.map(echapperChemin), texte].filter(Boolean).join(' ')
}

export function ajouterSansDoublon(liste: string[], nouveaux: string[]): string[] {
  return [...new Set([...liste, ...nouveaux.filter(Boolean)])]
}

// Le message du journal est-il celui qui attend ? Les blancs ont pu changer, et
// une image jointe devient `[Image #1]` (ou rien) dans le journal. Un message
// fait de fichiers seuls n'est reconnu qu'à ses fichiers, jamais à n'importe quoi.
// Les accents aussi : un nom de fichier de macOS les écrit en deux morceaux
// (« e » puis l'accent), Claude Code les réécrit en un seul caractère.
const serrer = (t: string): string => t.normalize('NFC').replace(/\s+/g, '')
export function messageArrive(
  a: { texte: string; chemins: string[] },
  recu: string,
  images: number
): boolean {
  const r = serrer(recu)
  if (a.texte) return a.chemins.length ? r.endsWith(serrer(a.texte)) : r === serrer(a.texte)
  if (!a.chemins.length) return false
  let reste = r.replace(/\[Image#\d+\]/g, '')
  for (const c of a.chemins) reste = reste.replace(serrer(echapperChemin(c)), '')
  return !reste && (r !== '' || images > 0)
}

// Le texte repris du champ de Claude contient-il ce message ? Ses chemins y sont échappés.
export function messageRepris(a: { texte: string; chemins: string[] }, repris: string): boolean {
  const r = serrer(repris)
  if (!r) return false
  if (a.texte) return r.includes(serrer(a.texte))
  return a.chemins.some((c) => r.includes(serrer(echapperChemin(c))) || r.includes(serrer(c)))
}

export const estImage = (chemin: string): boolean =>
  /\.(png|jpe?g|gif|webp|bmp|tiff?|heic)$/i.test(chemin)

// Claude glisse tout de suite dans son travail un message en texte seul, mais
// garde pour la fin du tour ceux qui ont une image : un message tapé après une
// image encore en attente attend qu'elle soit prise, sinon il la doublerait.
export const doitAttendre = (avant: { chemins: string[] }[]): boolean =>
  avant.some((a) => a.chemins.some(estImage))

// Un message envoyé, découpé pour l'affichage : les chemins absolus en tête
// (les fichiers joints) à part, puis le texte où les autres chemins sont
// repérés. Un chemin s'arrête à la première espace non échappée ; la
// ponctuation qui le suit n'en fait pas partie. Il faut au moins deux `/`
// pour ne pas prendre une commande comme `/compact`.
export type Morceau = string | { chemin: string }

const CHEMIN = /(^|\s)(\/(?:\\.|[^\s\\])+)/g

function lireChemin(brut: string): { chemin: string; reste: string } | null {
  const fin = brut.match(/(?<!\\)[.,;:!?)\]]+$/)
  const garde = fin ? brut.slice(0, -fin[0].length) : brut
  const chemin = garde.replace(/\\(.)/g, '$1')
  if (chemin.split('/').length < 3 || chemin.endsWith('/')) return null
  return { chemin, reste: fin?.[0] ?? '' }
}

export function decouperMessage(texte: string): { fichiers: string[]; morceaux: Morceau[] } {
  const morceaux: Morceau[] = []
  let dernier = 0
  for (const m of texte.matchAll(CHEMIN)) {
    const lu = lireChemin(m[2])
    if (!lu) continue
    const debut = m.index + m[1].length
    if (debut > dernier) morceaux.push(texte.slice(dernier, debut))
    morceaux.push({ chemin: lu.chemin })
    if (lu.reste) morceaux.push(lu.reste)
    dernier = debut + m[2].length
  }
  if (dernier < texte.length) morceaux.push(texte.slice(dernier))
  // Les chemins de tête, séparés par des espaces, sont les fichiers joints.
  const fichiers: string[] = []
  while (morceaux.length) {
    const m = morceaux[0]
    if (typeof m !== 'string') fichiers.push(m.chemin)
    else if (m.trim()) break
    morceaux.shift()
  }
  if (typeof morceaux[0] === 'string') morceaux[0] = morceaux[0].trimStart()
  // Les textes voisins sont rejoints.
  const joints: Morceau[] = []
  for (const m of morceaux) {
    const avant = joints.at(-1)
    if (m === '') continue
    if (typeof m === 'string' && typeof avant === 'string') joints[joints.length - 1] = avant + m
    else joints.push(m)
  }
  return { fichiers, morceaux: joints }
}
