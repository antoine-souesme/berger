// Le terminal de l'hôte : état annoncé au core (OSC 7501), lignes affichées, saisie lue.
import type { EtatHote } from './hote'

export type EtatCore = 'idle' | 'working' | 'blocked' | 'done' | 'error' | 'clear'
export type Saisie = { type: 'texte'; texte: string } | { type: 'arret' }

// ':' sépare les champs : retiré du message, comme les caractères de contrôle.
const nettoyer = (t: string): string =>
  t
    // eslint-disable-next-line no-control-regex -- les caractères de contrôle sont justement retirés
    .replace(/[\x00-\x1f\x7f:]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 200)

export function rapport7501(
  etat: EtatCore,
  kind?: 'permission' | 'question',
  msg?: string
): string {
  if (etat === 'clear') return '\x1b]7501;state=clear\x07'
  const champs = [`state=${etat}`]
  if (kind) champs.push(`kind=${kind}`)
  const m = msg ? nettoyer(msg) : ''
  if (m) champs.push(`msg=${m}`)
  champs.push('app=claude')
  return `\x1b]7501;${champs.join(':')}\x07`
}

export function etatCoreDe(e: EtatHote): EtatCore {
  if (e.demande) return 'blocked'
  if (e.erreur) return 'error'
  if (e.travaille) return 'working'
  return 'idle'
}

// Le genre de blocage pour le core : une question ou un plan attendent une réponse, le reste une autorisation.
export const kindDe = (e: EtatHote): 'permission' | 'question' | undefined =>
  !e.demande ? undefined : e.demande.genre === 'permission' ? 'permission' : 'question'

const nomCompte = (dossier: string): string => {
  const nom = dossier.slice(dossier.lastIndexOf('/') + 1)
  return nom === '.claude' ? 'claude' : nom.replace(/^\.claude-/, '')
}

export function ligneTitre(e: EtatHote, maison: string): string {
  const dossier =
    e.dossier === maison || e.dossier.startsWith(maison + '/')
      ? '~' + e.dossier.slice(maison.length)
      : e.dossier
  const morceaux = ['Vue agent de Berger', `compte ${nomCompte(e.compte)}`, dossier]
  if (e.session) morceaux.push(`conversation ${e.session.slice(0, 8)}`)
  return morceaux.join(' · ')
}

export function ligneEvenement(avant: EtatHote | null, apres: EtatHote): string | null {
  if (apres.erreur && apres.erreur !== avant?.erreur) return `Erreur : ${apres.erreur}`
  if (apres.demande && apres.demande.id !== avant?.demande?.id) {
    const d = apres.demande
    if (d.genre === 'permission') return `Autorisation demandée : ${d.outil}`
    if (d.genre === 'question') return 'Question posée'
    return 'Plan proposé'
  }
  if (apres.travaille && !avant?.travaille) return 'Message reçu'
  if (!apres.travaille && avant?.travaille) return 'Fini'
  return null
}

const DEBUT_COLLAGE = '\x1b[200~'
const FIN_COLLAGE = '\x1b[201~'

// Saisie brute (stdin en mode raw). Entrée termine un texte tapé ; un collage donne un texte
// entier ; Échap seul et Ctrl-C arrêtent ; Retour arrière efface ; le reste est ignoré.
export function lecteurSaisie(): (morceau: string) => Saisie[] {
  let tape = ''
  let collage: string | null = null
  let reste = ''
  return (morceau) => {
    const sortie: Saisie[] = []
    const s = reste + morceau
    reste = ''
    let i = 0
    while (i < s.length) {
      if (collage !== null) {
        const fin = s.indexOf(FIN_COLLAGE, i)
        if (fin < 0) {
          // garde une fin de marque peut-être coupée
          let garde = 0
          for (let k = Math.min(FIN_COLLAGE.length - 1, s.length - i); k > 0; k--)
            if (FIN_COLLAGE.startsWith(s.slice(s.length - k))) {
              garde = k
              break
            }
          collage += s.slice(i, s.length - garde)
          reste = s.slice(s.length - garde)
          return sortie
        }
        collage += s.slice(i, fin)
        const t = collage.replace(/\r\n?/g, '\n')
        collage = null
        if (t.trim()) sortie.push({ type: 'texte', texte: tape + t })
        tape = ''
        i = fin + FIN_COLLAGE.length
        continue
      }
      const c = s[i]
      if (c === '\x1b') {
        if (i + 1 >= s.length) {
          sortie.push({ type: 'arret' })
          i++
          continue
        }
        if (s[i + 1] === '[' || s[i + 1] === 'O') {
          // séquence : cherche l'octet final
          let j = i + 2
          while (j < s.length && !/[\x40-\x7e]/.test(s[j])) j++
          if (j >= s.length) {
            reste = s.slice(i)
            return sortie
          }
          if (s.slice(i, j + 1) === DEBUT_COLLAGE) collage = ''
          i = j + 1
          continue
        }
        if (s[i + 1] === '\x1b') {
          sortie.push({ type: 'arret' })
          i++
          continue
        }
        i += 2 // Alt + touche : ignoré
        continue
      }
      if (c === '\x03') {
        sortie.push({ type: 'arret' })
        tape = ''
      } else if (c === '\r') {
        if (tape.trim()) sortie.push({ type: 'texte', texte: tape })
        tape = ''
      } else if (c === '\x7f' || c === '\b') {
        tape = Array.from(tape).slice(0, -1).join('')
      } else if (c === '\n' || c === '\t' || c >= ' ') {
        tape += c
      }
      i++
    }
    return sortie
  }
}
