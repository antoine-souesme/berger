// Les tours de la conversation : un tour fini replie son travail en une ligne
// (« A travaillé 1 min 12 s · 7 étapes · 2 fichiers +18 −4 »), et sa réponse
// porte un pied, montré au survol (heure, durée, modèle, tokens, copier).
import type { Element } from '../../shared/conversation'
import { bilanTour, decouperTours, piedReponse, resumeTour, type Sorte } from '../../shared/tours'
import { icone } from './icones'

export type Tours = {
  maj: (travaille: boolean) => void
  // Ce nœud est caché dans un tour replié : le tour s'ouvre (recherche).
  ouvrirDe: (n: Node) => void
}

const el = (balise: string, classe: string, texte = ''): HTMLElement => {
  const e = document.createElement(balise)
  e.className = classe
  if (texte) e.textContent = texte
  return e
}

function sorteDe(n: HTMLElement): Sorte | null {
  const c = n.classList
  if (c.contains('en-attente') || c.contains('agent-tour') || c.contains('agent-pied-reponse'))
    return null
  if (c.contains('agent-moi')) return n.hidden ? null : 'moi'
  if (c.contains('agent-texte')) return 'texte'
  if (c.contains('agent-note')) return 'note'
  if (c.contains('agent-outil') || c.contains('agent-groupe') || c.contains('agent-modifs'))
    return 'travail'
  if (c.contains('agent-reflexion')) return 'travail'
  return null
}

// Les éléments d'un nœud : lui-même, ou les outils de son groupe.
const idsDe = (n: HTMLElement): string[] =>
  [n, ...n.querySelectorAll<HTMLElement>('[data-id]')].flatMap((x) =>
    x.dataset['id'] ? [x.dataset['id']] : []
  )

export function creerTours(fil: HTMLElement, elements: Map<string, Element>): Tours {
  const ouverts = new Set<string>() // rouverts à la main
  const resumes = new Map<string, HTMLButtonElement>()
  const pieds = new Map<string, HTMLElement>()

  const appliquer = (cle: string): void => {
    const ouvert = ouverts.has(cle)
    for (const n of fil.querySelectorAll<HTMLElement>(`:scope > [data-travail="${cle}"]`))
      n.classList.toggle('tour-replie', !ouvert)
    const r = resumes.get(cle)
    r?.setAttribute('aria-expanded', String(ouvert))
    r?.classList.toggle('ouvert', ouvert)
  }

  const creerResume = (cle: string): HTMLButtonElement => {
    const b = document.createElement('button')
    b.type = 'button'
    b.className = 'agent-tour'
    const chevron = icone('chevron-right', 'currentColor', 13)
    chevron.classList.add('chevron')
    b.append(chevron, el('span', 'agent-tour-texte'), el('span', 'agent-comptes-diff'))
    b.addEventListener('click', () => {
      if (ouverts.has(cle)) ouverts.delete(cle)
      else ouverts.add(cle)
      appliquer(cle)
    })
    return b
  }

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
      for (const n of reponse) {
        delete n.dataset['travail']
        n.classList.remove('tour-replie')
      }
      // Le travail se replie derrière sa ligne.
      const replier = fini && travail.length > 0 && reponse.length > 0
      let r = resumes.get(cle)
      if (replier) {
        if (!r) {
          r = creerResume(cle)
          resumes.set(cle, r)
        }
        if (r.nextElementSibling !== travail[0]) travail[0].before(r)
        r.querySelector('.agent-tour-texte')!.textContent = resumeTour(bilan)
        r.querySelector('.agent-comptes-diff')!.replaceChildren(
          ...(bilan.plus ? [el('span', 'plus', `+${bilan.plus}`)] : []),
          ...(bilan.moins ? [el('span', 'moins', `−${bilan.moins}`)] : [])
        )
        for (const n of travail) n.dataset['travail'] = cle
        appliquer(cle)
      } else {
        r?.remove()
        resumes.delete(cle)
        for (const n of travail) {
          delete n.dataset['travail']
          n.classList.remove('tour-replie')
        }
      }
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
    for (const [cle, r] of resumes)
      if (!vus.has(cle)) {
        r.remove()
        resumes.delete(cle)
      }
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

  return {
    maj,
    ouvrirDe: (n) => {
      const replie = (n instanceof HTMLElement ? n : n.parentElement)?.closest<HTMLElement>(
        '.tour-replie'
      )
      const cle = replie?.dataset['travail']
      if (!cle) return
      ouverts.add(cle)
      appliquer(cle)
    }
  }
}
