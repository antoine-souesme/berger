// La vue agent d'un panneau : la conversation de Claude. Pilotée par l'hôte de Berger,
// ou, pour un Claude Code lancé dans un terminal, par la lecture de son écran et la
// frappe de ses touches ; le terminal reste alors dessous, attaché, et garde sa taille.
import { marked } from 'marked'
import DOMPurify from 'dompurify'
import type { Choix, Element } from '../../shared/conversation'
import {
  ajouterSansDoublon,
  decouperMessage,
  doitAttendre,
  messageAvecFichiers,
  messageArrive,
  messageRepris
} from '../../shared/agent-fichiers'
import { lireChoixVues, vueDe } from '../../shared/vue-panneau'
import { reglagesActuels, surReglages } from './apparence'
import { activite, dureeTour, texteJetons } from '../../shared/activite'
import { lienWeb } from '../../shared/liens'
import { remplirJauges } from './agent-jauges'
import type { Jauges } from '../../shared/jauges'
import type { Demande, Reponse } from '../../shared/hote'
import { boutonsDemande, type EnvoiAgent, type Pilote } from '../../shared/vue-agent-pilote'
import { creerSousAgents, type SousAgents } from './agent-sous-agents'
import { creerFonds, type Fonds } from './agent-fonds'
import { commandeEnTete } from '../../shared/commandes'
import { creerCommandes, type MenuCommandes } from './agent-commandes'
import { rappel } from '../../shared/mentions'
import { nomModele } from '../../shared/ecran-agent'
import { comptesDiff, creerDiff } from './agent-diff'
import { creerRecherche, type RechercheAgent } from './agent-recherche'
import { creerPermissions, creerReprise, creerUsage, type Ecran } from './agent-ecrans'
import { commandeReprise, estCommandePermissions } from '../../shared/reprise'
import { creerJoints, pastilleFichier, type Joints } from './agent-fichiers'
import { derouler } from './agent-deroule'
import { creerTours, type Tours } from './agent-tours'
import { creerEpingle, type Epingle } from './agent-epingle'
import { dureeCommande, sortieCommande, texteReflexion } from '../../shared/tours'
import {
  dessinOutil,
  majGroupeDe,
  marqueFin,
  nettoyerGroupes,
  rangerOutil,
  suivreGroupesActifs
} from './agent-groupes'
import { etat, ouvrirChemins, redessiner } from './etat'
import { icone, momentane } from './icones'
import { COULEUR_AGENT } from '../../shared/libelles'
import { copierSelection, suggestionTerminal } from './terminal'

// Un message envoyé que Claude n'a pas encore pris. Ses fichiers : le journal
// peut les montrer autrement que leurs chemins (`[Image #1]`).
type Attente = {
  texte: string
  chemins: string[]
  // Claude en terminal : gardé ici tant qu'une image envoyée avant n'est pas prise.
  retenu: boolean
  el: HTMLElement
}

type Outil = Extract<Element, { type: 'outil' }>

type Vue = {
  el: HTMLElement
  fil: HTMLElement
  pied: HTMLElement
  saisie: HTMLTextAreaElement
  envoyer: HTMLButtonElement
  entete: HTMLElement
  noeuds: Map<string, HTMLElement>
  elements: Map<string, Element>
  travail: { el: HTMLElement; action: HTMLElement; duree: HTMLElement }
  debutTour: number | null
  attente: boolean // Claude n'attend que ses commandes en arrière-plan
  envoyeA: number | null // le dernier message parti d'ici : le compteur repart de lui
  boucle: ReturnType<typeof setInterval>
  attentes: Attente[]
  joints: Joints
  commandes: MenuCommandes
  recherche: RechercheAgent
  rappel: number // place dans les messages rappelés par ↑
  sousAgents: SousAgents
  fonds: Fonds
  jauges: HTMLElement
  bas: boolean
  jetons: number // écrits par Claude dans ce tour
  suggestion: string | null // le message que Claude propose, grisé dans son champ
  glisse: boolean // la conversation glisse vers le bas
  finGlisse: number
  main: number // le dernier geste d'Antoine sur le fil (molette, touche, clic, recherche)
  haut: number // défilement, rendu quand le panneau est reposé
  derniersSous: string
  derniersFonds: string
  questionVue: string | null // la demande dont la carte s'est levée
  choix: string | null // la carte affichée, refaite seulement si elle change
  ecran: Ecran | null // `/resume`, `/permissions` ou `/usage`, à la place de la conversation
  pilote: Pilote | undefined // undefined tant que rien n'est reçu
  travailleHote: boolean // Claude au travail, d'après le dernier relevé
  suggestionHote: string | null // le message que Claude propose, donné par l'hôte
  bandeau: HTMLElement // à la place du champ : hôte ancien
  bandeauCle: string
  erreurHote: HTMLElement // l'erreur de l'hôte, au-dessus du champ
  tours: Tours
  epingle: Epingle
  travaille: boolean | null // l'état vu par les tours
}

const CLE = 'berger.vue-agent'
const choisies = lireChoixVues(localStorage.getItem(CLE))
const vues = new Map<string, Vue>()
type Brouillon = { texte: string; chemins: string[] }
// Les messages que Claude n'a pas encore pris, gardés au changement d'onglet.
const attentesDe = new Map<string, Attente[]>()
const brouillons = new Map<string, Brouillon>()
// Le défilement des vues fermées (retour sur l'onglet) ; absent : en bas.
const defilements = new Map<string, number>()
const ELEMENTS_MAX = 400
// Claude Code relancé par Berger : la vue reste jusqu'au retour de la session (`tape` : la reprise est tapée, l'ancien Claude est parti).
const relances = new Map<string, { tape: boolean; delai: number }>()
const RETOUR_MAX = 30_000

// Un panneau où Claude Code tourne.
export const peutVueAgent = (adresse: string): boolean => {
  const t = etat().vue.terminaux[adresse]
  return !!t?.vivant && t.programme.nom === 'Claude Code'
}
// Un terminal où tourne Claude Code s'affiche d'abord en terminal ; la bascule montre la vue.
export const enVueAgent = (adresse: string): boolean => {
  const t = etat().vue.terminaux[adresse]
  // Pendant une relance, le shell qui revient un instant ne fait pas quitter la vue.
  if (relances.has(adresse) && t?.vivant) return true
  // L'hôte n'a rien à montrer dans son terminal : sa conversation est ici.
  if (t?.estHote) return true
  return peutVueAgent(adresse) && vueDe(choisies[adresse]) === 'agent'
}

// La vue terminal a été choisie à la main (et non subie : Claude s'est fermé).
export const terminalChoisi = (adresse: string): boolean => choisies[adresse] === 'terminal'

// Le panneau qu'on vient de basculer à la main : sa vue arrive en fondu.
let basculee: string | null = null

export function basculerVueAgent(adresse: string): void {
  // Avec l'hôte, la vue terminal est le vrai Claude Code, sur la même conversation.
  if (etat().vue.terminaux[adresse]?.estHote) return void versTerminal(adresse)
  choisies[adresse] = enVueAgent(adresse) ? 'terminal' : 'agent'
  localStorage.setItem(CLE, JSON.stringify(choisies))
  basculee = adresse
  redessiner()
}

// Les réglages de la vue s'appliquent à chaud.
surReglages(() => {
  for (const v of vues.values()) majAnimations(v)
  redessiner()
})

const el = (balise: string, classe = '', texte = ''): HTMLElement => {
  const e = document.createElement(balise)
  if (classe) e.className = classe
  if (texte) e.textContent = texte
  return e
}

function bouton(nom: string, titre: string, classe: string, faire: () => void): HTMLButtonElement {
  const b = document.createElement('button')
  b.type = 'button'
  b.className = classe
  b.title = titre
  b.setAttribute('aria-label', titre)
  b.append(icone(nom, 'currentColor', 14))
  b.addEventListener('click', faire)
  return b
}

