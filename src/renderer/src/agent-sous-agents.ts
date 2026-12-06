// Les sous-agents au travail : une ligne repliable sous le champ, et la
// conversation de l'un d'eux en lecture seule, relue tant qu'elle est ouverte.
import { dureeTour } from '../../shared/activite'
import type { Element } from '../../shared/conversation'
import type { SousAgent } from '../../shared/sous-agents'
import { icone, momentane, roue } from './icones'

const RELECTURE = 1500

export type SousAgents = {
  el: HTMLElement // la ligne et sa liste
  ecran: HTMLElement // la conversation ouverte
  poser: (liste: SousAgent[], anime: boolean) => void
  // Le dernier résumé de chacun, donné en direct (par l'outil qui l'a lancé).
  resumes: (r: Record<string, string>) => void
  arreter: () => void
}

const span = (classe: string, texte: string): HTMLElement => {
  const e = document.createElement('span')
  e.className = classe
  e.textContent = texte
  return e
}

export function creerSousAgents(
  vue: HTMLElement,
  adresse: string,
  dessiner: (n: HTMLElement, e: Element) => void
): SousAgents {
  let liste: SousAgent[] = [] // ceux qui sont montrés : au travail
  let ouvert: string | null = null
  let noeuds = new Map<string, { n: HTMLElement; cle: string }>()
  let resumes: Record<string, string> = {}
  const poserResume = (b: HTMLElement, s: SousAgent): void => {
    const texte = (s.outil && resumes[s.outil]) || ''
    let r = b.querySelector<HTMLElement>(':scope > .agent-sous-resume')
    if (!texte) return void r?.remove()
    if (!r) {
      r = span('agent-sous-resume', '')
      b.append(r)
    }
    if (r.textContent !== texte) {
      r.textContent = texte
      r.title = texte
    }
  }

  const el = document.createElement('details')
  el.className = 'agent-sous-agents'
  el.hidden = true
  const titre = document.createElement('summary')
  const nombre = span('', '')
  titre.append(icone('bot', 'var(--gris-clair)', 14), nombre)
  const lignes = document.createElement('div')
  el.append(titre, lignes)

  const ecran = document.createElement('div')
  ecran.className = 'agent-sous-ecran'
  const tete = document.createElement('div')
  tete.className = 'agent-sous-tete'
  const retour = document.createElement('button')
  retour.type = 'button'
  retour.className = 'agent-icone'
  retour.title = 'Retour à la conversation'
  retour.setAttribute('aria-label', 'Retour à la conversation')
  retour.append(icone('arrow-left', 'currentColor', 14))
  const nom = span('agent-resume', '')
  tete.append(retour, nom)
  const fil = document.createElement('div')
  fil.className = 'agent-fil'
  ecran.append(tete, fil)

  const duree = (s: SousAgent): string => dureeTour(Date.now() - s.debut)
  const dureesVives = (): void => {
    if (!el.open || !el.isConnected) return
    lignes.querySelectorAll<HTMLElement>('.duree').forEach((d, i) => {
      if (liste[i]) d.textContent = duree(liste[i])
    })
  }

  const relire = async (): Promise<void> => {
    const id = ouvert
    if (!id || !ecran.isConnected) return
    const elements = await window.berger.demander<Element[]>('berger:agent-sous-agent', {
      adresse,
      id
    })
    if (ouvert !== id) return
    const bas = fil.scrollHeight - fil.scrollTop - fil.clientHeight < 60
    const vus = new Set(elements.map((e) => e.id))
    for (const [k, x] of noeuds)
      if (!vus.has(k)) {
        x.n.remove()
        noeuds.delete(k)
      }
    for (const e of elements) {
      const cle = JSON.stringify(e)
      const deja = noeuds.get(e.id)
      if (deja?.cle === cle) continue
      const n = deja?.n ?? document.createElement('div')
      dessiner(n, e)
      noeuds.set(e.id, { n, cle })
      if (!deja) fil.append(n)
    }
    if (bas) fil.scrollTop = fil.scrollHeight
  }
  const ouvrir = (id: string | null): void => {
    ouvert = id
    noeuds = new Map()
    fil.replaceChildren()
    nom.textContent = liste.find((s) => s.id === id)?.description ?? ''
    vue.classList.toggle('en-sous-agent', id !== null)
    void relire()
  }
  retour.addEventListener('click', () => ouvrir(null))
  const boucles = [setInterval(() => void relire(), RELECTURE), setInterval(dureesVives, 1000)]

  return {
    el,
    ecran,
    poser: (tous, anime) => {
      const l = tous.filter((s) => s.etat === 'travail' || s.etat === 'attente')
      const connus = new Set(liste.map((s) => s.id))
      if (anime && !connus.size && l.length) momentane(el, 'deplie', 180)
      liste = l
      el.hidden = !l.length
      if (ouvert && !tous.some((s) => s.id === ouvert)) ouvrir(null)
      nombre.textContent = `${l.length} sous-agent${l.length > 1 ? 's' : ''} au travail`
      lignes.replaceChildren(
        ...l.map((s) => {
          const b = document.createElement('button')
          b.type = 'button'
          b.className = 'agent-sous-agent'
          const attend = s.etat === 'attente'
          const n = s.commandes ?? 0
          b.title = attend
            ? `Attend la fin de ${n} commande${n > 1 ? 's' : ''} en arrière-plan`
            : 'Au travail'
          b.append(
            attend ? icone('clock', 'var(--gris-clair)', 14) : roue('var(--jaune)'),
            span('type', s.type),
            ...(s.modele ? [span('modele', s.modele)] : []),
            span('agent-resume', s.description),
            ...(attend ? [span('attente', `attend ${n} commande${n > 1 ? 's' : ''}`)] : []),
            span('duree', duree(s))
          )
          poserResume(b, s)
          if (anime && !connus.has(s.id)) momentane(b, 'deplie', 180)
          b.addEventListener('click', () => ouvrir(s.id))
          return b
        })
      )
    },
    resumes: (r) => {
      resumes = r
      lignes.querySelectorAll<HTMLElement>('.agent-sous-agent').forEach((b, i) => {
        if (liste[i]) poserResume(b, liste[i])
      })
    },
    arreter: () => boucles.forEach((b) => clearInterval(b))
  }
}
