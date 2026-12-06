// L'onglet de terminal affiché : l'arbre des découpages dessiné en boîtes
// flexibles, un bandeau par panneau, le panneau qui a le clavier, les
// séparateurs qu'on tire, le menu du clic droit et les actions de panneau.
import {
  egaliserCoupure,
  feuilles,
  poidsDe,
  voisin,
  type Bloc,
  type Conteneur,
  type Noeud
} from '../../shared/arbre'
import { COULEUR_AGENT } from '../../shared/libelles'
import { adresseDuBloc, lirePanneau } from '../../shared/panneau-agent'
import { donnerClavierChoix, ecranDeChoix, oublierChoixSauf } from './panneau-choix'
import type { ActionClavier } from '../../shared/raccourcis'
import type { VueOnglet, VueSpace } from '../../shared/spaces'
import { changer, etat, ongletAffiche, spaceAffiche } from './etat'
import { icone } from './icones'
import { dialogueOuvert } from './dialogue'
import { ouvrirMenu } from './menus'
import { aLeClavier, donnerClavier, raisonArret, vueTerminal } from './terminal'
import {
  basculeVue,
  donnerClavierAgent,
  enVueAgent,
  oublierVuesAgentSauf,
  ouvrirDansTerminal,
  peutOuvrirDansTerminal,
  peutVueAgent,
  poserVueAgent,
  terminalChoisi
} from './vue-agent'

const zone = (): HTMLElement => document.getElementById('zone-terminaux')!
let signature = ''

// Le panneau qui a le clavier dans un onglet (le premier par défaut).
export function panneauClavier(onglet: VueOnglet): Bloc | null {
  const blocs = feuilles(onglet.racine)
  const id = etat().focus[onglet.id]
  return blocs.find((b) => b.id === id) ?? blocs[0] ?? null
}

function ongletTerminal(): { space: VueSpace; onglet: VueOnglet } | null {
  const space = spaceAffiche()
  const a = ongletAffiche()
  if (!space || !a || a.type !== 'terminal') return null
  const onglet = space.onglets.find((o) => o.id === a.id)
  return onglet ? { space, onglet } : null
}

// Le dossier où lancer un terminal à côté du panneau qui a le clavier.
export function dossierDuClavier(space: VueSpace, onglet: VueOnglet | null): string {
  const bloc = onglet ? panneauClavier(onglet) : null
  const p = lirePanneau(bloc?.content)
  if (p.genre === 'nouveau') return p.dossier
  const adresse = bloc ? adresseDuBloc(bloc) : null
  return (adresse && etat().vue.terminaux[adresse]?.cwd) || space.dossier
}

// La croix à droite du bandeau ferme le panneau (le clic sur le panneau l'a
// d'abord choisi) : elle reste là quand les clics droits vont au programme.
function croixPanneau(): HTMLElement {
  const b = document.createElement('button')
  b.className = 'fermer-panneau'
  b.title = 'Fermer le panneau (⇧⌘W)'
  b.setAttribute('aria-label', 'Fermer le panneau')
  b.append(icone('x', 'currentColor', 13))
  b.addEventListener('click', (e) => {
    e.stopPropagation()
    void actionPanneau({ type: 'panneau.fermer' })
  })
  return b
}

// « Ouvrir dans le terminal » d'un panneau d'agent (Claude au repos).
function boutonVersTerminal(adresse: string): HTMLElement {
  const b = document.createElement('button')
  b.className = 'vers-terminal'
  const possible = peutOuvrirDansTerminal(adresse)
  b.disabled = !possible
  b.title = possible
    ? 'Ouvrir dans le terminal'
    : 'Ouvrir dans le terminal (Claude doit être au repos)'
  b.setAttribute('aria-label', b.title)
  b.append(icone('terminal', 'currentColor', 13))
  b.addEventListener('click', (e) => {
    e.stopPropagation()
    void ouvrirDansTerminal(adresse)
  })
  return b
}