// La bascule du bandeau : deux icônes, le terminal et la conversation. Avec l'hôte,
// l'icône terminal ouvre la conversation dans le vrai Claude Code, au repos seulement.
export function basculeVue(adresse: string): HTMLElement {
  const actif = enVueAgent(adresse)
  const t = etat().vue.terminaux[adresse]
  const hote = !!t?.estHote
  const g = el('span', 'bascule-vue')
  for (const [nom, titre, choisi] of [
    ['terminal', hote ? 'Ouvrir dans le terminal' : 'Vue terminal', !actif],
    ['message-square', 'Vue agent', actif]
  ] as const) {
    const b = bouton(nom, titre, choisi ? 'actif' : '', () => {
      if (!choisi) basculerVueAgent(adresse)
    })
    b.setAttribute('aria-pressed', String(choisi))
    if (hote && nom === 'terminal') {
      b.disabled =
        t.agent === 'travail' || t.agent === 'attente' || versTerminalEnCours.has(adresse)
      if (b.disabled) b.title = 'Ouvrir dans le terminal (Claude doit être au repos)'
      b.setAttribute('aria-label', b.title)
    }
    g.append(b)
  }
  return g
}

// « Ouvrir dans le terminal » : l'hôte s'arrête, le vrai Claude Code reprend la même
// conversation dans le terminal, que le panneau montre.
const versTerminalEnCours = new Set<string>()
async function versTerminal(adresse: string): Promise<void> {
  if (versTerminalEnCours.has(adresse)) return
  versTerminalEnCours.add(adresse)
  redessiner()
  const r = await window.berger.demander<{ erreur?: string }>('berger:agent-vers-terminal', {
    adresse
  })
  versTerminalEnCours.delete(adresse)
  if (r.erreur) {
    const v = vues.get(adresse)
    if (v) montrerErreur(v, r.erreur)
  } else {
    choisies[adresse] = 'terminal'
    localStorage.setItem(CLE, JSON.stringify(choisies))
    basculee = adresse
  }
  redessiner()
}

// Le bouton de copie d'un bloc de code ; hors du bloc, qui défile.
function poserCopie(pre: HTMLElement): void {
  const boite = el('div', 'agent-code')
  pre.replaceWith(boite)
  const b = bouton('copy', 'Copier le code', 'agent-icone', () => {
    void navigator.clipboard.writeText((pre.textContent ?? '').replace(/\n$/, '')).then(() => {
      b.replaceChildren(icone('check', 'var(--vert)', 14))
      setTimeout(() => b.replaceChildren(icone('copy', 'currentColor', 14)), 1500)
    })
  })
  boite.append(pre, b)
}

// Un message d'Antoine ; la commande qui l'ouvre est en surbrillance.
function remplirMoi(n: HTMLElement, texte: string, commande: string | null): void {
  n.className = 'agent-moi'
  if (!commande || !texte.startsWith(commande)) {
    // Les fichiers joints en vignettes au-dessus, les autres chemins dans le texte.
    const { fichiers, morceaux } = decouperMessage(texte)
    n.replaceChildren()
    if (fichiers.length) {
      const liste = el('div', 'agent-moi-fichiers')
      const suite = morceaux.some((m) => typeof m !== 'string' || m.trim())
      liste.classList.toggle('avec-texte', suite)
      liste.append(...fichiers.map((c) => pastilleFichier(c)))
      n.append(liste)
    }
    for (const m of morceaux) {
      if (typeof m === 'string') n.append(m)
      else {
        const lien = el('button', 'agent-moi-chemin', m.chemin.slice(m.chemin.lastIndexOf('/') + 1))
        lien.title = m.chemin
        lien.addEventListener('click', () => ouvrirChemins([m.chemin]))
        n.append(lien)
      }
    }
    return
  }
  n.classList.add('lance')
  n.classList.toggle('bash', commande === '!')
  n.replaceChildren(el('span', 'agent-commande', commande), texte.slice(commande.length))
}

function remplir(n: HTMLElement, e: Element): void {
  if (e.type === 'moi') {
    remplirMoi(n, e.texte, e.commande)
    // Le menu du modèle ou de l'effort passe par ces commandes : du bruit ici.
    n.hidden = e.texte === '/model' || e.texte === '/effort'
    for (let i = 0; i < e.images && !e.texte.includes('[Image'); i++)
      n.append(icone('image', 'var(--gris-clair)'))
  } else if (e.type === 'texte') {
    n.className = 'agent-texte apercu-markdown'
    n.innerHTML = DOMPurify.sanitize(marked.parse(e.texte, { async: false, gfm: true }), {
      FORBID_TAGS: ['img', 'style', 'form', 'input', 'button'],
      FORBID_ATTR: ['style', 'class', 'id']
    })
    for (const pre of n.querySelectorAll('pre')) poserCopie(pre)
  } else if (e.type === 'note') {
    n.className = 'agent-note'
    n.textContent = e.texte
  } else if (e.type === 'reflexion') {
    remplirReflexion(n, e)
  } else {
    remplirOutil(n, e)
  }
}

// « A réfléchi 8 s » ; le texte de la réflexion se déplie, quand le journal l'a.
function remplirReflexion(n: HTMLElement, e: Extract<Element, { type: 'reflexion' }>): void {
  if (n.dataset['rempli']) return
  n.dataset['rempli'] = '1'
  n.className = 'agent-reflexion'
  const ligne = [icone('ampoule', 'var(--gris-clair)'), el('span', '', texteReflexion(e.duree))]
  if (!e.texte) {
    const seule = el('div', 'agent-reflexion-ligne')
    seule.append(...ligne)
    return void n.replaceChildren(seule)
  }
  const d = document.createElement('details')
  const s = document.createElement('summary')
  const chevron = icone('chevron-right', 'currentColor', 12)
  chevron.classList.add('chevron')
  s.append(...ligne, chevron)
  d.append(s, el('div', 'agent-reflexion-texte', e.texte))
  n.replaceChildren(d)
}

// Une commande échouée : son code et sa durée dans la ligne, sa sortie avec
// ses lignes réussies et ratées en couleur. Elle reste fermée : la croix rouge suffit.
function montrerEchec(n: HTMLElement, d: HTMLDetailsElement, e: Outil): void {
  if (n.dataset['echec']) return
  n.dataset['echec'] = '1'
  const sortie = sortieCommande(e.resultat ?? '')
  const infos = [
    sortie.code !== null ? `code ${sortie.code}` : null,
    e.moment && e.fin ? dureeCommande(e.fin - e.moment) : null
  ].filter(Boolean)
  if (infos.length)
    n.querySelector('.agent-fin')?.before(el('span', 'agent-sortie-infos', infos.join(' · ')))
  const pre = el('pre', 'agent-resultat sortie-echec')
  pre.append(
    ...sortie.lignes.map((l) => el('span', l.sorte ? `ligne-${l.sorte}` : '', `${l.texte}\n`))
  )
  d.append(pre)
}

// Un outil déjà dessiné n'est pas refait : sinon ses animations repartiraient.
function remplirOutil(n: HTMLElement, e: Outil): void {
  const deja = n.querySelector<HTMLElement>('.agent-fin')
  if (!deja) {
    const dessin = dessinOutil(e.nom)
    n.className = 'agent-outil'
    n.dataset['icone'] = dessin
    const d = document.createElement('details')
    // Le diff d'une modification s'ouvre au clic.
    d.open = !!e.parMoi
    const s = document.createElement('summary')
    s.title = e.nom
    const fin = el('span', 'agent-fin')
    fin.append(marqueFin(e))
    const resume = el('span', 'agent-resume', e.resume || e.nom)
    if (e.fichier) {
      const chemin = e.fichier
      const nom = el('span', 'agent-fichier', chemin.slice(chemin.lastIndexOf('/') + 1))
      nom.title = `Ouvrir ${chemin}`
      nom.addEventListener('click', (ev) => {
        // Sans déplier l'outil ; une sélection à la souris n'ouvre rien.
        ev.preventDefault()
        if (getSelection()?.isCollapsed !== false) ouvrirChemins([chemin])
      })
      resume.replaceChildren(nom)
    }
    s.append(
      icone(dessin, 'var(--gris-clair)'),
      resume,
      ...(e.diff ? [comptesDiff(e.diff)] : []),
      fin
    )
    d.append(s)
    if (e.diff) {
      d.append(creerDiff(e.diff, e.fichier))
      n.dataset['diff'] = JSON.stringify(e.diff)
    } else if (e.detail) d.append(el('pre', '', e.detail))
    n.replaceChildren(d)
  } else if (n.classList.contains('en-cours') && e.resultat !== null) {
    deja.replaceChildren(marqueFin(e))
    momentane(n, e.erreur ? 'vient-d-echouer' : 'vient-de-finir', 250)
  }
  // La modification est faite : elle prend sa place et ses numéros.
  if (deja && e.diff && n.dataset['diff'] !== JSON.stringify(e.diff)) {
    n.dataset['diff'] = JSON.stringify(e.diff)
    const neuf = creerDiff(e.diff, e.fichier)
    n.querySelector('.agent-diff')?.replaceWith(neuf)
    const comptes = n.querySelector('.agent-comptes-diff')
    comptes?.replaceWith(comptesDiff(e.diff))
  }
  n.classList.toggle('en-cours', e.resultat === null)
  const d = n.querySelector('details')!
  if (e.erreur && e.nom === 'Bash' && e.resultat && !d.querySelector('.agent-resultat'))
    return montrerEchec(n, d, e)
  // Sous une modification, seul un échec a quelque chose à dire.
  if (e.resultat && (!e.diff || e.erreur) && !d.querySelector('.agent-resultat'))
    d.append(el('pre', `agent-resultat ${e.erreur ? 'erreur' : 'resultat'}`, e.resultat))
}

