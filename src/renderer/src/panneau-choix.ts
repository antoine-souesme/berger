// L'écran de choix d'un panneau neuf : « Terminal » (choisi d'office, Entrée suffit),
// ou « Agent » avec un bouton par compte de Claude Code, puis le dossier où l'un ou
// l'autre sera lancé. ↑ et ↓ passent d'un bouton à l'autre, Échap ferme le panneau.
import { cheminCompte, type Compte } from '../../shared/comptes'
import { dossierAffiche } from '../../shared/libelles'
import { icone } from './icones'

const CLE = 'berger.agent-compte'

export type Place = { space: string; onglet: string; panneau: string }

// Les écrans gardés par panneau : un nouveau dessin de l'onglet ne les refait pas.
const ecrans = new Map<string, HTMLElement>()

let maison = ''
export const poserMaison = (m: string): void => {
  maison = m
}

export function ecranDeChoix(place: Place, dossier: string): HTMLElement {
  const deja = ecrans.get(place.panneau)
  if (deja) return deja
  const el = document.createElement('div')
  el.className = 'panneau-choix'
  const titre = document.createElement('div')
  titre.className = 'panneau-choix-titre'
  titre.textContent = 'Ouvrir dans ce panneau'
  const boutons = document.createElement('div')
  boutons.className = 'agent-comptes'
  const lieu = document.createElement('div')
  lieu.className = 'agent-note'
  lieu.textContent = dossierAffiche(dossier, maison)
  const message = document.createElement('div')
  message.className = 'agent-note'
  el.append(titre, boutons, lieu, message)
  ecrans.set(place.panneau, el)
  let enCours = false

  const erreur = (texte: string): void => {
    message.textContent = texte
    message.classList.add('erreur')
    setTimeout(() => {
      if (message.textContent !== texte) return
      message.textContent = ''
      message.classList.remove('erreur')
    }, 8000)
  }
  const tous = (): HTMLButtonElement[] => [...boutons.querySelectorAll('button')]

  const choisir = async (
    choix: { genre: 'terminal' } | { genre: 'agent'; compte: string },
    c?: Compte
  ): Promise<void> => {
    if (enCours) return
    enCours = true
    for (const b of tous()) b.disabled = true
    if (c) localStorage.setItem(CLE, c.nom)
    message.classList.remove('erreur')
    message.textContent = choix.genre === 'terminal' ? 'Le terminal se lance…' : 'Claude se lance…'
    const r = await window.berger.demander<{ erreur?: string }>('berger:structure', {
      type: 'panneau.choisir',
      ...place,
      dossier,
      choix
    })
    enCours = false
    for (const b of tous()) b.disabled = false
    if (r.erreur) erreur(r.erreur)
    else {
      ecrans.delete(place.panneau)
      message.textContent = ''
    }
  }

  const bouton = (
    nom: string,
    texte: string,
    titreBulle: string,
    faire: () => void
  ): HTMLButtonElement => {
    const b = document.createElement('button')
    b.type = 'button'
    b.title = titreBulle
    b.setAttribute('aria-label', titreBulle)
    const t = document.createElement('span')
    t.textContent = texte
    b.append(icone(nom, 'currentColor', 16), t)
    b.addEventListener('click', faire)
    return b
  }

  const terminal = bouton(
    'terminal',
    'Terminal',
    'Lancer un terminal (↵)',
    () => void choisir({ genre: 'terminal' })
  )
  boutons.append(terminal)

  // Les comptes : ceux de l'écran de départ, le dernier choisi en tête.
  void window.berger
    .demander<{ comptes: Compte[] }>('berger:agent-comptes', {})
    .then(({ comptes }) => {
      const dernier = localStorage.getItem(CLE)
      const liste = [...comptes].sort(
        (a, b) => Number(b.nom === dernier) - Number(a.nom === dernier)
      )
      boutons.append(
        ...liste.map((c) =>
          bouton(
            'bot',
            `Agent · ${cheminCompte(c)}`,
            `Lancer Claude Code avec ${cheminCompte(c)}`,
            () => void choisir({ genre: 'agent', compte: c.dossier }, c)
          )
        )
      )
      if (enCours) for (const b of tous()) b.disabled = true
      if (!liste.length) message.textContent = 'Aucun compte de Claude Code'
    })

  el.addEventListener('keydown', (ev) => {
    if (ev.metaKey || ev.ctrlKey || ev.altKey) return
    const liste = tous()
    const i = liste.indexOf(document.activeElement as HTMLButtonElement)
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
      ev.preventDefault()
      const pas = ev.key === 'ArrowDown' ? 1 : -1
      liste[(Math.max(i, 0) + pas + liste.length) % liste.length]?.focus()
    } else if (ev.key === 'Escape') {
      ev.preventDefault()
      if (enCours) return
      void window.berger.demander('berger:structure', { type: 'panneau.fermer', ...place })
    } else if (ev.key === 'Enter' && !ev.shiftKey && !ev.isComposing) {
      // Le bouton qui a le clavier, sinon « Terminal ».
      ev.preventDefault()
      ;(liste[i] ?? terminal).click()
    }
  })
  return el
}

// Le clavier va au bouton « Terminal » de l'écran de choix de ce panneau.
export function donnerClavierChoix(panneau: string): void {
  const el = ecrans.get(panneau)
  if (!el || el.contains(document.activeElement)) return
  el.querySelector<HTMLButtonElement>('button')?.focus()
}

// Les écrans des panneaux qui ne sont plus des écrans de choix sont oubliés.
export function oublierChoixSauf(panneaux: Set<string>): void {
  for (const id of ecrans.keys()) if (!panneaux.has(id)) ecrans.delete(id)
}