function remplirBandeau(bandeau: HTMLElement, bloc: Bloc): void {
  const panneau = lirePanneau(bloc.content)
  if (panneau.genre === 'nouveau') {
    const nom = document.createElement('span')
    nom.className = 'programme'
    nom.textContent = 'Nouveau panneau'
    bandeau.replaceChildren(icone('plus', 'var(--gris-clair)'), nom, croixPanneau())
    return
  }
  const adresse = adresseDuBloc(bloc)
  if (!adresse) {
    const nom = document.createElement('span')
    nom.className = 'programme'
    nom.textContent = 'Panneau de l’app Herdr'
    const mod = document.createElement('span')
    mod.className = 'gris'
    mod.textContent = bloc.content?.mod ?? ''
    bandeau.replaceChildren(icone('puzzle', 'var(--gris-clair)'), nom, mod, croixPanneau())
    return
  }
  if (panneau.genre === 'agent') {
    // Le nom du compte et le sujet de la conversation, comme le titre que Claude Code
    // donne à son terminal.
    const t = etat().vue.terminaux[adresse]
    const nom = document.createElement('span')
    nom.className = 'programme'
    nom.textContent = 'Claude Code'
    const compte = panneau.props.compte
    const titre = document.createElement('span')
    titre.className = 'gris'
    titre.textContent = [`~/${compte.slice(compte.lastIndexOf('/') + 1)}`, t?.dossier]
      .filter(Boolean)
      .join(' · ')
    bandeau.replaceChildren(
      icone('bot', t?.agent ? COULEUR_AGENT : 'var(--gris-clair)'),
      nom,
      titre,
      boutonVersTerminal(adresse),
      croixPanneau()
    )
    return
  }
  const t = etat().vue.terminaux[adresse]
  const couleur = t?.agent ? COULEUR_AGENT : 'var(--gris-clair)'
  const nom = document.createElement('span')
  nom.className = 'programme'
  nom.textContent = t?.programme.nom ?? adresse
  const dossier = document.createElement('span')
  dossier.className = 'gris'
  dossier.textContent = t?.dossier ?? ''
  bandeau.replaceChildren(
    icone(t?.programme.icone ?? 'terminal', couleur),
    nom,
    dossier,
    ...(peutVueAgent(adresse) ? [basculeVue(adresse)] : []),
    croixPanneau()
  )
}

function message(texte: string): HTMLElement {
  const m = document.createElement('div')
  m.className = 'message'
  m.textContent = texte
  return m
}

function choisirPanneau(onglet: string, panneau: string): void {
  if (etat().focus[onglet] === panneau) return
  changer((e) => (e.focus[onglet] = panneau))
}

function dessinerPanneau(space: VueSpace, onglet: VueOnglet, bloc: Bloc): HTMLElement {
  const p = document.createElement('div')
  p.className = 'panneau'
  p.dataset['panneau'] = bloc.id
  const bandeau = document.createElement('div')
  bandeau.className = 'bandeau'
  remplirBandeau(bandeau, bloc)
  const corps = document.createElement('div')
  corps.className = 'corps'
  const contenu = lirePanneau(bloc.content)
  const adresse = contenu.genre === 'terminal' ? contenu.adresse : undefined
  if (adresse) {
    const t = etat().vue.terminaux[adresse]
    const arret = raisonArret(adresse)
    if (!t || !t.vivant) corps.append(message('Terminal terminé'))
    else if (arret) corps.append(message(`Terminal injoignable (${arret})`))
    else corps.append(vueTerminal(adresse))
  } else if (contenu.genre === 'nouveau') {
    corps.append(
      ecranDeChoix({ space: space.id, onglet: onglet.id, panneau: bloc.id }, contenu.dossier)
    )
  } else if (contenu.genre === 'autre') corps.append(message('Panneau de l’app Herdr'))
  const agent = contenu.genre === 'agent' ? adresseDuBloc(bloc)! : null
  p.append(bandeau, corps)
  p.addEventListener('mousedown', () => choisirPanneau(onglet.id, bloc.id))
  p.addEventListener('focusin', () => choisirPanneau(onglet.id, bloc.id))
  p.addEventListener('contextmenu', (e) => {
    const t = adresse ? etat().vue.terminaux[adresse] : undefined
    // Les clics droits peuvent être laissés au programme ; Maj ouvre toujours le menu.
    if (t?.clicsDroitsAuProgramme && !e.shiftKey) return
    e.preventDefault()
    choisirPanneau(onglet.id, bloc.id)
    ouvrirMenu(e.clientX, e.clientY, [
      {
        libelle: 'Diviser à droite',
        raccourci: '⌘D',
        icone: 'columns-2',
        faire: () => actionPanneau({ type: 'panneau.diviser', sens: 'right' })
      },
      {
        libelle: 'Diviser en bas',
        raccourci: '⇧⌘D',
        icone: 'rows-2',
        faire: () => actionPanneau({ type: 'panneau.diviser', sens: 'down' })
      },
      {
        libelle: 'Agrandir le panneau',
        raccourci: '⇧⌘↵',
        icone: 'maximize-2',
        faire: () => actionPanneau({ type: 'panneau.agrandir' })
      },
      ...(agent
        ? [
            {
              libelle: 'Ouvrir dans le terminal',
              icone: 'terminal',
              inactif: !peutOuvrirDansTerminal(agent),
              faire: () => void ouvrirDansTerminal(agent)
            }
          ]
        : []),
      ...(adresse
        ? [
            {
              libelle: 'Envoyer les clics droits au terminal',
              icone: 'terminal',
              coche: !!t?.clicsDroitsAuProgramme,
              faire: () =>
                void window.berger.demander('berger:clics-droits', {
                  adresse,
                  auProgramme: !t?.clicsDroitsAuProgramme
                })
            }
          ]
        : []),
      'separateur',
      {
        libelle: 'Fermer le panneau',
        raccourci: '⇧⌘W',
        icone: 'x',
        faire: () => actionPanneau({ type: 'panneau.fermer' })
      }
    ])
  })
  return p
}