// Comme dans le terminal : le texte sélectionné à la souris est copié quand le
// bouton est relâché. Pas dans le champ, où l'on sélectionne pour remplacer.
function brancherCopie(racine: HTMLElement, saisie: HTMLTextAreaElement): void {
  racine.addEventListener('mousedown', (ev) => {
    if (ev.button !== 0 || ev.target === saisie) return
    const { clientX, clientY } = ev
    window.addEventListener(
      'mouseup',
      (f) =>
        setTimeout(() => {
          // Un simple clic ne recopie pas une sélection restée là.
          const tire = Math.hypot(f.clientX - clientX, f.clientY - clientY) > 3
          if (!tire && f.detail < 2 && !f.shiftKey) return
          const s = getSelection()
          if (!s || s.isCollapsed || !racine.contains(s.anchorNode)) return
          const texte = s.toString()
          if (texte.trim()) copierSelection(texte)
        }),
      { once: true, capture: true }
    )
  })
}

// Un nouvel élément arrivé sous les yeux d'Antoine. Une réponse de Claude se
// déroule mot à mot.
function animerArrivee(v: Vue, n: HTMLElement): void {
  if (n.classList.contains('agent-texte') && !v.el.classList.contains('sans-animations'))
    derouler(n, () => descendre(v))
  else momentane(n, 'arrive', 180)
  const diff = n.querySelector<HTMLElement>('.agent-diff')
  if (diff) momentane(diff, 'revele', 400)
}

function descendre(v: Vue): void {
  if (!v.bas) return
  // Une glissade en cours va jusqu'au nouveau bas, sans à-coup.
  if (v.glisse) v.fil.scrollTo({ top: v.fil.scrollHeight, behavior: 'smooth' })
  else v.fil.scrollTop = v.fil.scrollHeight
}

// Du nouveau en bas : la conversation y glisse au lieu d'y sauter. Pendant la
// glissade, le fil n'est pas encore en bas : il continue pourtant de le suivre.
function glisser(v: Vue): void {
  if (!v.bas) return
  if (v.el.classList.contains('sans-animations')) return descendre(v)
  v.glisse = true
  v.fil.scrollTo({ top: v.fil.scrollHeight, behavior: 'smooth' })
  clearTimeout(v.finGlisse)
  v.finGlisse = window.setTimeout(() => (v.glisse = false), 700)
}

function recevoir(v: Vue, adresse: string, m: EnvoiAgent): void {
  // Pendant une relance, rien n'est montré tant que la reprise n'est pas tapée
  // (l'ancien Claude, un instant sans session, ne la termine pas) ; ensuite, la
  // session absente n'efface rien : elle revient, et termine la relance.
  const relance = relances.get(adresse)
  if (relance && (!relance.tape || !m.session)) return
  if (relance) finirRelance(v, adresse)
  const pilotait = v.pilote
  v.pilote = m.pilote
  v.el.dataset['pilote'] = m.pilote ?? 'shell'
  v.el.dataset['branche'] = m.versionHote ? 'oui' : 'non'
  v.travailleHote = m.travaille
  v.suggestionHote = m.suggestion
  v.el.classList.toggle('lecture-seule', m.pilote === 'lecture')
  majBandeau(v, adresse, m)
  // L'erreur de l'hôte reste au-dessus du champ tant qu'il la donne.
  v.erreurHote.textContent = m.pilote === 'hote' ? (m.erreur ?? '') : ''
  v.erreurHote.hidden = !v.erreurHote.textContent
  if (pilotait !== m.pilote) redessiner()
  v.jetons = m.jetons ?? 0
  if (v.attente !== !!m.attente) {
    v.attente = !!m.attente
    majTravail(v, adresse)
  }
  if (m.remise || JSON.stringify(m.sousAgents) !== v.derniersSous) {
    v.derniersSous = JSON.stringify(m.sousAgents)
    v.sousAgents.poser(m.sousAgents, !m.remise)
  }
  const fonds = m.fonds ?? []
  if (m.remise || JSON.stringify(fonds) !== v.derniersFonds) {
    v.derniersFonds = JSON.stringify(fonds)
    v.fonds.poser(fonds, !m.remise)
  }
  remplirJauges(
    v.jauges,
    m.jauges,
    m.mode,
    m.pilote !== 'hote' && m.pilote !== 'terminal'
      ? null
      : (quoi, valeur) => {
          v.jauges.classList.add('en-attente')
          void window.berger
            .demander<{ erreur?: string }>('berger:agent-regler', { adresse, quoi, valeur })
            .then((r) => {
              v.jauges.classList.remove('en-attente')
              if (r.erreur) montrerErreur(v, r.erreur)
            })
        },
    m.miseAJour ?? null,
    () => void relancer(v, adresse),
    m.artefact ?? null
  )
  majEntete(v.entete, m.session ? m.jauges : null)
  if (m.remise) {
    v.noeuds.clear()
    v.elements.clear()
    // Une erreur tout juste montrée (relance manquée) reste jusqu'à son effacement.
    const erreurs = [...v.fil.querySelectorAll(':scope > .agent-note.erreur')]
    v.fil.replaceChildren(v.epingle.el, v.entete, ...v.attentes.map((a) => a.el), ...erreurs)
    if (!m.session)
      v.fil.prepend(
        el(
          'div',
          'agent-note',
          m.pilote === 'hote' ? 'Nouvelle conversation' : 'Session de Claude Code introuvable'
        )
      )
  }
  // À la reprise, seuls les derniers messages peuvent être ceux qui attendent.
  const recents = new Set(
    m.remise && v.attentes.length
      ? m.elements.filter((e) => e.type === 'moi').slice(-v.attentes.length)
      : m.elements
  )
  let arrives = false
  for (const e of m.elements) {
    let n = v.noeuds.get(e.id)
    let neuf = false
    if (!n) {
      // Le message envoyé d'ici est arrivé : sa bulle d'attente devient le
      // message, sans disparaître ni réapparaître.
      const i =
        e.type === 'moi' && recents.has(e)
          ? v.attentes.findIndex((a) => messageArrive(a, e.texte, e.images))
          : -1
      const bulle = i >= 0 ? v.attentes.splice(i, 1)[0].el : null
      neuf = !bulle
      n = bulle ?? document.createElement('div')
      n.dataset['id'] = e.id
      v.noeuds.set(e.id, n)
      const premiere = v.attentes[0]?.el
      if (premiere) v.fil.insertBefore(n, premiere)
      else if (!bulle) v.fil.append(n)
    }
    remplir(n, e)
    v.elements.set(e.id, e)
    if (e.type === 'outil') {
      if (neuf) rangerOutil(n, e, v.elements)
      else majGroupeDe(n, v.elements)
    }
    if (neuf && !m.remise) {
      animerArrivee(v, n)
      arrives = true
    }
  }
  majTravail(v, adresse)
  for (const [id, n] of v.noeuds) {
    if (v.noeuds.size <= ELEMENTS_MAX) break
    v.noeuds.delete(id)
    v.elements.delete(id)
    n.remove()
  }
  nettoyerGroupes(v.fil, v.elements)
  majTours(v, adresse)
  if (m.pilote === 'terminal') {
    // Claude en terminal : le choix lu à son écran, répondu par ses touches.
    const carte = m.bloque ? JSON.stringify(m.choix) : null
    if (carte !== v.choix) {
      v.choix = carte
      const nouvelle = m.bloque ? carteChoix(v, adresse, m.choix) : null
      // La même question, une case cochée : la carte ne se relève pas.
      const meme = !!m.choix && v.questionVue === m.choix.texte
      v.questionVue = m.choix?.texte ?? null
      v.pied.replaceChildren(...(nouvelle ? [nouvelle] : []))
      if (nouvelle && !m.remise && !meme) momentane(nouvelle, 'se-leve', 1200)
    }
  } else {
    const carte = m.demande ? JSON.stringify(m.demande) : null
    if (carte !== v.choix) {
      v.choix = carte
      const nouvelle = m.demande ? carteDemande(v, adresse, m.demande) : null
      // La même demande revue (Berger rebranché) : la carte ne se relève pas.
      const meme = !!m.demande && v.questionVue === m.demande.id
      v.questionVue = m.demande?.id ?? null
      v.pied.replaceChildren(...(nouvelle ? [nouvelle] : []))
      if (nouvelle && !m.remise && !meme) momentane(nouvelle, 'se-leve', 1200)
    }
  }
  // Retour sur l'onglet : la conversation revient où elle était.
  const haut = defilements.get(adresse)
  if (m.remise && haut !== undefined) {
    defilements.delete(adresse)
    v.bas = false
    v.haut = haut
    v.fil.scrollTop = haut
  }
  if (arrives) glisser(v)
  else descendre(v)
  if (m.remise || m.elements.length) v.recherche.relire()
}

