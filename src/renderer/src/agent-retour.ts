// Le retour en arrière d'un panneau d'agent, comme le double Échap de Claude Code : le
// bouton « Revenir ici » au survol de ses messages, le double Échap dans le champ vide,
// et la carte des choix au-dessus du champ (code, conversation, les deux, annuler).
import { icone } from './icones'
import { notifier } from './notifications'
import {
  brouillonDuMessage,
  choixRetour,
  noteRestaures,
  resumeRetour,
  type ApercuRetour,
  type QuoiRetour
} from '../../shared/retour'

const DOUBLE_ECHAP = 500

export type HoteRetour = {
  adresse: string
  pied: HTMLElement
  // Claude travaille, attend une réponse ou se relance ; ou le panneau est en lecture seule.
  occupe(): boolean
  poserBrouillon(b: { texte: string; chemins: string[] }): void
  noter(texte: string): void // une note dans le fil, gardée en mémoire seulement
}

export type Retour = {
  // Le bouton au survol d'un message d'Antoine (refait à chaque remplissage du message).
  bouton(n: HTMLElement, id: string, texte: string): void
  ouvrir(id: string, texte: string): void
  ouvert(): boolean
  fermer(): void
  // Échap dans le champ : vrai si la touche a servi (double Échap, ou carte fermée).
  echap(champVide: boolean, dernier: () => { id: string; texte: string } | null): boolean
}

type Reponse<T> = ({ ok: true } & T) | { erreur: string }

const el = (balise: string, classe = '', texte = ''): HTMLElement => {
  const e = document.createElement(balise)
  if (classe) e.className = classe
  if (texte) e.textContent = texte
  return e
}

export function creerRetour(h: HoteRetour): Retour {
  let carte: HTMLElement | null = null
  let echapA = 0

  const fermer = (): void => {
    carte?.remove()
    carte = null
  }

  const echec = (texte: string): void => notifier('retour', 'Retour en arrière impossible', texte)

  function ouvrir(id: string, texte: string): void {
    if (h.occupe()) return echec('Claude travaille.')
    fermer()
    const c = el('div', 'agent-choix retour')
    carte = c
    const { titre } = resumeRetour(texte, null)
    const detail = el('div', 'agent-retour-detail', 'Recherche des fichiers modifiés…')
    c.append(el('span', 'agent-choix-etiquette', 'Retour en arrière'))
    c.append(el('div', 'agent-choix-question', titre), detail)
    h.pied.append(c)
    void window.berger
      .demander<Reponse<{ valeur: ApercuRetour }>>('berger:agent-retour-apercu', {
        adresse: h.adresse,
        message: id
      })
      .then((r) => {
        if (carte !== c) return
        // Sans aperçu (Claude n'a pas suivi ces fichiers), seule la conversation revient.
        const a: ApercuRetour = 'erreur' in r ? { canRewind: false, error: r.erreur } : r.valeur
        detail.textContent = resumeRetour(texte, a).detail
        for (const choix of choixRetour(a)) {
          const b = el('button', 'agent-option') as HTMLButtonElement
          b.type = 'button'
          b.dataset['retour'] = choix.quoi
          b.append(el('span', '', choix.libelle))
          b.addEventListener('click', () =>
            choix.quoi === 'annuler' ? fermer() : void choisir(c, id, texte, choix.quoi, a)
          )
          c.append(b)
        }
      })
  }

  async function choisir(
    c: HTMLElement,
    id: string,
    texte: string,
    quoi: QuoiRetour,
    apercu: ApercuRetour
  ): Promise<void> {
    // Claude a pu se remettre au travail depuis l'ouverture de la carte.
    if (h.occupe()) {
      fermer()
      return echec('Claude travaille.')
    }
    for (const b of c.querySelectorAll('button')) b.disabled = true
    const r = await window.berger.demander<Reponse<object>>('berger:agent-retour', {
      adresse: h.adresse,
      message: id,
      quoi
    })
    if (carte === c) fermer()
    if ('erreur' in r) return echec(r.erreur)
    // Le vrai retour ne dit pas ce qu'il a changé : l'aperçu de la carte le dit.
    if (quoi === 'code') return h.noter(noteRestaures(apercu))
    // La conversation repart d'avant le message : il revient dans le champ, à reprendre.
    h.poserBrouillon(brouillonDuMessage(texte))
  }

  return {
    bouton(n, id, texte) {
      n.querySelector(':scope > .agent-retour-bouton')?.remove()
      const b = document.createElement('button')
      b.type = 'button'
      b.className = 'agent-retour-bouton'
      b.append(icone('rotate-ccw', 'currentColor', 13))
      const titre = (): void => {
        const occupe = h.occupe()
        b.title = occupe ? 'Claude travaille' : 'Revenir ici'
        b.setAttribute('aria-label', b.title)
        b.setAttribute('aria-disabled', String(occupe))
      }
      titre()
      // À jour au survol du message (Claude a pu se mettre au travail ou finir depuis).
      n.onmouseenter = titre
      b.addEventListener('click', (ev) => {
        ev.stopPropagation()
        if (!h.occupe()) ouvrir(id, texte)
      })
      n.append(b)
    },
    ouvrir,
    ouvert: () => !!carte?.isConnected,
    fermer,
    echap(champVide, dernier) {
      if (carte?.isConnected) {
        fermer()
        echapA = 0
        return true
      }
      if (!champVide || h.occupe()) {
        echapA = 0
        return false
      }
      const maintenant = performance.now()
      if (maintenant - echapA > DOUBLE_ECHAP) {
        echapA = maintenant
        return false
      }
      echapA = 0
      const m = dernier()
      if (!m) return false
      ouvrir(m.id, m.texte)
      return true
    }
  }
}