// Tirer la coupure entre deux enfants d'un conteneur : les poids changent à
// l'écran, et partent au core au relâchement.
function brancherCoupure(
  coupure: HTMLElement,
  boite: HTMLElement,
  conteneur: Conteneur,
  i: number,
  space: VueSpace,
  onglet: VueOnglet
): void {
  // Le double clic remet les deux panneaux de part et d'autre à égalité.
  coupure.addEventListener('dblclick', (ev) => {
    ev.preventDefault()
    void window.berger.demander('berger:structure', {
      type: 'panneau.poids',
      space: space.id,
      onglet: onglet.id,
      conteneur: conteneur.id,
      poids: egaliserCoupure(conteneur, i)
    })
  })
  coupure.addEventListener('mousedown', (ev) => {
    ev.preventDefault()
    const horizontal = conteneur.type === 'row'
    const enfants = [...boite.children].filter(
      (c) => !(c as HTMLElement).classList.contains('coupure')
    ) as HTMLElement[]
    const tailles = enfants.map((c) =>
      horizontal ? c.getBoundingClientRect().width : c.getBoundingClientRect().height
    )
    const total = conteneur.children.reduce((s, c) => s + poidsDe(c), 0)
    const depart = horizontal ? ev.clientX : ev.clientY
    const somme = tailles[i] + tailles[i + 1]
    let actuelles = [...tailles]
    let bouge = false
    const bouger = (m: MouseEvent): void => {
      bouge = true
      const d = (horizontal ? m.clientX : m.clientY) - depart
      const a = Math.min(somme - 40, Math.max(40, tailles[i] + d))
      actuelles = [...tailles]
      actuelles[i] = a
      actuelles[i + 1] = somme - a
      enfants.forEach((c, j) => (c.style.flexGrow = String(actuelles[j])))
    }
    const lacher = (): void => {
      window.removeEventListener('mousemove', bouger)
      window.removeEventListener('mouseup', lacher)
      // Un simple clic (ou le début d'un double clic) ne change rien.
      if (!bouge) return
      const px = actuelles.reduce((s, x) => s + x, 0) || 1
      const poids = actuelles.map((x) => Number(((x / px) * total).toFixed(4)))
      void window.berger.demander('berger:structure', {
        type: 'panneau.poids',
        space: space.id,
        onglet: onglet.id,
        conteneur: conteneur.id,
        poids
      })
    }
    window.addEventListener('mousemove', bouger)
    window.addEventListener('mouseup', lacher)
  })
}

// Les côtés d'un panneau qui touchent le bord du cadre : seuls ces coins-là
// sont arrondis sur le contour du panneau choisi.
type Bords = { haut: boolean; bas: boolean; gauche: boolean; droite: boolean }
const TOUS_LES_BORDS: Bords = { haut: true, bas: true, gauche: true, droite: true }

function coins(b: Bords): string {
  const r = (x: boolean): string => (x ? '8px' : '0')
  return [b.haut && b.gauche, b.haut && b.droite, b.bas && b.droite, b.bas && b.gauche]
    .map(r)
    .join(' ')
}