// La carte d'un choix lu à l'écran d'un Claude en terminal (autorisation, question) :
// chaque bouton y tape sa touche, après relecture de l'écran.
function carteChoix(v: Vue, adresse: string, choix: Choix | null): HTMLElement {
  const c = el('div', 'agent-choix')
  const ouvrirTerminal = (): void => {
    if (enVueAgent(adresse)) basculerVueAgent(adresse)
  }
  if (!choix) {
    c.append(
      el('span', '', 'Claude t’attend dans le terminal'),
      bouton('terminal', 'Vue terminal', 'agent-icone', ouvrirTerminal)
    )
    return c
  }
  // Une question de Claude commence par son étiquette (« ☐ Couleur ») : elle
  // devient une pastille, et la question s'écrit dans la police de la vue.
  // Le reste (une autorisation, sa commande) garde la police de code.
  const tete = /^\s*[☐☒□■✔✓]\s+(.+)\n+/.exec(choix.texte)
  if (tete) {
    c.classList.add('question')
    c.append(
      el('span', 'agent-choix-etiquette', tete[1].trim()),
      el('div', 'agent-choix-question', choix.texte.slice(tete[0].length).trim())
    )
  } else c.append(el('pre', '', choix.texte))
  const suite: Choix['options'] = choix.cases ? [{ touche: 'right', libelle: 'Suivant' }] : []
  for (const o of [...choix.options, ...suite]) {
    const b = el('button', 'agent-option') as HTMLButtonElement
    b.type = 'button'
    if (o.coche !== undefined) {
      b.setAttribute('role', 'checkbox')
      b.setAttribute('aria-checked', String(o.coche))
      const boite = el('span', 'agent-case')
      if (o.coche) boite.append(icone('check', 'currentColor', 12))
      b.append(boite)
    }
    if (o.touche === 'right') b.classList.add('suite')
    // Sans numéros à l'écran, le chiffre ne se tape pas.
    else if (choix.curseur === undefined) b.append(el('kbd', '', o.touche))
    const discuter = /^chat about this$/i.test(o.libelle)
    const libelle = o.libre ? 'Écrire une réponse…' : discuter ? 'En parler d’abord' : o.libelle
    const textes = el('span', 'agent-option-textes')
    textes.append(el('span', '', libelle))
    if (o.detail) textes.append(el('span', 'agent-option-detail', o.detail))
    b.append(textes)
    const repondre = async (texte?: string): Promise<boolean> => {
      for (const x of c.querySelectorAll('button')) x.disabled = true
      const r = await window.berger.demander<{ erreur?: string }>('berger:agent-choisir', {
        adresse,
        choix,
        touche: o.touche,
        texte
      })
      if (r.erreur) {
        for (const x of c.querySelectorAll('button')) x.disabled = false
        montrerErreur(v, r.erreur)
      } else
        setTimeout(() => c.querySelectorAll('button').forEach((x) => (x.disabled = false)), 3000)
      return !r.erreur
    }
    b.addEventListener('click', async () => {
      // La réponse libre s'écrit dans la carte.
      if (o.libre) return void b.replaceWith(champLibre(repondre, undefined, false, true))
      const fait = await repondre()
      // « En parler d'abord » : Claude attend un message, il s'écrit dans le champ.
      if (fait && discuter) v.saisie.focus()
      else if (fait && /tell claude/i.test(o.libelle)) ouvrirTerminal()
    })
    c.append(b)
  }
  return c
}

// La carte d'une demande de l'hôte : autorisation, question ou fin de plan. Elle
// répond une seule fois ; une erreur la rend de nouveau utilisable.
function carteDemande(v: Vue, adresse: string, d: Demande): HTMLElement {
  const c = el('div', 'agent-choix')
  const boutons = (): HTMLButtonElement[] => [...c.querySelectorAll('button')]
  const repondre = async (reponse: Reponse): Promise<boolean> => {
    for (const x of boutons()) x.disabled = true
    const r = await window.berger.demander<{ erreur?: string }>('berger:agent-repondre', {
      adresse,
      id: d.id,
      reponse
    })
    if (r.erreur) {
      for (const x of boutons()) x.disabled = false
      montrerErreur(v, r.erreur)
    }
    return !r.erreur
  }
  const option = (libelle: string, detail?: string): HTMLButtonElement => {
    const b = el('button', 'agent-option') as HTMLButtonElement
    b.type = 'button'
    const textes = el('span', 'agent-option-textes')
    textes.append(el('span', '', libelle))
    if (detail) textes.append(el('span', 'agent-option-detail', detail))
    b.append(textes)
    return b
  }
  if (d.genre === 'question') return carteQuestions(c, d, repondre, option)
  if (d.genre === 'permission') {
    c.append(el('span', 'agent-choix-etiquette', d.outil))
    c.append(el('pre', '', d.detail || d.resume))
  } else {
    c.classList.add('plan')
    c.append(el('span', 'agent-choix-etiquette', 'Plan'))
    const plan = el('div')
    remplir(plan, { type: 'texte', id: `plan-${d.id}`, texte: d.plan } as Element)
    plan.classList.add('agent-plan')
    c.append(plan)
  }
  for (const b of boutonsDemande(d)) {
    const n = option(b.libelle)
    n.addEventListener('click', () => {
      if (b.reponse) return void repondre(b.reponse)
      // Un mot pour Claude, écrit dans la carte (vide : sans mot).
      n.replaceWith(
        champLibre(
          (mot) =>
            repondre(
              d.genre === 'permission'
                ? { genre: 'permission', choix: 'non', ...(mot ? { mot } : {}) }
                : { genre: 'plan', choix: 'continuer', ...(mot ? { mot } : {}) }
            ),
          d.genre === 'permission'
            ? 'Ce que Claude doit faire à la place, puis ↵'
            : 'Ce qu’il faut revoir, puis ↵',
          true
        )
      )
    })
    c.append(n)
  }
  return c
}

