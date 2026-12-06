// Le texte que Claude écrit en direct, à la suite de la conversation : un bloc de réponse
// par bloc de texte en cours, rendu comme les réponses du journal. Quand le journal
// apporte le vrai bloc, il reprend le même nœud, à sa place (ni saut ni fondu). Un bloc que
// le journal n'apporte pas (tour arrêté) disparaît peu après la fin de son écriture.
import type { Element } from '../../shared/conversation'
import { texteCouvert, type TexteEnCours } from '../../shared/direct'

// Le temps laissé au journal pour apporter un bloc fini (il est relu toutes les 600 ms).
const ATTENTE_JOURNAL = 2500

type Bloc = { t: TexteEnCours; n: HTMLElement; fin: number }

export type TexteDirect = {
  // Rend vrai si le texte affiché a changé (le fil suit, comme pour un nouveau message).
  poser(t: TexteEnCours | null, elements: Iterable<Element>): boolean
  // Le nœud d'un bloc en direct que ce texte du journal remplace, ou null.
  prendre(e: Element, elements: Iterable<Element>): HTMLElement | null
  // Le premier bloc en cours d'écriture : ce qui vient du journal (et un message en attente
  // que Claude vient de prendre) se pose avant lui.
  premier(): HTMLElement | null
  vider(): void
}

const cle = (t: { msg: string; rang: number }): string => `${t.msg}:${t.rang}`

export function creerTexteDirect(
  remplirTexte: (n: HTMLElement, texte: string) => void,
  placer: (n: HTMLElement) => void
): TexteDirect {
  const blocs = new Map<string, Bloc>()

  const retirer = (k: string): void => {
    const b = blocs.get(k)
    if (!b) return
    clearTimeout(b.fin)
    b.n.remove()
    blocs.delete(k)
  }

  return {
    poser(t, elements) {
      const liste = [...elements]
      const ici = t && t.texte.trim() && !texteCouvert(t, liste) ? cle(t) : null
      for (const [k, b] of blocs) {
        // Déjà dans le journal sans avoir été repris (fil refait) : en trop.
        if (texteCouvert(b.t, liste)) retirer(k)
        else if (k !== ici && !b.fin) b.fin = window.setTimeout(() => retirer(k), ATTENTE_JOURNAL)
      }
      if (!t || !ici) return false
      let b = blocs.get(ici)
      if (b && b.fin) {
        clearTimeout(b.fin)
        b.fin = 0
      }
      if (b && b.t.texte === t.texte && b.n.isConnected) return false
      if (!b) {
        b = { t, n: document.createElement('div'), fin: 0 }
        blocs.set(ici, b)
      }
      b.t = t
      remplirTexte(b.n, t.texte)
      if (!b.n.isConnected) placer(b.n)
      return true
    },
    prendre(e, elements) {
      if (e.type !== 'texte' || !e.msg) return null
      let rang = 0
      for (const x of elements) if (x.type === 'texte' && x.msg === e.msg && x.id !== e.id) rang++
      const b = blocs.get(cle({ msg: e.msg, rang }))
      if (!b) return null
      clearTimeout(b.fin)
      blocs.delete(cle(b.t))
      return b.n
    },
    premier() {
      // Un bloc fini qui attend le journal est d'avant : ce qui arrive se pose après lui.
      for (const b of blocs.values()) if (b.n.isConnected && !b.fin) return b.n
      return null
    },
    vider() {
      for (const k of [...blocs.keys()]) retirer(k)
    }
  }
}