function dessinerNoeud(
  n: Noeud,
  space: VueSpace,
  onglet: VueOnglet,
  bords: Bords = TOUS_LES_BORDS
): HTMLElement {
  if (n.type === 'block') {
    const p = dessinerPanneau(space, onglet, n)
    p.style.setProperty('--coins', coins(bords))
    return p
  }
  const boite = document.createElement('div')
  boite.className = `noeud ${n.type}`
  boite.dataset['id'] = n.id
  // Des poids dont la somme est sous 1 ne rempliraient pas la place : on les
  // ramène en proportions (sur 100).
  const total = (n.children ?? []).reduce((s, c) => s + poidsDe(c), 0) || 1
  const nb = (n.children ?? []).length
  ;(n.children ?? []).forEach((enfant, i) => {
    const premier = i === 0
    const dernier = i === nb - 1
    const bordsEnfant: Bords =
      n.type === 'row'
        ? { ...bords, gauche: bords.gauche && premier, droite: bords.droite && dernier }
        : { ...bords, haut: bords.haut && premier, bas: bords.bas && dernier }
    if (i > 0) {
      const coupure = document.createElement('div')
      coupure.className = 'coupure'
      brancherCoupure(coupure, boite, n, i - 1, space, onglet)
      boite.append(coupure)
    }
    const el = dessinerNoeud(enfant, space, onglet, bordsEnfant)
    el.style.flex = `${(poidsDe(enfant) / total) * 100} 1 0`
    boite.append(el)
  })
  return boite
}

function adressesAffichees(onglet: VueOnglet): string[] {
  const blocs = feuilles(onglet.racine)
  const agrandi = blocs.find((b) => b.id === etat().agrandi[onglet.id])
  return (agrandi ? [agrandi] : blocs).flatMap((b) => {
    const a = adresseDuBloc(b)
    return a ? [a] : []
  })
}

export function adressesDeLOngletAffiche(): Set<string> {
  const o = ongletTerminal()
  return new Set(o ? adressesAffichees(o.onglet) : [])
}

let dernierClavier = ''

export function dessinerOnglet(space: VueSpace, onglet: VueOnglet): void {
  const e = etat()
  const blocs = feuilles(onglet.racine)
  const agrandi = blocs.find((b) => b.id === e.agrandi[onglet.id])
  const vivants = blocs.map((b) => {
    const a = b.content?.terminal
    return a ? `${a}:${e.vue.terminaux[a]?.vivant ? 1 : 0}:${raisonArret(a) ?? ''}` : ''
  })
  // La conversation d'un panneau d'agent (props.session) ne change pas son dessin.
  const racineDessin = JSON.stringify(onglet.racine, (k, v) => (k === 'session' ? undefined : v))
  const sig = JSON.stringify([space.id, onglet.id, racineDessin, agrandi?.id, vivants])
  if (sig !== signature) {
    signature = sig
    const racine = agrandi
      ? dessinerPanneau(space, onglet, agrandi)
      : dessinerNoeud(onglet.racine, space, onglet)
    racine.style.flex = '1 1 0'
    zone().replaceChildren(racine)
  } else {
    for (const p of zone().querySelectorAll<HTMLElement>('.panneau')) {
      const bloc = blocs.find((b) => b.id === p.dataset['panneau'])
      if (bloc) remplirBandeau(p.querySelector('.bandeau')!, bloc)
    }
  }
  oublierVuesAgentSauf(new Set(adressesAffichees(onglet)))
  oublierChoixSauf(
    new Set(blocs.filter((b) => lirePanneau(b.content).genre === 'nouveau').map((b) => b.id))
  )
  for (const p of zone().querySelectorAll<HTMLElement>('.panneau')) {
    const bloc = blocs.find((b) => b.id === p.dataset['panneau'])
    const a = bloc ? adresseDuBloc(bloc) : null
    if (a) poserVueAgent(p.querySelector('.corps')!, a)
  }
  const clavier = panneauClavier(onglet)
  for (const p of zone().querySelectorAll<HTMLElement>('.panneau'))
    p.classList.toggle('clavier', p.dataset['panneau'] === clavier?.id)
  // Le clavier va au terminal du panneau choisi quand ce choix change.
  const adresse = clavier ? (adresseDuBloc(clavier) ?? undefined) : undefined
  const agent = !!adresse && enVueAgent(adresse)
  // Le genre compte : un écran de choix devenu terminal ou agent reprend le clavier.
  const genre = clavier ? lirePanneau(clavier.content).genre : ''
  const cle = `${onglet.id}/${clavier?.id}/${genre}/${agent}`
  // Un écran de choix prend le clavier : Entrée lance le terminal.
  if (clavier && genre === 'nouveau' && cle !== dernierClavier) {
    if (!dialogueOuvert()) donnerClavierChoix(clavier.id)
    dernierClavier = cle
  }
  if (cle !== dernierClavier && adresse) {
    const actif = document.activeElement
    // Un dialogue ouvert ou un champ de saisie gardent le clavier.
    const occupe = dialogueOuvert() || (actif instanceof HTMLInputElement && actif.id !== 'filtre')
    // Claude vient de se fermer sous la frappe : le clavier ne passe pas au shell.
    const perdue =
      !agent &&
      !terminalChoisi(adresse) &&
      dernierClavier === `${onglet.id}/${clavier?.id}/${genre}/true`
    if (!occupe && agent) donnerClavierAgent(adresse)
    else if (perdue) (actif as HTMLElement | null)?.blur()
    else if (!occupe && !aLeClavier(adresse)) donnerClavier(adresse)
    dernierClavier = cle
  }
}

