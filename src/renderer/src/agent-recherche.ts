// La recherche dans la conversation (⌘F) : une barre en haut de la vue, les
// textes trouvés surlignés sans toucher à la page (CSS Custom Highlight).
import { icone } from './icones'

export type RechercheAgent = {
  el: HTMLElement
  ouvrir: () => void
  relire: () => void
  fermer: () => void
}

const TOUS = 'agent-trouve'
const ICI = 'agent-trouve-ici'

export function creerRecherche(fil: HTMLElement, rendreClavier: () => void): RechercheAgent {
  const el = document.createElement('div')
  el.className = 'agent-recherche'
  el.hidden = true
  const champ = document.createElement('input')
  champ.placeholder = 'Rechercher dans la conversation'
  champ.spellcheck = false
  const compte = document.createElement('span')
  const bouton = (nom: string, titre: string, faire: () => void): HTMLButtonElement => {
    const b = document.createElement('button')
    b.type = 'button'
    b.className = 'agent-icone'
    b.title = titre
    b.setAttribute('aria-label', titre)
    b.append(icone(nom, 'currentColor', 14))
    b.addEventListener('mousedown', (ev) => ev.preventDefault())
    b.addEventListener('click', faire)
    return b
  }
  let trouves: Range[] = []
  let ici = 0

  const montrer = (aller: boolean): void => {
    compte.textContent = champ.value ? `${trouves.length ? ici + 1 : 0}/${trouves.length}` : ''
    CSS.highlights.set(TOUS, new Highlight(...trouves))
    const r = trouves[ici]
    CSS.highlights.set(ICI, new Highlight(...(r ? [r] : [])))
    if (!r || !aller) return
    const n = r.startContainer.parentElement!
    // Un tour replié qui le cache s'ouvre (la vue écoute).
    n.dispatchEvent(new Event('agent-montrer', { bubbles: true }))
    // Les plis qui le cachent s'ouvrent (un groupe, puis l'outil), sauf celui
    // dont le texte est le titre.
    for (let d = n.closest('details'); d; d = d.parentElement?.closest('details') ?? null) {
      const titre = d.querySelector(':scope > summary')
      if (!titre?.contains(n)) d.open = true
    }
    n.scrollIntoView({ block: 'center' })
  }
  const chercher = (aller: boolean): void => {
    const q = champ.value.toLowerCase()
    trouves = []
    if (q) {
      const marche = document.createTreeWalker(fil, NodeFilter.SHOW_TEXT)
      for (let n = marche.nextNode(); n; n = marche.nextNode()) {
        const t = n.textContent!.toLowerCase()
        // La casse peut changer la longueur de quelques lettres rares.
        if (t.length !== n.textContent!.length) continue
        for (let i = t.indexOf(q); i >= 0; i = t.indexOf(q, i + q.length)) {
          const r = new Range()
          r.setStart(n, i)
          r.setEnd(n, i + q.length)
          trouves.push(r)
        }
      }
    }
    // On part du bas : le plus récent.
    ici = aller ? Math.max(0, trouves.length - 1) : Math.min(ici, Math.max(0, trouves.length - 1))
    montrer(aller)
  }
  const pas = (d: number): void => {
    if (!trouves.length) return
    ici = (ici + d + trouves.length) % trouves.length
    montrer(true)
  }
  const fermer = (): void => {
    if (el.hidden) return
    el.hidden = true
    trouves = []
    CSS.highlights.delete(TOUS)
    CSS.highlights.delete(ICI)
  }
  const fermerEtRendre = (): void => {
    fermer()
    rendreClavier()
  }
  champ.addEventListener('input', () => chercher(true))
  champ.addEventListener('keydown', (ev) => {
    if (ev.isComposing) return
    if (ev.key === 'Escape') fermerEtRendre()
    else if (ev.key === 'Enter') pas(ev.shiftKey ? 1 : -1)
    else return
    ev.preventDefault()
    ev.stopPropagation()
  })
  el.append(
    champ,
    compte,
    bouton('chevron-up', 'Plus haut (↵)', () => pas(-1)),
    bouton('chevron-down', 'Plus bas (⇧↵)', () => pas(1)),
    bouton('x', 'Fermer', fermerEtRendre)
  )
  return {
    el,
    ouvrir: () => {
      el.hidden = false
      champ.focus()
      champ.select()
      chercher(true)
    },
    relire: () => {
      if (!el.hidden) chercher(false)
    },
    fermer
  }
}