// Une ou plusieurs questions : un choix par question (ou des cases), « Autre » avec
// un champ libre, puis « Répondre » quand chaque question a sa réponse.
function carteQuestions(
  c: HTMLElement,
  d: Extract<Demande, { genre: 'question' }>,
  repondre: (r: Reponse) => Promise<boolean>,
  option: (libelle: string, detail?: string) => HTMLButtonElement
): HTMLElement {
  c.classList.add('question')
  const choisis = d.questions.map(() => new Set<string>())
  const libres = d.questions.map(() => '')
  const envoi = option('Répondre')
  envoi.classList.add('suite')
  const reponses = (): Record<string, string> | null => {
    const r: Record<string, string> = {}
    for (const [i, q] of d.questions.entries()) {
      const tout = [...choisis[i], ...(libres[i].trim() ? [libres[i].trim()] : [])]
      if (!tout.length) return null
      r[q.question] = tout.join(', ')
    }
    return r
  }
  const maj = (): void => {
    envoi.disabled = !reponses()
  }
  for (const [i, q] of d.questions.entries()) {
    if (q.entete) c.append(el('span', 'agent-choix-etiquette', q.entete))
    c.append(el('div', 'agent-choix-question', q.question))
    const cases: HTMLButtonElement[] = []
    const cocher = (b: HTMLButtonElement, oui: boolean): void => {
      b.setAttribute('aria-checked', String(oui))
      b.querySelector('.agent-case')!.replaceChildren(
        ...(oui ? [icone('check', 'currentColor', 12)] : [])
      )
    }
    for (const o of q.options) {
      const b = option(o.libelle, o.detail)
      b.setAttribute('role', q.plusieurs ? 'checkbox' : 'radio')
      b.prepend(el('span', 'agent-case'))
      cocher(b, false)
      b.addEventListener('click', () => {
        const oui = !choisis[i].has(o.libelle)
        if (!q.plusieurs) {
          choisis[i].clear()
          libres[i] = ''
          for (const x of cases) cocher(x, false)
          autre.value = ''
        }
        if (oui) choisis[i].add(o.libelle)
        else choisis[i].delete(o.libelle)
        cocher(b, oui)
        maj()
      })
      cases.push(b)
      c.append(b)
    }
    const autre = document.createElement('textarea')
    autre.className = 'agent-option-libre'
    autre.rows = 1
    autre.placeholder = 'Autre réponse…'
    autre.setAttribute('aria-label', `Autre réponse : ${q.question}`)
    autre.addEventListener('input', () => {
      libres[i] = autre.value
      if (!q.plusieurs && autre.value.trim()) {
        choisis[i].clear()
        for (const x of cases) cocher(x, false)
      }
      autre.style.height = 'auto'
      autre.style.height = `${autre.scrollHeight}px`
      maj()
    })
    autre.addEventListener('keydown', (ev) => {
      if (ev.key !== 'Enter' || ev.shiftKey || ev.isComposing) return
      ev.preventDefault()
      if (!envoi.disabled) envoi.click()
    })
    c.append(autre)
  }
  envoi.addEventListener('click', () => {
    const r = reponses()
    if (r) void repondre({ genre: 'question', reponses: r })
  })
  maj()
  c.append(envoi)
  return c
}

// Un mot écrit dans la carte : ↵ l'envoie (vide permis si `vide`). `uneLigne` : le champ
// de Claude en terminal tient sur une ligne, un retour à la ligne l'enverrait trop tôt.
function champLibre(
  repondre: (texte: string) => Promise<boolean>,
  invite = 'Ta réponse, puis ↵',
  vide = false,
  uneLigne = false
): HTMLElement {
  const champ = document.createElement('textarea')
  champ.className = 'agent-option-libre'
  champ.rows = 1
  champ.placeholder = invite
  champ.setAttribute('aria-label', invite)
  champ.addEventListener('input', () => {
    champ.style.height = 'auto'
    champ.style.height = `${champ.scrollHeight}px`
  })
  champ.addEventListener('keydown', async (ev) => {
    if (ev.key !== 'Enter' || ev.shiftKey || ev.isComposing) return
    ev.preventDefault()
    const texte = (uneLigne ? champ.value.replace(/\s*\n\s*/g, ' ') : champ.value).trim()
    if (!texte && !vide) return
    champ.disabled = true
    if (!(await repondre(texte))) champ.disabled = false
  })
  requestAnimationFrame(() => champ.focus())
  return champ
}

// En tête du fil, comme au lancement de Claude Code : version, modèle et
// effort, dossier. Défile avec la conversation.
function creerEntete(): HTMLElement {
  const e = el('div', 'agent-entete')
  e.hidden = true
  const lignes = el('div', 'agent-entete-lignes')
  lignes.append(el('div', 'agent-entete-titre'), el('div'), el('div'))
  e.append(icone('bot', COULEUR_AGENT, 30), lignes)
  return e
}

function majEntete(e: HTMLElement, j: Jauges | null): void {
  e.hidden = !j?.modele && !j?.dossier
  const [titre, modele, dossier] = [...e.querySelector('.agent-entete-lignes')!.children]
  titre.replaceChildren('Claude Code', ...(j?.version ? [el('span', '', ` v${j.version}`)] : []))
  modele.textContent = [j?.modele && nomModele(j.modele), j?.effort && `effort ${j.effort}`]
    .filter(Boolean)
    .join(' · ')
  dossier.textContent = j?.dossier ?? ''
}

function montrerErreur(v: Vue, texte: string): void {
  const n = el('div', 'agent-note erreur', texte)
  v.fil.append(n)
  v.bas = true
  descendre(v)
  setTimeout(() => n.remove(), 8000)
}

// Relance Claude sur la même conversation (une mise à jour est prise) : par l'hôte, ou,
// pour un Claude en terminal, par `/exit` puis la reprise tapée dans son shell.
export async function relancer(v: Vue, adresse: string): Promise<void> {
  if (relances.has(adresse)) return
  const suivi = { tape: false, delai: 0 }
  // La suggestion grisée dans le champ du Claude en terminal n'est pas un brouillon.
  const suggestion = v.pilote === 'terminal' ? v.suggestion : null
  relances.set(adresse, suivi)
  v.el.classList.add('relance')
  majTravail(v, adresse)
  const r = await window.berger.demander<{ erreur?: string }>('berger:agent-relancer', {
    adresse,
    suggestion
  })
  const ici = vues.get(adresse) ?? v
  if (relances.get(adresse) !== suivi) return
  // Les relevés ignorés pendant l'attente sont redemandés en entier.
  const relire = (): void => {
    if (vues.get(adresse) === ici) window.berger.envoyer('berger:agent-suivre', { adresse })
  }
  if (r.erreur) {
    finirRelance(ici, adresse)
    relire()
    return montrerErreur(ici, r.erreur)
  }
  suivi.tape = true
  relire()
  suivi.delai = window.setTimeout(() => {
    if (relances.get(adresse) !== suivi) return
    const la = vues.get(adresse) ?? ici
    finirRelance(la, adresse)
    montrerErreur(la, 'Claude n’est pas revenu : regarde le terminal.')
  }, RETOUR_MAX)
}

function finirRelance(v: Vue, adresse: string): void {
  clearTimeout(relances.get(adresse)?.delai)
  relances.delete(adresse)
  v.el.classList.remove('relance')
  majTravail(v, adresse)
  redessiner()
}

async function envoyerMessage(v: Vue, adresse: string, force = false): Promise<void> {
  const texte = v.saisie.value.trim()
  const chemins = v.joints.chemins()
  if (!texte && !chemins.length) return
  // Berger relance Claude sur la même conversation, sur tous les comptes.
  if (!chemins.length && (texte === '/restart' || texte === '/update')) {
    v.saisie.value = ''
    v.commandes.maj()
    return relancer(v, adresse)
  }
  // Une conversation neuve : la vue repart de zéro quand la session change. Un Claude
  // en terminal reçoit `/clear` comme un message.
  if (!chemins.length && texte === '/clear' && v.pilote === 'hote') {
    v.saisie.value = ''
    v.commandes.maj()
    const r = await window.berger.demander<{ erreur?: string }>('berger:agent-nouvelle', {
      adresse
    })
    if (r.erreur) {
      poserBrouillon(v, { texte, chemins: [] })
      montrerErreur(v, r.erreur)
    }
    return
  }
  // Ces trois-là ouvrent chez Claude un écran plein : la vue ouvre le sien. Avec l'hôte,
  // les limites sont dans les jauges : `/usage` n'a pas d'écran.
  const reprise = chemins.length ? null : commandeReprise(texte)
  const usage = !chemins.length && texte === '/usage' && v.pilote === 'terminal'
  if (reprise || usage || (!chemins.length && estCommandePermissions(texte))) {
    v.saisie.value = ''
    v.commandes.maj()
    return ouvrirEcran(
      v,
      adresse,
      reprise ? { reprise: reprise.cherche } : usage ? 'usage' : 'permissions'
    )
  }
  v.saisie.value = ''
  v.joints.poser([])
  v.commandes.maj()
  // Avec l'hôte, le message part tout de suite, même pendant le travail : Claude le
  // prend au prochain arrêt entre deux outils. Claude en terminal : un message qui suit
  // une image pas encore prise attend ici (sa file la doublerait).
  const attente: Attente = {
    texte,
    chemins,
    retenu: v.pilote === 'terminal' && !force && doitAttendre(v.attentes),
    el: el('div')
  }
  const montre = messageAvecFichiers(texte, chemins)
  remplirMoi(attente.el, montre, commandeEnTete(montre, v.commandes.noms()))
  attente.el.classList.add('en-attente')
  v.attentes.push(attente)
  v.fil.append(attente.el)
  animerArrivee(v, attente.el)
  v.bas = true
  descendre(v)
  if (!attente.retenu) await partir(adresse, attente)
}

