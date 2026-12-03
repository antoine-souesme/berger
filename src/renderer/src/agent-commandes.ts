// Le menu des commandes de la vue agent : il s'ouvre quand le message commence
// par « / » (↑ ↓ pour choisir, ⇥ ou ↵ pour compléter, échap pour fermer).
import { chercher, debutDeCommande, type Commande } from '../../shared/commandes'

export type MenuCommandes = {
  el: HTMLElement
  noms: () => ReadonlySet<string>
  maj: () => void
  // Vrai si la touche était pour le menu.
  touche: (ev: KeyboardEvent) => boolean
}

export function creerCommandes(adresse: string, saisie: HTMLTextAreaElement): MenuCommandes {
  const el = document.createElement('div')
  el.className = 'agent-commandes'
  el.setAttribute('role', 'listbox')
  el.hidden = true
  let liste: Commande[] = []
  let noms: ReadonlySet<string> = new Set()
  let trouvees: Commande[] = []
  let choisie = 0
  // Vrai tant que la saisie est une commande : la liste est relue à chaque fois.
  let enCours = false
  let fermee = false

  const marquer = (): void => {
    ;[...el.children].forEach((b, i) => {
      b.classList.toggle('actif', i === choisie)
      b.setAttribute('aria-selected', String(i === choisie))
    })
    el.children[choisie]?.scrollIntoView({ block: 'nearest' })
  }
  const prendre = (c: Commande): void => {
    saisie.value = `/${c.nom} `
    saisie.focus()
    maj()
  }
  const dessiner = (): void => {
    const debut = debutDeCommande(saisie.value)
    trouvees = debut === null || fermee ? [] : chercher(liste, debut)
    choisie = 0
    el.hidden = !trouvees.length
    el.replaceChildren(
      ...trouvees.map((c) => {
        const b = document.createElement('button')
        b.type = 'button'
        b.setAttribute('role', 'option')
        b.title = c.description
        const nom = document.createElement('span')
        nom.className = 'agent-commande'
        nom.textContent = `/${c.nom}`
        const d = document.createElement('span')
        d.className = 'description'
        d.textContent = c.description
        b.append(nom, d)
        // Le clavier reste au champ.
        b.addEventListener('mousedown', (ev) => ev.preventDefault())
        b.addEventListener('click', () => prendre(c))
        return b
      })
    )
    marquer()
  }
  const relire = async (): Promise<void> => {
    const l = await window.berger.demander<Commande[]>('berger:agent-commandes', { adresse })
    liste = l
    noms = new Set(l.map((c) => c.nom))
    dessiner()
  }
  const maj = (): void => {
    const debut = debutDeCommande(saisie.value)
    if (debut !== null && !enCours) void relire()
    enCours = debut !== null
    fermee = false
    dessiner()
  }
  saisie.addEventListener('blur', () => {
    fermee = true
    dessiner()
  })
  saisie.addEventListener('focus', maj)

  const touche = (ev: KeyboardEvent): boolean => {
    if (el.hidden || ev.isComposing) return false
    const c = trouvees[choisie]
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
      const pas = ev.key === 'ArrowDown' ? 1 : trouvees.length - 1
      choisie = (choisie + pas) % trouvees.length
      marquer()
    } else if (ev.key === 'Escape') {
      fermee = true
      dessiner()
    } else if ((ev.key === 'Tab' || ev.key === 'Enter') && !ev.shiftKey) {
      // Déjà écrite en entier : ↵ l'envoie.
      if (ev.key === 'Enter' && saisie.value === `/${c.nom}`) return false
      prendre(c)
    } else return false
    ev.preventDefault()
    ev.stopPropagation()
    return true
  }
  return { el, noms: () => noms, maj, touche }
}
