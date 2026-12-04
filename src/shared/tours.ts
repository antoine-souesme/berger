// Règles pures des tours de la vue agent : un message d'Antoine, le travail de
// Claude, puis sa réponse finale. Un tour fini replie son travail en une ligne,
// et sa réponse porte un pied (heure, durée, modèle, tokens).
import type { Element } from './conversation'
import { dureeTour, texteJetons } from './activite'
import { estModification } from './groupes-actions'

export type Sorte = 'moi' | 'texte' | 'note' | 'travail'
export type Tour = { moi: string | null; travail: string[]; reponse: string[] }

// Coupe le fil en tours. La réponse : les textes qui terminent le tour ; le
// travail : ce qui les précède. Les notes ne sont ni l'un ni l'autre.
export function decouperTours(items: { id: string; sorte: Sorte }[]): Tour[] {
  const tours: Tour[] = []
  let moi: string | null = null
  let suite: { id: string; sorte: Sorte }[] = []
  const clore = (): void => {
    if (moi === null && !suite.length) return
    let i = suite.length
    while (i > 0 && suite[i - 1].sorte === 'texte') i--
    tours.push({
      moi,
      travail: suite.slice(0, i).map((x) => x.id),
      reponse: suite.slice(i).map((x) => x.id)
    })
  }
  for (const x of items) {
    if (x.sorte === 'note') continue
    if (x.sorte === 'moi') {
      clore()
      moi = x.id
      suite = []
    } else suite.push(x)
  }
  clore()
  return tours
}

export type Bilan = {
  debut: number | null // l'heure du message d'Antoine
  fin: number | null // l'heure du dernier élément du tour
  etapes: number // les outils
  fichiers: number // les fichiers modifiés (sans les modifications ratées)
  plus: number
  moins: number
  jetons: number
  modele: string | null
}

export function bilanTour(moi: Element | null, autres: Element[]): Bilan {
  const outils = autres.flatMap((e) => (e.type === 'outil' ? [e] : []))
  const modifs = outils.filter((o) => estModification(o) && !o.erreur && !o.parMoi)
  const fichiers = new Set(modifs.map((o) => o.fichier ?? o.resume))
  // Une réponse de Claude s'étale sur plusieurs éléments : son plus grand décompte.
  const parReponse = new Map<string, number>()
  for (const e of autres)
    if ('msg' in e && e.msg && e.jetons)
      parReponse.set(e.msg, Math.max(parReponse.get(e.msg) ?? 0, e.jetons))
  const moments = autres.flatMap((e) => [e.moment ?? 0, e.type === 'outil' ? (e.fin ?? 0) : 0])
  const fin = Math.max(0, ...moments)
  const textes = autres.filter((e) => e.type === 'texte')
  return {
    debut: moi?.moment ?? null,
    fin: fin || null,
    etapes: outils.length,
    fichiers: fichiers.size,
    plus: modifs.reduce((t, o) => t + (o.diff?.plus ?? 0), 0),
    moins: modifs.reduce((t, o) => t + (o.diff?.moins ?? 0), 0),
    jetons: [...parReponse.values()].reduce((a, b) => a + b, 0),
    modele: textes.flatMap((e) => (e.type === 'texte' && e.modele ? [e.modele] : [])).at(-1) ?? null
  }
}

const compte = (n: number, un: string, plusieurs: string): string =>
  `${n} ${n > 1 ? plusieurs : un}`

const duree = (b: Bilan): string | null =>
  b.debut && b.fin && b.fin >= b.debut ? dureeTour(b.fin - b.debut) : null

// « A travaillé 1 min 12 s · 7 étapes · 2 fichiers » ; les +/− à part, en couleur.
export function resumeTour(b: Bilan): string {
  const d = duree(b)
  return [
    d ? `A travaillé ${d}` : 'A travaillé',
    b.etapes ? compte(b.etapes, 'étape', 'étapes') : null,
    b.fichiers ? compte(b.fichiers, 'fichier', 'fichiers') : null
  ]
    .filter(Boolean)
    .join(' · ')
}

// « 14:32 · 1 min 12 s · Opus 5.5 · 18,4 k tokens »
export function piedReponse(b: Bilan, finReponse: number | null): string {
  return [
    finReponse ? heure(finReponse) : null,
    duree(b),
    b.modele ? nomModele(b.modele) : null,
    texteJetons(b.jetons) || null
  ]
    .filter(Boolean)
    .join(' · ')
}

export function heure(moment: number): string {
  const d = new Date(moment)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

// « claude-opus-5-5 » → « Opus 5.5 », « claude-3-5-haiku-20241022 » → « Haiku 3.5 ».
export function nomModele(id: string): string {
  const net = id.replace(/\[.*\]$/, '').replace(/-\d{8}$/, '')
  if (!net.startsWith('claude-')) return id
  const morceaux = net.slice('claude-'.length).split('-')
  const nom = morceaux.find((m) => /^[a-z]+$/.test(m))
  const chiffres = morceaux.filter((m) => /^\d{1,2}$/.test(m))
  if (!nom) return id
  return [nom[0].toUpperCase() + nom.slice(1), chiffres.join('.')].filter(Boolean).join(' ')
}

// « Réfléchi 8 s » : « A réfléchi 8 s », ou sans durée connue.
export const texteReflexion = (ms: number): string =>
  ms >= 1000 ? `A réfléchi ${dureeTour(ms)}` : 'A réfléchi'

// La durée d'une commande : « 3,2 s » sous 10 s, sinon comme un tour.
export function dureeCommande(ms: number): string {
  if (ms < 10_000) return `${(Math.round(ms / 100) / 10).toString().replace('.', ',')} s`
  return dureeTour(ms)
}

export type LigneSortie = { texte: string; sorte: 'ok' | 'echec' | '' }

// La sortie d'une commande échouée : son code (la première ligne « Exit code 1 »
// que Claude Code ajoute), et ses lignes, ✓ en vert et ✗ en rouge.
export function sortieCommande(resultat: string): { code: number | null; lignes: LigneSortie[] } {
  const m = /^(?:Error: )?Exit code (\d+)\n?/.exec(resultat)
  const reste = m ? resultat.slice(m[0].length) : resultat
  return {
    code: m ? Number(m[1]) : null,
    lignes: reste.split('\n').map((texte) => ({
      texte,
      sorte: /^\s*[✓✔√]/.test(texte) ? 'ok' : /^\s*[✗✘×✕]/.test(texte) ? 'echec' : ''
    }))
  }
}
