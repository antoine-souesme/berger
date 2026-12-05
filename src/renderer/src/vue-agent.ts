// La vue agent d'un panneau : la même session que son terminal, dessinée en
// conversation. Le terminal reste dessous, attaché, et garde sa taille.
import { marked } from 'marked'
import DOMPurify from 'dompurify'
import type { Artefact, Choix, Element } from '../../shared/conversation'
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
import { creerDepart, type Depart } from './agent-depart'
import { remplirJauges } from './agent-jauges'
import type { Jauges } from '../../shared/jauges'
import { creerSousAgents, type SousAgents } from './agent-sous-agents'
import type { SousAgent } from '../../shared/sous-agents'
import { creerFonds, type Fonds } from './agent-fonds'
import type { CommandeFond } from '../../shared/arriere-plan'
import { commandeEnTete } from '../../shared/commandes'
import { creerCommandes, type MenuCommandes } from './agent-commandes'
import { rappel } from '../../shared/mentions'
import type { Mode } from '../../shared/ecran-agent'
import { comptesDiff, creerDiff } from './agent-diff'
import { creerRecherche, type RechercheAgent } from './agent-recherche'
import { creerPermissions, creerReprise, type Ecran } from './agent-ecrans'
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
  retenu: boolean // gardé ici tant qu'une image envoyée avant n'est pas prise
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
  depart: Depart | null // l'écran de départ, tant qu'un shell attend
  bas: boolean
  jetons: number // écrits par Claude dans ce tour
  suggestion: string | null // le message que Claude propose, grisé dans son champ
  glisse: boolean // la conversation glisse vers le bas
  finGlisse: number
  main: number // le dernier geste d'Antoine sur le fil (molette, touche, clic, recherche)
  haut: number // défilement, rendu quand le panneau est reposé
  derniersSous: string
  derniersFonds: string
  questionVue: string | null
  choix: string | null // la carte affichée, refaite seulement si elle change
  ecran: Ecran | null // `/resume` ou `/permissions`, à la place de la conversation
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
// Claude Code relancé par Berger : la vue reste, sans écran de départ, jusqu'au
// retour de la session (`tape` : la reprise est tapée, l'ancien Claude est parti).
const relances = new Map<string, { tape: boolean; delai: number }>()
const RETOUR_MAX = 30_000

// Un panneau où Claude Code tourne, ou un shell (écran de départ).
export const peutVueAgent = (adresse: string): boolean => {
  const t = etat().vue.terminaux[adresse]
  return !!t?.vivant && (t.estShell || t.programme.nom === 'Claude Code')
}
export const enVueAgent = (adresse: string): boolean => {
  const t = etat().vue.terminaux[adresse]
  const defaut = reglagesActuels()?.reglages.vueAgent.vueParDefaut ?? 'terminal'
  // Pendant une relance, le shell qui revient un instant ne fait pas quitter la vue.
  if (relances.has(adresse) && t?.vivant) return true
  return peutVueAgent(adresse) && vueDe(choisies[adresse], defaut, !!t?.estShell) === 'agent'
}

// La vue terminal a été choisie à la main (et non subie : Claude s'est fermé).
export const terminalChoisi = (adresse: string): boolean => choisies[adresse] === 'terminal'

// Le panneau qu'on vient de basculer à la main : sa vue arrive en fondu.
let basculee: string | null = null

export function basculerVueAgent(adresse: string): void {
  choisies[adresse] = enVueAgent(adresse) ? 'terminal' : 'agent'
  localStorage.setItem(CLE, JSON.stringify(choisies))
  basculee = adresse
  redessiner()
}

// Le réglage « vue par défaut » s'applique à chaud.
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

