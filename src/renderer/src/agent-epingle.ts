// Le message d'Antoine dont on lit la suite reste épinglé en haut du fil quand
// il est sorti de l'écran ; deux flèches (⌃⌥↑, ⌃⌥↓) passent au message
// précédent ou suivant.
import type { Element } from '../../shared/conversation'
import { heure } from '../../shared/tours'
import { icone } from './icones'

export type Epingle = {
  el: HTMLElement
  maj: () => void
  aller: (pas: -1 | 1) => void
}

const MARGE = 12

export function creerEpingle(
  fil: HTMLElement,
  elements: Map<string, Element>,
  geste: () => void
): Epingle {
  const el = document.createElement('div')
  el.className = 'agent-epingle'
  el.hidden = true
  const barre = document.createElement('div')
  barre.className = 'agent-epingle-barre'
  const texte = document.createElement('button')
  texte.type = 'button'
  texte.className = 'agent-epingle-texte'
  texte.title = 'Revenir à ce message'
  const message = document.createElement('span')
  const quand = document.createElement('span')
  quand.className = 'agent-epingle-heure'
  texte.append(message, quand)
  const fleche = (nom: string, titre: string, pas: -1 | 1): HTMLButtonElement => {
    const b = document.createElement('button')
    b.type = 'button'
    b.className = 'agent-icone'
    b.title = titre
    b.setAttribute('aria-label', titre)
    b.append(icone(nom, 'currentColor', 14))
    b.addEventListener('click', () => aller(pas))
    return b
  }
  barre.append(
    texte,
    fleche('chevron-up', 'Message précédent (⌃⌥↑)', -1),
    fleche('chevron-down', 'Message suivant (⌃⌥↓)', 1)
  )
  el.append(barre)

  const messages = (): HTMLElement[] =>
    [...fil.querySelectorAll<HTMLElement>(':scope > .agent-moi:not(.en-attente)')].filter(
      (n) => !n.hidden
    )
  let epingle: HTMLElement | null = null

  const vers = (n: HTMLElement): void => {
    geste()
    fil.scrollTo({ top: Math.max(0, n.offsetTop - MARGE), behavior: 'smooth' })
  }

  function aller(pas: -1 | 1): void {
    const haut = fil.scrollTop
    const liste = messages()
    const cible =
      pas < 0
        ? liste.filter((n) => n.offsetTop - MARGE < haut - 2).at(-1)
        : liste.find((n) => n.offsetTop - MARGE > haut + 2)
    if (cible) vers(cible)
  }

  texte.addEventListener('click', () => {
    if (epingle) vers(epingle)
  })

  let prevu = 0
  const maj = (): void => {
    if (prevu) return
    prevu = requestAnimationFrame(() => {
      prevu = 0
      const haut = fil.scrollTop
      // Le dernier message entièrement passé au-dessus du haut du fil.
      const n = messages()
        .filter((m) => m.offsetTop + m.offsetHeight <= haut + 4)
        .at(-1)
      epingle = n ?? null
      el.hidden = !n
      if (!n) return
      const e = elements.get(n.dataset['id'] ?? '')
      message.textContent = (e?.type === 'moi' ? e.texte : (n.textContent ?? '')).split('\n')[0]
      quand.textContent = e?.moment ? heure(e.moment) : ''
    })
  }
  fil.addEventListener('scroll', maj, { passive: true })
  return { el, maj, aller }
}