function fermerEcran(v: Vue): void {
  if (!v.ecran) return
  const avait = v.ecran.el.contains(document.activeElement)
  v.ecran.el.remove()
  v.ecran = null
  v.el.classList.remove('en-ecran')
  if (avait) v.saisie.focus()
}

function ouvrirEcran(
  v: Vue,
  adresse: string,
  quoi: 'permissions' | 'usage' | { reprise: string }
): void {
  fermerEcran(v)
  const fermer = (): void => fermerEcran(v)
  const ecran =
    quoi === 'permissions'
      ? creerPermissions(adresse, fermer)
      : quoi === 'usage'
        ? creerUsage(adresse, v.suggestion, fermer)
        : creerReprise(adresse, quoi.reprise, fermer, async (id) => {
            const r = await window.berger.demander<{ erreur?: string }>(
              'berger:agent-changer-conversation',
              { adresse, id, suggestion: v.pilote === 'terminal' ? v.suggestion : null }
            )
            if (r.erreur) return r.erreur
            // La conversation affichée repart de zéro quand la session change.
            fermer()
            return null
          })
  v.ecran = ecran
  v.fil.after(ecran.el)
  v.el.classList.add('en-ecran')
  ecran.focus()
}

// Les messages retenus partent, dans l'ordre, dès qu'aucune image envoyée avant
// eux n'attend plus. Claude au repos : plus rien à doubler, tout part.
// La vue n'est plus affichée : ses messages retenus partent quand même.
function envoyerRetenus(adresse: string): void {
  if (vues.get(adresse)?.el.classList.contains('reprend')) return
  const attentes = attentesDe.get(adresse) ?? []
  const travaille = etat().vue.terminaux[adresse]?.agent === 'travail'
  for (const [i, a] of attentes.entries()) {
    if (!a.retenu) continue
    if (travaille && doitAttendre(attentes.slice(0, i))) return
    a.retenu = false
    void partir(adresse, a)
  }
}

// Une vue qui n'est plus à l'écran ne relève plus l'état : on veille à sa place
// tant qu'il lui reste des messages retenus.
const veilles = new Map<string, number>()
function veillerRetenus(adresse: string): void {
  if (veilles.has(adresse)) return
  const arreter = (): void => {
    clearInterval(veilles.get(adresse))
    veilles.delete(adresse)
  }
  veilles.set(
    adresse,
    window.setInterval(() => {
      if (vues.has(adresse) || !attentesDe.get(adresse)?.some((a) => a.retenu)) return arreter()
      envoyerRetenus(adresse)
    }, 1000)
  )
}

async function partir(adresse: string, attente: Attente): Promise<void> {
  const { texte, chemins } = attente
  const r = await window.berger.demander<{ erreur?: string }>('berger:agent-envoyer', {
    adresse,
    texte: messageAvecFichiers(texte, chemins)
  })
  // Le compteur montre le temps depuis ce message, même si Claude travaillait déjà.
  const v = vues.get(adresse)
  if (!r.erreur && v) {
    v.debutTour = null
    v.envoyeA = Date.now()
    majTravail(v, adresse)
  }
  if (r.erreur) {
    const attentes = attentesDe.get(adresse) ?? []
    const i = attentes.indexOf(attente)
    if (i >= 0) attentes.splice(i, 1)
    attente.el.remove()
    // La vue a pu être fermée ou refaite entre-temps.
    const ici = vues.get(adresse)
    const rendre = (b: Brouillon): Brouillon => ({
      texte: [texte, b.texte].filter(Boolean).join('\n'),
      chemins: ajouterSansDoublon(chemins, b.chemins)
    })
    if (!ici) {
      brouillons.set(adresse, rendre(brouillons.get(adresse) ?? { texte: '', chemins: [] }))
      return
    }
    poserBrouillon(ici, rendre({ texte: ici.saisie.value, chemins: ici.joints.chemins() }))
    montrerErreur(ici, r.erreur)
  }
}

// ⌃↵ : le message part, puis Claude coupe son tour pour prendre tout de suite
// la file, retenus compris. Claude au repos : un envoi ordinaire.
function forcer(v: Vue, adresse: string): void {
  if (etat().vue.terminaux[adresse]?.agent !== 'travail' || v.el.classList.contains('reprend'))
    return void envoyerMessage(v, adresse)
  for (const a of v.attentes) {
    if (!a.retenu) continue
    a.retenu = false
    void partir(adresse, a)
  }
  // Les envois partent avant : le terminal les traite dans l'ordre reçu.
  void envoyerMessage(v, adresse, true)
  void window.berger
    .demander<{ erreur?: string }>('berger:agent-forcer', { adresse })
    .then((r) => r.erreur && montrerErreur(v, r.erreur))
}

// Bouton carré ou Échap : le tour s'arrête. Claude en terminal rend le message coupé
// avant toute réponse : il revient dans le champ, comme dans le terminal.
function arreter(v: Vue, adresse: string): void {
  void window.berger
    .demander<{ texte?: string; erreur?: string }>('berger:agent-arreter', { adresse })
    .then((r) => {
      if (r.erreur) return montrerErreur(v, r.erreur)
      if (!r.texte) return
      const ici = vues.get(adresse) ?? v
      poserBrouillon(ici, {
        texte: [r.texte, ici.saisie.value].filter(Boolean).join('\n'),
        chemins: ici.joints.chemins()
      })
      ici.saisie.focus()
    })
}

async function reprendreFile(v: Vue, adresse: string): Promise<void> {
  if (v.el.classList.contains('reprend')) return
  v.el.classList.add('reprend')
  // Les messages retenus ici reviennent aussi : ils ne sont pas chez Claude.
  const chezClaude = v.attentes.some((a) => !a.retenu)
  const r = chezClaude
    ? await window.berger.demander<{ texte?: string; erreur?: string }>('berger:agent-reprendre', {
        adresse
      })
    : { texte: '' }
  v.el.classList.remove('reprend')
  const retenus = v.attentes.some((a) => a.retenu)
  if ((r.erreur || r.texte === undefined) && !retenus)
    return montrerErreur(v, r.erreur ?? 'Rien à reprendre.')
  const revenus = v.attentes.filter((a) => a.retenu || messageRepris(a, r.texte ?? ''))
  for (const a of revenus) {
    v.attentes.splice(v.attentes.indexOf(a), 1)
    a.el.remove()
  }
  const brouillon: Brouillon = revenus.length
    ? {
        texte: revenus
          .map((a) => a.texte)
          .filter(Boolean)
          .join('\n'),
        chemins: revenus.flatMap((a) => a.chemins)
      }
    : { texte: r.texte ?? '', chemins: [] }
  poserBrouillon(v, {
    texte: [brouillon.texte, v.saisie.value].filter(Boolean).join('\n'),
    chemins: ajouterSansDoublon(brouillon.chemins, v.joints.chemins())
  })
  v.saisie.focus()
}