export function viderZoneTerminaux(): void {
  signature = ''
  dernierClavier = ''
  oublierVuesAgentSauf(new Set())
  zone().replaceChildren()
}

// Après un changement d'onglet, le clavier repart au panneau choisi.
export function oublierClavier(): void {
  dernierClavier = ''
}

export async function actionPanneau(
  a: Extract<ActionClavier, { type: `panneau.${string}` }>
): Promise<void> {
  const o = ongletTerminal()
  if (!o) return
  const { space, onglet } = o
  const bloc = panneauClavier(onglet)
  if (!bloc) return
  switch (a.type) {
    case 'panneau.diviser': {
      const r = await window.berger.demander<{ panneau?: string; erreur?: string }>(
        'berger:structure',
        {
          type: 'panneau.diviser',
          space: space.id,
          onglet: onglet.id,
          panneau: bloc.id,
          sens: a.sens,
          dossier: dossierDuClavier(space, onglet)
        }
      )
      if (r.panneau) {
        const nouveau = r.panneau
        changer((e) => {
          e.focus[onglet.id] = nouveau
          delete e.agrandi[onglet.id]
        })
      }
      return
    }
    case 'panneau.fermer': {
      const suivant =
        (['left', 'up', 'right', 'down'] as const)
          .map((d) => voisin(onglet.racine, bloc.id, d))
          .find((x) => x !== null) ?? null
      // Le seul panneau du seul onglet : le fermer ferme le space, on demande.
      if (!suivant && space.onglets.length === 1) {
        const r = await window.berger.demander<number>('berger:question', {
          message: `Fermer le dernier panneau ferme aussi le space « ${space.nom} ». Continuer ?`,
          boutons: ['Fermer', 'Annuler'],
          defaut: 1,
          annuler: 1
        })
        if (r !== 0) return
      }
      // Un agent qui travaille ou attend une réponse : on demande avant de l'arrêter.
      const agent = adresseDuBloc(bloc)
      const t = agent && agent !== bloc.content?.terminal ? etat().vue.terminaux[agent] : undefined
      if (t && (t.agent === 'travail' || t.agent === 'attente')) {
        const r = await window.berger.demander<number>('berger:question', {
          message: 'Arrêter cet agent ?',
          detail: 'Fermer le panneau arrête son Claude ; la conversation se reprendra ailleurs.',
          boutons: ['Arrêter', 'Annuler'],
          defaut: 1,
          annuler: 1
        })
        if (r !== 0) return
      }
      if (suivant) changer((e) => (e.focus[onglet.id] = suivant))
      await window.berger.demander('berger:structure', {
        type: 'panneau.fermer',
        space: space.id,
        onglet: onglet.id,
        panneau: bloc.id,
        terminal: bloc.content?.terminal
      })
      return
    }
    case 'panneau.agrandir':
      changer((e) => {
        if (e.agrandi[onglet.id] === bloc.id) delete e.agrandi[onglet.id]
        else e.agrandi[onglet.id] = bloc.id
      })
      return
    case 'panneau.aller': {
      const v = voisin(onglet.racine, bloc.id, a.direction)
      if (v)
        changer((e) => {
          e.focus[onglet.id] = v
          if (e.agrandi[onglet.id]) e.agrandi[onglet.id] = v
        })
      return
    }
    case 'panneau.echanger': {
      const v = voisin(onglet.racine, bloc.id, a.direction)
      if (v)
        await window.berger.demander('berger:structure', {
          type: 'panneau.echanger',
          space: space.id,
          onglet: onglet.id,
          a: bloc.id,
          b: v
        })
      return
    }
  }
}
