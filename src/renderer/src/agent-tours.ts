// Les tours de la conversation : la réponse d'un tour fini porte un pied,
// montré au survol (heure, durée, modèle, tokens, copier).
import type { Element } from '../../shared/conversation'
import { bilanTour, decouperTours, piedReponse, type Sorte } from '../../shared/tours'
import { icone } from './icones'

export type Tours = { maj: (travaille: boolean) => void }

const el = (balise: string, classe: string, texte = ''): HTMLElement => {
  const e = document.createElement(balise)
  e.className = classe
  if (texte) e.textContent = texte
  return e
}

function sorteDe(n: HTMLElement): Sorte | null {
  const c = n.classList
  if (c.contains('agent-pied-reponse')) return null
  // Un message envoyé, même pas encore pris, ouvre un tour : le précédent est
  // fini, son pied reste (sinon le fil saute à l'envoi).
  if (c.contains('agent-moi')) return n.hidden ? null : 'moi'
  if (c.contains('en-attente')) return null
  if (c.contains('agent-texte')) return 'texte'
  if (c.contains('agent-note')) return 'note'
  if (c.contains('agent-outil') || c.contains('agent-groupe') || c.contains('agent-reflexion'))
    return 'travail'
  return null
}

// Les éléments d'un nœud : lui-même, ou les outils de son groupe.
const idsDe = (n: HTMLElement): string[] =>
  [n, ...n.querySelectorAll<HTMLElement>('[data-id]')].flatMap((x) =>
    x.dataset['id'] ? [x.dataset['id']] : []
  )

export function creerTours(fil: HTMLElement, elements: Map<string, Element>): Tours {
  const pieds = new Map<string, HTMLElement>()

  const creerPied = (cle: string): HTMLElement => {
    const p = el('div', 'agent-pied-reponse')
    p.dataset['tour'] = cle
    const copier = document.createElement('button')
    copier.type = 'button'
    copier.className = 'agent-pied-copier'
    copier.append(icone('copy', 'currentColor', 13), 'Copier la réponse')
    copier.addEventListener('click', () => {
      const textes = [...fil.querySelectorAll<HTMLElement>(`:scope > [data-reponse="${cle}"]`)]
        .map((n) => elements.get(n.dataset['id'] ?? ''))
        .flatMap((e) => (e?.type === 'texte' ? [e.texte.trim()] : []))
      void navigator.clipboard.writeText(textes.join('\n\n')).then(() => {
        copier.replaceChildren(icone('check', 'var(--vert)', 13), 'Copiée')
        setTimeout(
          () => copier.replaceChildren(icone('copy', 'currentColor', 13), 'Copier la réponse'),
          1500
        )
      })
    })
    p.append(el('span', 'agent-pied-infos'), copier)
    return p
  }

  const maj = (travaille: boolean): void => {
    const noeuds = [...fil.children].filter((n): n is HTMLElement => n instanceof HTMLElement)
    const items = noeuds.flatMap((n, i) => {
      const sorte = sorteDe(n)
      return sorte ? [{ id: String(i), sorte, n }] : []
    })
    const tours = decouperTours(items)
    const vus = new Set<string>()
    tours.forEach((t, i) => {
      if (t.moi === null) return
      const moiN = noeuds[Number(t.moi)]
      const cle = moiN.dataset['id']
      if (!cle) return
      vus.add(cle)
      const travail = t.travail.map((x) => noeuds[Number(x)])
      const reponse = t.reponse.map((x) => noeuds[Number(x)])
      const fini = i < tours.length - 1 || !travaille
      const autres = [...travail, ...reponse]
        .flatMap(idsDe)
        .flatMap((id) => (elements.has(id) ? [elements.get(id)!] : []))
      const bilan = bilanTour(elements.get(cle) ?? null, autres)
      for (const n of travail) delete n.dataset['reponse']
      // Le pied de la réponse, après son dernier texte.
      let p = pieds.get(cle)
      if (fini && reponse.length) {
        if (!p) {
          p = creerPied(cle)
          pieds.set(cle, p)
        }
        const fin = reponse.at(-1)!
        if (fin.nextElementSibling !== p) fin.after(p)
        for (const n of reponse) n.dataset['reponse'] = cle
        const derniere = elements.get(fin.dataset['id'] ?? '')
        p.querySelector('.agent-pied-infos')!.textContent = piedReponse(
          bilan,
          derniere?.moment ?? null
        )
      } else {
        p?.remove()
        pieds.delete(cle)
      }
    })
    // Les tours partis (ménage du fil, conversation remise à zéro).
    for (const [cle, p] of pieds)
      if (!vus.has(cle)) {
        p.remove()
        pieds.delete(cle)
      }
  }

  // Le pied se montre au survol de sa réponse ou de lui-même.
  let survole: HTMLElement | null = null
  const survoler = (p: HTMLElement | null): void => {
    if (p === survole) return
    survole?.classList.remove('survol')
    survole = p
    p?.classList.add('survol')
  }
  fil.addEventListener('mouseover', (ev) => {
    const n = (ev.target as globalThis.Element).closest<HTMLElement>(
      '.agent-fil > [data-reponse], .agent-fil > .agent-pied-reponse'
    )
    const cle = n?.dataset['reponse'] ?? n?.dataset['tour']
    survoler(cle ? (pieds.get(cle) ?? null) : null)
  })
  fil.addEventListener('mouseleave', () => survoler(null))

  return { maj }
}