// À la place du champ : l'hôte vient d'une ancienne version de Berger. Le bouton attend
// que Claude soit au repos.
function majBandeau(v: Vue, adresse: string, m: EnvoiAgent): void {
  const ancien = m.pilote === 'hote' && m.versionHote === 'ancienne'
  const cle = `${ancien}/${m.travaille}/${relances.has(adresse)}`
  if (cle === v.bandeauCle) return
  v.bandeauCle = cle
  v.bandeau.hidden = !ancien
  if (!ancien) return v.bandeau.replaceChildren()
  const b = el('button', 'agent-bandeau-bouton') as HTMLButtonElement
  b.type = 'button'
  b.disabled = m.travaille || relances.has(adresse)
  b.textContent = 'Relancer'
  b.title = b.disabled ? 'Claude doit être au repos' : 'Relancer l’hôte sur la même conversation'
  b.addEventListener('click', () => void relancer(v, adresse))
  v.bandeau.replaceChildren(
    icone('triangle-alert', 'currentColor', 14),
    el('span', '', 'L’hôte vient d’une ancienne version de Berger'),
    b
  )
}

function poserBrouillon(v: Vue, b: Brouillon): void {
  v.saisie.value = b.texte
  v.joints.poser(b.chemins)
  v.commandes.maj()
}

// La ligne « Réfléchit · 12 s », avec ses trois points.
function creerTravail(): Vue['travail'] {
  const ligne = el('div', 'agent-travail')
  ligne.classList.add('fermee')
  const points = el('span', 'agent-points')
  points.append(el('span'), el('span'), el('span'))
  const action = el('span')
  const duree = el('span', 'duree')
  ligne.append(points, action, duree)
  return { el: ligne, action, duree }
}

// L'agent travaille : la lueur, l'action en cours et la durée du tour (une
// autorisation donnée au milieu ne la remet pas à zéro).
function majTravail(v: Vue, adresse: string): void {
  if (relances.has(adresse)) {
    v.travail.el.classList.remove('fermee')
    v.el.classList.remove('au-travail')
    v.travail.action.textContent = 'Relance de Claude Code…'
    v.travail.duree.textContent = ''
    return
  }
  const t = etat().vue.terminaux[adresse]
  // Au repos avec des commandes en arrière-plan, herdr-core le dit au travail.
  const travaille = t?.agent === 'travail' && !v.attente
  if (travaille) {
    v.debutTour ??= v.envoyeA ?? t.depuis ?? Date.now()
    v.envoyeA = null
  } else if (t?.agent !== 'attente') v.debutTour = null
  // Pas l'attribut hidden : elle garde sa place et s'efface en douceur.
  v.travail.el.classList.toggle('fermee', !travaille)
  v.el.classList.toggle('au-travail', travaille)
  // Au repos, la suggestion de Claude (→ la reprend), grisée dans le champ vide.
  v.suggestion =
    travaille || v.attentes.length || v.choix
      ? null
      : v.pilote === 'hote'
        ? v.suggestionHote
        : v.pilote === 'terminal'
          ? suggestionTerminal(adresse)
          : null
  v.saisie.placeholder = v.suggestion ? `${v.suggestion}  →` : ''
  suivreGroupesActifs(v.fil, travaille)
  if (v.travaille !== enCours(adresse)) majTours(v, adresse)
  envoyerRetenus(adresse)
  if (!travaille) return
  // Pendant /compact, le journal ne dit rien avant la fin.
  v.travail.action.textContent = v.attentes.some((a) => /^\/compact\b/.test(a.texte))
    ? 'Résume la conversation'
    : activite([...v.elements.values()])
  v.travail.duree.textContent = [dureeTour(Date.now() - v.debutTour!), texteJetons(v.jetons)]
    .filter(Boolean)
    .join(' · ')
}

// Le tour n'est pas fini tant que Claude travaille ou attend une réponse.
const enCours = (adresse: string): boolean => {
  const agent = etat().vue.terminaux[adresse]?.agent
  return relances.has(adresse) || agent === 'travail' || agent === 'attente'
}

// Les réponses des tours finis ont leur pied ; le message épinglé suit ce qui a bougé.
function majTours(v: Vue, adresse: string): void {
  v.travaille = enCours(adresse)
  v.tours.maj(v.travaille)
  v.epingle.maj()
}

const majAnimations = (v: Vue): void => {
  v.el.classList.toggle(
    'sans-animations',
    !(reglagesActuels()?.reglages.vueAgent.animations ?? true)
  )
  v.el.classList.toggle(
    'largeur-limitee',
    reglagesActuels()?.reglages.vueAgent.largeurLimitee ?? false
  )
}

