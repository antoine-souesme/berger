// Les commandes que Claude a lancées en arrière-plan : une ligne repliable sous
// le champ, et la sortie de l'une d'elles en lecture seule, relue tant qu'elle
// est ouverte.
import { dureeTour } from '../../shared/activite'
import type { CommandeFond } from '../../shared/arriere-plan'
import { icone, momentane, roue } from './icones'

const RELECTURE = 1000

export type Fonds = {
  el: HTMLElement // la ligne et sa liste
  ecran: HTMLElement // la sortie ouverte
  poser: (liste: CommandeFond[], anime: boolean) => void
  arreter: () => void
}

const span = (classe: string, texte: string): HTMLElement => {
  const e = document.createElement('span')
  e.className = classe
  e.textContent = texte
  return e
}

// Couleurs et déplacements du terminal : la sortie est montrée en texte brut.
const net = (t: string): string =>
  t
    .replace(/\x1b\][^\x07\x1b]*(\x07|\x1b\\)/g, '')
    .replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '')
    .replace(/\x1b[()][0-9A-Za-z]|\x1b[=>78]/g, '')
    .replace(/\r+\n/g, '\n')
    .replace(/^.*\r(?!\n)/gm, '')

const boutonArret = (clic: () => void): HTMLButtonElement => {
  const b = document.createElement('button')
  b.type = 'button'
  b.className = 'agent-icone arreter-fond'
  b.title = 'Arrêter la commande'
  b.setAttribute('aria-label', 'Arrêter la commande')
  b.append(icone('square', 'currentColor', 12))
  b.addEventListener('click', clic)
  return b
}

export function creerFonds(vue: HTMLElement, adresse: string): Fonds {
  let liste: CommandeFond[] = []
  let ouvert: string | null = null

  const el = document.createElement('details')
  el.className = 'agent-fonds'
  el.hidden = true
  const titre = document.createElement('summary')
  const nombre = span('', '')
  titre.append(icone('square-terminal', 'var(--gris-clair)', 14), nombre)
  const lignes = document.createElement('div')
  el.append(titre, lignes)

  const ecran = document.createElement('div')
  ecran.className = 'agent-fond-ecran'
  const tete = document.createElement('div')
  tete.className = 'agent-sous-tete agent-fond-tete'
  const retour = document.createElement('button')
  retour.type = 'button'
  retour.className = 'agent-icone'
  retour.title = 'Retour à la conversation'
  retour.setAttribute('aria-label', 'Retour à la conversation')
  retour.append(icone('arrow-left', 'currentColor', 14))
  const nom = span('agent-resume', '')
  const commande = span('commande', '')
  const erreurTete = span('erreur', '')
  const arretTete = boutonArret(() => (ouvert ? arreter(ouvert, arretTete, erreurTete) : undefined))
  tete.append(retour, nom, erreurTete, arretTete)
  const sortie = document.createElement('pre')
  sortie.className = 'agent-fond-sortie'
  ecran.append(tete, commande, sortie)

  const duree = (c: CommandeFond): string => dureeTour(Date.now() - c.debut)
  const dureesVives = (): void => {
    if (!el.open || !el.isConnected) return
    lignes.querySelectorAll<HTMLElement>('.duree').forEach((d, i) => {
      if (liste[i]) d.textContent = duree(liste[i])
    })
  }

  // Le bouton reste grisé jusqu'à ce que la commande parte de la liste ; un refus
  // s'affiche quelques secondes à sa place.
  const arreter = async (id: string, b: HTMLButtonElement, message: HTMLElement): Promise<void> => {
    b.disabled = true
    const r = await window.berger.demander<{ ok: true } | { erreur: string }>(
      'berger:agent-fond-arreter',
      { adresse, id }
    )
    if (!('erreur' in r)) return
    b.disabled = false
    message.textContent = r.erreur
    setTimeout(() => {
      if (message.textContent === r.erreur) message.textContent = ''
    }, 4000)
  }

  let dernier = ''
  const relire = async (): Promise<void> => {
    const id = ouvert
    if (!id || !ecran.isConnected) return
    const lu = await window.berger.demander<{ texte: string; coupe: boolean } | null>(
      'berger:agent-fond',
      { adresse, id }
    )
    if (ouvert !== id || !lu) return
    const texte = (lu.coupe ? '…\n' : '') + net(lu.texte)
    if (texte === dernier) return
    dernier = texte
    const bas = sortie.scrollHeight - sortie.scrollTop - sortie.clientHeight < 60
    sortie.textContent = texte || 'Pas encore de sortie.'
    sortie.classList.toggle('vide', !texte)
    if (bas) sortie.scrollTop = sortie.scrollHeight
  }
  const ouvrir = (id: string | null): void => {
    ouvert = id
    dernier = ''
    sortie.textContent = ''
    const c = liste.find((x) => x.id === id)
    nom.textContent = c?.description ?? ''
    commande.textContent = c && c.commande !== c.description ? c.commande : ''
    commande.hidden = !commande.textContent
    erreurTete.textContent = ''
    arretTete.disabled = false
    arretTete.hidden = !c
    vue.classList.toggle('en-fond', id !== null)
    void relire()
  }
  retour.addEventListener('click', () => ouvrir(null))
  const boucles = [setInterval(() => void relire(), RELECTURE), setInterval(dureesVives, 1000)]

  return {
    el,
    ecran,
    poser: (l, anime) => {
      const connus = new Set(liste.map((c) => c.id))
      if (anime && !connus.size && l.length) momentane(el, 'deplie', 180)
      liste = l
      el.hidden = !l.length
      // Finie : sa sortie reste ouverte, on peut encore la lire.
      if (ouvert && !l.some((c) => c.id === ouvert) && !nom.textContent?.endsWith(' (terminée)')) {
        nom.textContent += ' (terminée)'
        arretTete.hidden = true
        erreurTete.textContent = ''
      }
      nombre.textContent = `${l.length} commande${l.length > 1 ? 's' : ''} en arrière-plan`
      lignes.replaceChildren(
        ...l.map((c) => {
          const b = document.createElement('button')
          b.type = 'button'
          b.className = 'agent-fond'
          b.title = c.commande
          b.append(
            roue('var(--jaune)'),
            span('agent-resume', c.description),
            span('duree', duree(c))
          )
          b.addEventListener('click', () => ouvrir(c.id))
          const ligne = document.createElement('div')
          ligne.className = 'agent-fond-ligne'
          const message = span('erreur', '')
          const arret = boutonArret(() => void arreter(c.id, arret, message))
          ligne.append(b, message, arret)
          if (anime && !connus.has(c.id)) momentane(ligne, 'deplie', 180)
          return ligne
        })
      )
    },
    arreter: () => boucles.forEach((b) => clearInterval(b))
  }
}
