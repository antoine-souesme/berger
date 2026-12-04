// L'écran de départ de la vue agent, dans un panneau où un shell attend : un
// bouton par compte de Claude Code, et le dossier du panneau.
import { cheminCompte, type Compte } from '../../shared/comptes'
import { etat } from './etat'
import { icone } from './icones'

const CLE = 'berger.agent-compte'
const RYTHME = 1000

export type Depart = { el: HTMLElement; erreur: (texte: string) => void; arreter: () => void }

export function creerDepart(adresse: string): Depart {
  const el = document.createElement('div')
  el.className = 'agent-depart'
  const boutons = document.createElement('div')
  boutons.className = 'agent-comptes'
  const dossier = document.createElement('div')
  dossier.className = 'agent-note'
  const message = document.createElement('div')
  message.className = 'agent-note'
  el.append(boutons, dossier, message)
  let noms = ''
  let lance = false
  let erreurJusque = 0

  const dire = (texte: string, rouge = false): void => {
    message.textContent = texte
    message.classList.toggle('erreur', rouge)
  }
  const erreur = (texte: string): void => {
    erreurJusque = Date.now() + 8000
    dire(texte, true)
  }
  const lancer = async (c: Compte): Promise<void> => {
    if (lance) return
    lance = true
    for (const b of boutons.querySelectorAll('button')) b.disabled = true
    localStorage.setItem(CLE, c.nom)
    dire('Claude Code se lance…')
    const r = await window.berger.demander<{ erreur?: string }>('berger:agent-lancer', {
      adresse,
      compte: c.nom
    })
    lance = false
    if (r.erreur) erreur(r.erreur)
  }
  const relever = async (): Promise<void> => {
    if (!el.isConnected || lance) return
    const r = await window.berger.demander<{ comptes: Compte[]; libre: boolean }>(
      'berger:agent-comptes',
      { adresse }
    )
    if (!el.isConnected || lance) return
    const dernier = localStorage.getItem(CLE)
    const liste = [...r.comptes].sort(
      (a, b) => Number(b.nom === dernier) - Number(a.nom === dernier)
    )
    const cle = liste.map((c) => c.nom).join(' ')
    if (cle !== noms) {
      noms = cle
      boutons.replaceChildren(
        ...liste.map((c) => {
          const b = document.createElement('button')
          b.type = 'button'
          b.title = `Lancer Claude Code avec ${cheminCompte(c)}`
          const nom = document.createElement('span')
          nom.textContent = cheminCompte(c)
          b.append(icone('bot', 'currentColor', 16), nom)
          b.addEventListener('click', () => void lancer(c))
          return b
        })
      )
    }
    for (const b of boutons.querySelectorAll('button')) b.disabled = !r.libre
    dossier.textContent = etat().vue.terminaux[adresse]?.dossier ?? ''
    if (Date.now() > erreurJusque)
      dire(
        !liste.length
          ? 'Aucun compte de Claude Code'
          : r.libre
            ? ''
            : 'Le terminal est occupé ou a un texte commencé'
      )
  }
  const boucle = setInterval(() => void relever(), RYTHME)
  setTimeout(() => void relever())
  return { el, erreur, arreter: () => clearInterval(boucle) }
}