function creer(adresse: string): Vue {
  const racine = el('div', 'vue-agent')
  racine.tabIndex = -1
  const fil = el('div', 'agent-fil')
  const pied = el('div', 'agent-pied')
  const cadre = el('div', 'agent-saisie')
  const saisie = document.createElement('textarea')
  saisie.rows = 1
  saisie.setAttribute('aria-label', 'Message à Claude')
  const elements = new Map<string, Element>()
  const v: Vue = {
    el: racine,
    fil,
    pied,
    saisie,
    envoyer: bouton('arrow-up', 'Envoyer (↵)', 'agent-icone envoyer', () => {
      void envoyerMessage(v, adresse)
    }),
    noeuds: new Map(),
    elements,
    travail: creerTravail(),
    debutTour: null,
    attente: false,
    envoyeA: null,
    boucle: setInterval(() => majTravail(v, adresse), 1000),
    attentes: attentesDe.get(adresse) ?? [],
    sousAgents: creerSousAgents(racine, adresse, remplir),
    fonds: creerFonds(racine, adresse),
    joints: creerJoints(racine, saisie),
    recherche: creerRecherche(fil, () => donnerClavierAgent(adresse)),
    rappel: 0,
    entete: creerEntete(),
    commandes: creerCommandes(adresse, saisie),
    jauges: el('div', 'agent-jauges'),
    bas: true,
    jetons: 0,
    suggestion: null,
    glisse: false,
    finGlisse: 0,
    main: 0,
    haut: 0,
    derniersSous: '',
    derniersFonds: '',
    questionVue: null,
    choix: null,
    ecran: null,
    pilote: undefined,
    travailleHote: false,
    suggestionHote: null,
    bandeau: el('div', 'agent-bandeau'),
    bandeauCle: '',
    erreurHote: el('div', 'agent-erreur-hote'),
    tours: creerTours(fil, elements),
    epingle: creerEpingle(fil, elements, () => {
      v.main = performance.now()
    }),
    travaille: null
  }
  // Seul un geste d'Antoine décroche le fil du bas. Fenêtre derrière une autre ou
  // ralentie, une glissade peut s'arrêter à mi-chemin : le fil suit quand même.
  let appuye = false
  fil.addEventListener('scroll', () => {
    if (!fil.isConnected || !fil.clientHeight) return
    v.haut = fil.scrollTop
    if (fil.scrollHeight - fil.scrollTop - fil.clientHeight < 60) v.bas = true
    else if (appuye || performance.now() - v.main < 1000) v.bas = false
  })
  const geste = (): void => {
    v.main = performance.now()
  }
  fil.addEventListener('pointerdown', () => {
    geste()
    appuye = true
  })
  window.addEventListener('pointerup', () => (appuye = false))
  v.recherche.el.addEventListener('keydown', geste, true)
  v.recherche.el.addEventListener('click', geste, true)
  // La barre de défilement ne se montre que quand on fait défiler soi-même : macOS
  // l'affichait à chaque message, quand le fil descend tout seul.
  let barre = 0
  const montrerBarre = (): void => {
    // Antoine reprend la main : la glissade ne le force plus vers le bas.
    v.glisse = false
    geste()
    fil.classList.add('defile')
    clearTimeout(barre)
    barre = window.setTimeout(() => fil.classList.remove('defile'), 1500)
  }
  fil.addEventListener('wheel', montrerBarre, { passive: true })
  fil.addEventListener('keydown', montrerBarre)
  new ResizeObserver(() => descendre(v)).observe(fil)
  // Une vignette arrive après coup et agrandit sa bulle : le fil reste en bas
  // (sinon le texte du message reste caché sous la saisie).
  fil.addEventListener(
    'load',
    (e) => {
      if (e.target instanceof HTMLImageElement) descendre(v)
    },
    true
  )
  brancherCopie(racine, saisie)
  // Un lien ne remplace jamais la fenêtre.
  racine.addEventListener('click', (ev) => {
    const a = (ev.target as globalThis.Element).closest('a')
    if (!a) return
    ev.preventDefault()
    const lien = lienWeb(a.getAttribute('href') ?? '')
    if (lien) window.berger.envoyer('berger:ouvrir-lien', { url: lien })
  })
  saisie.addEventListener('input', () => v.commandes.maj())
  saisie.addEventListener('keydown', (ev) => {
    if (v.commandes.touche(ev)) return
    // Claude en terminal, ↑ dans un champ vide : les messages en attente reviennent.
    if (
      ev.key === 'ArrowUp' &&
      !ev.shiftKey &&
      !ev.metaKey &&
      !ev.altKey &&
      !saisie.value &&
      !v.joints.chemins().length &&
      v.attentes.length &&
      v.pilote === 'terminal'
    ) {
      ev.preventDefault()
      void reprendreFile(v, adresse)
      return
    }
    if (
      (ev.key === 'ArrowUp' || ev.key === 'ArrowDown') &&
      !ev.shiftKey &&
      !ev.metaKey &&
      !ev.altKey
    ) {
      const messages = [...v.elements.values()].flatMap((e) =>
        e.type === 'moi' && e.texte ? [e.texte] : []
      )
      const r = rappel(messages, v.rappel, saisie.value, ev.key === 'ArrowUp' ? -1 : 1)
      if (!r) return
      ev.preventDefault()
      v.rappel = r.i
      saisie.value = r.texte
      v.commandes.fermer()
      return
    }
    // → dans un champ vide : la suggestion de Claude devient le message, à reprendre.
    if (ev.key === 'ArrowRight' && !saisie.value && v.suggestion && !ev.metaKey && !ev.altKey) {
      ev.preventDefault()
      saisie.value = v.suggestion
      saisie.dispatchEvent(new Event('input'))
      return
    }
    if (ev.key !== 'Enter' || ev.shiftKey || ev.isComposing) return
    ev.preventDefault()
    // ⌃↵ : Claude en terminal prend tout de suite sa file.
    if (ev.ctrlKey && v.pilote === 'terminal') forcer(v, adresse)
    else void envoyerMessage(v, adresse)
  })
  // ⌃⌥↑ et ⌃⌥↓ : le message précédent ou suivant (⌥⌘ change de panneau).
  racine.addEventListener('keydown', (ev) => {
    if (!ev.ctrlKey || !ev.altKey || ev.metaKey || ev.shiftKey) return
    if (ev.key !== 'ArrowUp' && ev.key !== 'ArrowDown') return
    ev.preventDefault()
    v.epingle.aller(ev.key === 'ArrowUp' ? -1 : 1)
  })
  // Échap coupe Claude, sauf s'il ferme d'abord une liste ou la recherche.
  racine.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Escape' || ev.defaultPrevented || ev.isComposing) return
    if (v.recherche.el.contains(ev.target as Node) || !v.el.classList.contains('au-travail')) return
    ev.preventDefault()
    arreter(v, adresse)
  })
  const lueur = el('span', 'agent-lueur')
  lueur.append(el('span'))
  const arret = bouton('square', 'Arrêter (Échap)', 'agent-icone arret', () => arreter(v, adresse))
  cadre.append(lueur, v.commandes.el, v.joints.trombone, v.commandes.champ, arret, v.envoyer)
  v.bandeau.hidden = true
  v.erreurHote.hidden = true
  racine.append(
    v.recherche.el,
    fil,
    v.sousAgents.ecran,
    v.fonds.ecran,
    pied,
    v.travail.el,
    v.erreurHote,
    v.joints.el,
    cadre,
    v.bandeau,
    v.jauges,
    v.sousAgents.el,
    v.fonds.el
  )
  const brouillon = brouillons.get(adresse)
  if (brouillon) poserBrouillon(v, brouillon)
  brouillons.delete(adresse)
  attentesDe.set(adresse, v.attentes)
  fil.append(v.epingle.el, v.entete, ...v.attentes.map((a) => a.el))
  vues.set(adresse, v)
  v.el.classList.toggle('relance', relances.has(adresse))
  majAnimations(v)
  window.berger.envoyer('berger:agent-suivre', { adresse })
  return v
}

window.berger.ecouter('berger:agent', (m) => {
  const v = vues.get(m.adresse)
  if (v) recevoir(v, m.adresse, m)
})

// La fenêtre revient sous les yeux : ce qui est arrivé entre-temps est en bas.
for (const quand of ['visibilitychange', 'focus'] as const)
  (quand === 'focus' ? window : document).addEventListener(quand, () => {
    for (const v of vues.values()) if (v.el.isConnected) descendre(v)
  })

// Pose ou retire la vue agent sur le corps d'un panneau.
export function poserVueAgent(corps: HTMLElement, adresse: string): void {
  const actif = enVueAgent(adresse)
  corps.classList.toggle('en-vue-agent', actif)
  const bascule = basculee === adresse
  if (bascule) basculee = null
  if (!actif) {
    corps.querySelector(':scope > .vue-agent')?.remove()
    if (bascule && (reglagesActuels()?.reglages.vueAgent.animations ?? true))
      momentane(corps, 'retour-terminal', 150)
    return
  }
  const v = vues.get(adresse) ?? creer(adresse)
  majTravail(v, adresse)
  if (bascule) momentane(v.el, 'entre-en-vue', 150)
  if (v.el.parentElement === corps) return
  corps.append(v.el)
  v.fil.scrollTop = v.haut
  descendre(v)
}

// Les vues qui ne sont plus à l'écran ne suivent plus leur session.
export function oublierVuesAgentSauf(adresses: Set<string>): void {
  for (const [adresse, v] of vues) {
    if (adresses.has(adresse) && enVueAgent(adresse)) continue
    // Un message pas encore envoyé est gardé.
    const chemins = v.joints.chemins()
    if (v.saisie.value || chemins.length)
      brouillons.set(adresse, { texte: v.saisie.value, chemins })
    if (v.bas) defilements.delete(adresse)
    else defilements.set(adresse, v.haut)
    fermerEcran(v)
    v.recherche.fermer()
    v.sousAgents.arreter()
    v.fonds.arreter()
    clearInterval(v.boucle)
    v.el.remove()
    vues.delete(adresse)
    if (v.attentes.some((a) => a.retenu)) veillerRetenus(adresse)
    window.berger.envoyer('berger:agent-oublier', { adresse })
  }
}

export function donnerClavierAgent(adresse: string): void {
  const v = vues.get(adresse)
  if (!v) return
  // Le champ est caché dans un sous-agent : la vue prend le clavier, pour qu'il ne reste pas dans un autre terminal.
  if (v.ecran) return v.ecran.focus()
  v.saisie.focus()
  if (document.activeElement !== v.saisie) v.el.focus()
}

// ⌘F dans la vue : chercher dans la conversation affichée.
export function chercherAgent(adresse: string): void {
  const v = vues.get(adresse)
  if (v && !v.ecran && !v.el.matches('.en-sous-agent, .en-fond')) v.recherche.ouvrir()
}

// Une lettre tapée alors que la vue a le clavier, hors de son champ : le champ
// le prend avant que la lettre (ou le collage) n'arrive.
export function versSaisieAgent(ev: KeyboardEvent): void {
  const actif = document.activeElement
  if (actif?.matches('input, textarea, [contenteditable]')) return
  const colle = ev.metaKey && !ev.ctrlKey && !ev.altKey && ev.key.toLowerCase() === 'v'
  const lettre = !ev.metaKey && !ev.ctrlKey && (ev.key.length === 1 || ev.key === 'Dead')
  if (!colle && !lettre) return
  // Espace actionne le bouton qui a le clavier.
  if (ev.key === ' ' && actif?.matches('button, summary')) return
  // Le bouton qui avait le clavier a pu disparaître : le panneau choisi compte.
  const racine =
    actif === document.body
      ? document.querySelector('.panneau.clavier .vue-agent')
      : actif?.closest('.vue-agent')
  for (const v of vues.values()) if (v.el === racine) (v.ecran ?? v.saisie).focus()
}
