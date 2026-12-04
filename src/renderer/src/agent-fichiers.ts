// Les fichiers joints au message de la vue agent : bouton +, dépôt sur la vue,
// collage d'une image, et les pastilles au-dessus du champ.
import { ajouterSansDoublon, estImage } from '../../shared/agent-fichiers'
import { icone } from './icones'
import { accepteDepot, cheminsDeposes } from './terminal'
import { ouvrirChemins } from './etat'

export type Joints = {
  el: HTMLElement
  trombone: HTMLButtonElement
  chemins: () => string[]
  poser: (chemins: string[]) => void
}

// Un fichier montré par son nom (chemin complet au survol), une image par sa
// vignette. Avec `retirer`, une croix ; sans, un clic l'ouvre dans Berger.
export function pastilleFichier(chemin: string, retirer?: () => void): HTMLElement {
  const p = document.createElement(retirer ? 'span' : 'button')
  p.className = 'agent-joint'
  p.title = chemin
  const image = estImage(chemin)
  const dessin = icone(image ? 'image' : 'file', 'var(--gris-clair)', 14)
  const nom = document.createElement('span')
  nom.textContent = chemin.slice(chemin.lastIndexOf('/') + 1)
  p.append(dessin, nom)
  if (retirer) {
    const croix = document.createElement('button')
    croix.type = 'button'
    croix.title = 'Retirer'
    croix.setAttribute('aria-label', `Retirer ${nom.textContent}`)
    croix.append(icone('x', 'currentColor', 12))
    croix.addEventListener('click', retirer)
    p.append(croix)
  } else {
    ;(p as HTMLButtonElement).type = 'button'
    p.addEventListener('click', () => ouvrirChemins([chemin]))
  }
  if (image)
    void window.berger.demander<string | null>('berger:vignette', { chemin }).then((url) => {
      if (!url) return
      const i = document.createElement('img')
      i.src = url
      i.alt = ''
      p.classList.add('image')
      dessin.replaceWith(i)
    })
  return p
}

export function creerJoints(vue: HTMLElement, saisie: HTMLTextAreaElement): Joints {
  let liste: string[] = []
  const el = document.createElement('div')
  el.className = 'agent-joints'
  el.hidden = true

  const pastille = (chemin: string): HTMLElement =>
    pastilleFichier(chemin, () => {
      poser(liste.filter((c) => c !== chemin))
      saisie.focus()
    })
  const poser = (chemins: string[]): void => {
    liste = chemins
    el.hidden = !liste.length
    el.replaceChildren(...liste.map(pastille))
  }
  const ajouter = async (dt: DataTransfer): Promise<void> => {
    // La liste est lue après l'attente : elle a pu changer entre-temps.
    const nouveaux = await cheminsDeposes(dt)
    poser(ajouterSansDoublon(liste, nouveaux))
    saisie.focus()
  }

  vue.addEventListener('dragover', (ev) => {
    if (!accepteDepot(ev)) return
    ev.preventDefault()
    ev.stopPropagation()
    ev.dataTransfer!.dropEffect = 'copy'
    vue.classList.add('depot')
  })
  vue.addEventListener('dragleave', (ev) => {
    if (!vue.contains(ev.relatedTarget as Node | null)) vue.classList.remove('depot')
  })
  vue.addEventListener('drop', (ev) => {
    vue.classList.remove('depot')
    if (!accepteDepot(ev)) return
    ev.preventDefault()
    ev.stopPropagation()
    void ajouter(ev.dataTransfer!)
  })
  // Une image (ou un fichier) collée ; un texte collé reste un texte.
  saisie.addEventListener('paste', (ev) => {
    const dt = ev.clipboardData
    // Une image copiée d'un site vient avec du `text/html`, sans texte.
    if (!dt?.files.length || dt.getData('text/plain').trim()) return
    ev.preventDefault()
    void ajouter(dt)
  })

  const champ = document.createElement('input')
  champ.type = 'file'
  champ.multiple = true
  champ.hidden = true
  champ.addEventListener('change', () => {
    const chemins = [...(champ.files ?? [])].map((f) => window.berger.cheminDe(f))
    champ.value = ''
    poser(ajouterSansDoublon(liste, chemins))
    saisie.focus()
  })
  const trombone = document.createElement('button')
  trombone.type = 'button'
  trombone.className = 'agent-icone'
  trombone.title = 'Joindre des fichiers'
  trombone.setAttribute('aria-label', 'Joindre des fichiers')
  trombone.append(icone('plus', 'currentColor', 14), champ)
  trombone.addEventListener('click', (ev) => {
    if (ev.target !== champ) champ.click()
  })
  return { el, trombone, chemins: () => liste, poser }
}