// La bascule du bandeau : deux icônes, le terminal et la conversation.
export function basculeVue(adresse: string): HTMLElement {
  const actif = enVueAgent(adresse)
  const g = el('span', 'bascule-vue')
  for (const [nom, titre, choisi] of [
    ['terminal', 'Vue terminal', !actif],
    ['message-square', 'Vue agent', actif]
  ] as const) {
    const b = bouton(nom, titre, choisi ? 'actif' : '', () => {
      if (!choisi) basculerVueAgent(adresse)
    })
    b.setAttribute('aria-pressed', String(choisi))
    g.append(b)
  }
  return g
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

function recevoir(
  v: Vue,
  adresse: string,
  m: {
    session: boolean
    remise?: boolean
    elements: Element[]
    bloque: boolean
    choix: Choix | null
    jauges: Jauges | null
    mode: Mode | null
    sousAgents: SousAgent[]
    fonds?: CommandeFond[]
    attente?: boolean
    jetons?: number
    artefact?: Artefact | null
    miseAJour?: string | null
  }
): void {
  // Pendant une relance, rien n'est montré tant que la reprise n'est pas tapée
  // (l'ancien Claude, un instant sans session, ne la termine pas) ; ensuite, la
  // session absente n'efface rien : elle revient, et termine la relance.
  const relance = relances.get(adresse)
  if (relance && (!relance.tape || !m.session)) return
  if (relance) finirRelance(v, adresse)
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
    (quoi, valeur) => {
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
    if (!m.session) v.fil.prepend(el('div', 'agent-note', 'Session de Claude Code introuvable'))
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
      if (o.libre) return void b.replaceWith(champLibre(repondre))
      const fait = await repondre()
      // « En parler d'abord » : Claude attend un message, il s'écrit dans le champ.
      if (fait && discuter) v.saisie.focus()
      else if (fait && /tell claude/i.test(o.libelle)) ouvrirTerminal()
    })
    c.append(b)
  }
  return c
}

// La réponse libre d'une question, écrite dans la carte : ↵ l'envoie.
function champLibre(repondre: (texte: string) => Promise<boolean>): HTMLElement {
  const champ = document.createElement('textarea')
  champ.className = 'agent-option-libre'
  champ.rows = 1
  champ.placeholder = 'Ta réponse, puis ↵'
  champ.addEventListener('input', () => {
    champ.style.height = 'auto'
    champ.style.height = `${champ.scrollHeight}px`
  })
  champ.addEventListener('keydown', async (ev) => {
    if (ev.key !== 'Enter' || ev.shiftKey || ev.isComposing) return
    ev.preventDefault()
    // Le champ de Claude tient sur une ligne : un retour à la ligne l'enverrait trop tôt.
    const texte = champ.value.replace(/\s*\n\s*/g, ' ').trim()
    if (!texte) return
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
  modele.textContent = [j?.modele, j?.effort && `effort ${j.effort}`].filter(Boolean).join(' · ')
  dossier.textContent = j?.dossier ?? ''
}

function montrerErreur(v: Vue, texte: string): void {
  if (v.depart) return v.depart.erreur(texte)
  const n = el('div', 'agent-note erreur', texte)
  v.fil.append(n)
  v.bas = true
  descendre(v)
  setTimeout(() => n.remove(), 8000)
}

// Relance Claude Code dans son terminal, même session (une mise à jour est prise).
export async function relancer(v: Vue, adresse: string): Promise<void> {
  if (relances.has(adresse)) return
  const suivi = { tape: false, delai: 0 }
  const suggestion = v.suggestion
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
    montrerErreur(la, 'Claude Code n’est pas revenu : regarde le terminal.')
  }, RETOUR_MAX)
}

function finirRelance(v: Vue, adresse: string): void {
  clearTimeout(relances.get(adresse)?.delai)
  relances.delete(adresse)
  v.el.classList.remove('relance')
  poserDepart(v, adresse)
  majTravail(v, adresse)
  redessiner()
}

