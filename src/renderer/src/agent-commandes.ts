// Le menu de la vue agent : les commandes quand le message commence par « / »,
// les fichiers du dossier après « @ » (↑ ↓ pour choisir, ⇥ ou ↵ pour compléter, échap pour fermer).
import { mentionAvant, texteMention } from '../../shared/mentions'
import { chercher as chercherFichiers, type FichierRacine } from '../../shared/recherche'
import { etat } from './etat'
import { chercher, commandeEnTete, debutDeCommande, type Commande } from '../../shared/commandes'

export type MenuCommandes = {
  el: HTMLElement
  champ: HTMLElement // la saisie, et son calque coloré
  noms: () => ReadonlySet<string>
  maj: () => void
  fermer: () => void // jusqu'à la prochaine frappe
  relire: () => Promise<void> // la liste des commandes (après `/reload`)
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
  // Une ligne du menu : ce qu'on lit, et le texte une fois choisie.
  type Ligne = { nom: string; description: string; prendre: () => void }
  let trouvees: Ligne[] = []
  let fichiers: FichierRacine[] = []
  let mentionEnCours = false
  let choisie = 0
  // Un champ ne colore pas une partie de son texte : quand une commande connue
  // l'ouvre, un calque le redessine par-dessus, aux mêmes mesures.
  const champ = document.createElement('div')
  champ.className = 'agent-champ'
  const calque = document.createElement('div')
  calque.className = 'agent-calque'
  calque.setAttribute('aria-hidden', 'true')
  champ.append(saisie, calque)
  const suivre = (): void => {
    calque.scrollTop = saisie.scrollTop
  }
  saisie.addEventListener('scroll', suivre)
  const colorer = (): void => {
    const commande = commandeEnTete(saisie.value, noms)
    champ.classList.toggle('avec-commande', commande !== null)
    const nom = document.createElement('span')
    nom.textContent = commande ?? ''
    // Le saut final, sinon ignoré, compte comme dans le champ.
    const suite = commande === null ? '' : `${saisie.value.slice(commande.length)}\u200b`
    calque.replaceChildren(nom, suite)
    suivre()
  }
  // Vrai tant que la saisie commence par « / » : la liste est relue à chaque fois.
  let enCours = false
  let fermee = false

  const marquer = (): void => {
    ;[...el.children].forEach((b, i) => {
      b.classList.toggle('actif', i === choisie)
      b.setAttribute('aria-selected', String(i === choisie))
    })
    el.children[choisie]?.scrollIntoView({ block: 'nearest' })
  }
  const poser = (texte: string, place: number): void => {
    saisie.value = texte
    saisie.focus()
    saisie.setSelectionRange(place, place)
    maj()
  }
  const commandes = (debut: string): Ligne[] =>
    chercher(liste, debut).map((c) => ({
      nom: `/${c.nom}`,
      description: c.description,
      prendre: () => poser(`/${c.nom} `, c.nom.length + 2)
    }))
  const mention = (): ReturnType<typeof mentionAvant> =>
    mentionAvant(saisie.value.slice(0, saisie.selectionStart))
  const mentions = (m: NonNullable<ReturnType<typeof mentionAvant>>): Ligne[] => {
    const l = m.cherche
      ? chercherFichiers(m.cherche, fichiers, [], 40).map((t) => t.fichier)
      : fichiers.slice(0, 40)
    return l.map((f) => ({
      nom: f.relatif.slice(f.relatif.lastIndexOf('/') + 1),
      description: f.relatif,
      prendre: () => {
        const texte = `${texteMention(f.relatif)} `
        const fin = saisie.value.slice(saisie.selectionStart)
        poser(saisie.value.slice(0, m.place) + texte + fin, m.place + texte.length)
      }
    }))
  }
  const dessiner = (): void => {
    const debut = debutDeCommande(saisie.value)
    const m = debut === null ? mention() : null
    trouvees = fermee ? [] : debut !== null ? commandes(debut) : m ? mentions(m) : []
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
        nom.textContent = c.nom
        const d = document.createElement('span')
        d.className = 'description'
        d.textContent = c.description
        b.append(nom, d)
        // Le clavier reste au champ.
        b.addEventListener('mousedown', (ev) => ev.preventDefault())
        b.addEventListener('click', c.prendre)
        return b
      })
    )
    marquer()
  }
  const relire = async (): Promise<void> => {
    const l = await window.berger.demander<Commande[]>('berger:agent-commandes', { adresse })
    liste = l
    noms = new Set(l.map((c) => c.nom))
    colorer()
    dessiner()
  }
  const relireFichiers = async (): Promise<void> => {
    const dossier = etat().vue.terminaux[adresse]?.cwd
    if (!dossier) return
    const [l] = await window.berger.demander<FichierRacine[][]>('berger:tous-fichiers', {
      racines: [dossier]
    })
    fichiers = l ?? []
    dessiner()
  }
  const maj = (): void => {
    const commence = saisie.value.startsWith('/')
    if (commence && !enCours) void relire()
    enCours = commence
    const m = mention() !== null
    if (m && !mentionEnCours) void relireFichiers()
    mentionEnCours = m
    fermee = document.activeElement !== saisie
    colorer()
    dessiner()
  }
  const fermer = (): void => {
    maj()
    fermee = true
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
      if (ev.key === 'Enter' && saisie.value === c.nom) return false
      c.prendre()
    } else return false
    ev.preventDefault()
    ev.stopPropagation()
    return true
  }
  return { el, champ, noms: () => noms, maj, fermer, touche, relire }
}
