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

export const estImage = (chemin: string): boolean =>
  /\.(png|jpe?g|gif|webp|bmp|tiff?|heic)$/i.test(chemin)

// Une image jointe que Claude peut voir : partie comme image (en plus de son chemin dans
// le texte) si son format convient et qu'elle fait moins de 5 Mo une fois en base64 (la
// limite de l'API, soit 3,75 Mo sur le disque) ; sinon null (chemin seul).
const IMAGE_MAX = (5 * 1024 * 1024 * 3) / 4
const MEDIAS: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp'
}
export function mediaImage(chemin: string, taille: number): string | null {
  const ext = /\.([a-z]+)$/i.exec(chemin)?.[1]?.toLowerCase() ?? ''
  return MEDIAS[ext] && taille <= IMAGE_MAX ? MEDIAS[ext] : null
}

// Le vrai type d'une image, lu dans ses premiers octets (en base64) : une photo enregistrée
// en `.png` est un JPEG, et l'API refuse une image dont le type annoncé ne va pas.
export function mediaDuContenu(base64: string): string | null {
  let o: string
  try {
    o = atob(base64.slice(0, 24))
  } catch {
    return null
  }
  if (o.startsWith('\x89PNG\r\n\x1a\n')) return 'image/png'
  if (o.startsWith('\xff\xd8\xff')) return 'image/jpeg'
  if (o.startsWith('GIF87a') || o.startsWith('GIF89a')) return 'image/gif'
  if (o.startsWith('RIFF') && o.slice(8, 12) === 'WEBP') return 'image/webp'
  return null
}

// Les images jointes à envoyer comme images, lues par le processus principal (le rendu
// n'a pas le disque). Une image illisible ou supprimée est sautée : elle part en chemin seul.
export async function imagesAEnvoyer(
  chemins: string[],
  lire: { taille(c: string): Promise<number>; base64(c: string): Promise<string> }
): Promise<{ media: string; donnees: string }[]> {
  const images: { media: string; donnees: string }[] = []
  for (const c of chemins) {
    try {
      if (!mediaImage(c, await lire.taille(c))) continue
      const donnees = await lire.base64(c)
      const media = mediaDuContenu(donnees)
      if (media) images.push({ media, donnees })
    } catch {
      // chemin seul
    }
  }
  return images
}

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