async function envoyerMessage(v: Vue, adresse: string, force = false): Promise<void> {
  const texte = v.saisie.value.trim()
  const chemins = v.joints.chemins()
  if (!texte && !chemins.length) return
  // Claude Code est relancé par Berger, sur tous les comptes.
  if (!chemins.length && (texte === '/restart' || texte === '/update')) {
    v.saisie.value = ''
    v.commandes.maj()
    return relancer(v, adresse)
  }
  // Le panneau de `/usage` est lu par Berger, et ses limites vont dans les jauges.
  if (!chemins.length && texte === '/usage') {
    v.saisie.value = ''
    v.commandes.maj()
    const r = await window.berger.demander<{ erreur?: string }>('berger:agent-usage', {
      adresse,
      suggestion: v.suggestion
    })
    if (r.erreur) montrerErreur(v, r.erreur)
    return
  }
  // Ces deux-là ouvrent chez Claude un écran plein : la vue ouvre le sien.
  const reprise = chemins.length ? null : commandeReprise(texte)
  if (reprise || (!chemins.length && estCommandePermissions(texte))) {
    v.saisie.value = ''
    v.commandes.maj()
    return ouvrirEcran(v, adresse, reprise ? { reprise: reprise.cherche } : 'permissions')
  }
  v.saisie.value = ''
  v.joints.poser([])
  v.commandes.maj()
  const attente: Attente = {
    texte,
    chemins,
    retenu: !force && doitAttendre(v.attentes),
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

function ouvrirEcran(v: Vue, adresse: string, quoi: 'permissions' | { reprise: string }): void {
  fermerEcran(v)
  const fermer = (): void => fermerEcran(v)
  v.ecran =
    quoi === 'permissions'
      ? creerPermissions(adresse, fermer)
      : creerReprise(adresse, quoi.reprise, fermer, async (id) => {
          const r = await window.berger.demander<{ erreur?: string }>(
            'berger:agent-changer-conversation',
            { adresse, id, suggestion: v.suggestion }
          )
          if (r.erreur) return r.erreur
          // La conversation affichée repart de zéro quand la session change.
          fermer()
          return null
        })
  v.fil.after(v.ecran.el)
  v.el.classList.add('en-ecran')
  v.ecran.focus()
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

// Le message coupé avant toute réponse revient dans le champ, comme dans le terminal.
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
  v.suggestion = travaille || v.attentes.length || v.choix ? null : suggestionTerminal(adresse)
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
    depart: null,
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
    // ↑ dans un champ vide : les messages en attente reviennent pour être repris.
    if (
      ev.key === 'ArrowUp' &&
      !ev.shiftKey &&
      !ev.metaKey &&
      !ev.altKey &&
      !saisie.value &&
      !v.joints.chemins().length &&
      v.attentes.length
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
    if (ev.ctrlKey) forcer(v, adresse)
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
  cadre.append(lueur, v.commandes.el, v.joints.trombone, v.commandes.champ, v.envoyer)
  racine.append(
    v.recherche.el,
    fil,
    v.sousAgents.ecran,
    v.fonds.ecran,
    pied,
    v.travail.el,
    v.joints.el,
    cadre,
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

function poserDepart(v: Vue, adresse: string): void {
  // Pendant une relance, le shell n'est qu'un passage : pas d'écran de départ.
  const voulu = !!etat().vue.terminaux[adresse]?.estShell && !relances.has(adresse)
  v.el.classList.toggle('en-depart', voulu)
  if (voulu === !!v.depart) return
  if (v.depart) {
    v.depart.arreter()
    v.depart.el.remove()
    v.depart = null
    if (v.el.contains(document.activeElement) || document.activeElement === document.body)
      v.saisie.focus()
    return
  }
  v.depart = creerDepart(adresse)
  v.el.append(v.depart.el)
}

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
  poserDepart(v, adresse)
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
    v.depart?.arreter()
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
  // Le champ est caché à l'écran de départ et dans un sous-agent : la vue prend
  // le clavier, pour qu'il ne reste pas dans un autre terminal.
  if (v.ecran) return v.ecran.focus()
  v.saisie.focus()
  if (document.activeElement !== v.saisie) v.el.focus()
}

// ⌘F dans la vue : chercher dans la conversation affichée.
export function chercherAgent(adresse: string): void {
  const v = vues.get(adresse)
  if (v && !v.depart && !v.ecran && !v.el.matches('.en-sous-agent, .en-fond')) v.recherche.ouvrir()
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
