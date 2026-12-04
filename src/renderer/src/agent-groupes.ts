// Les actions qui se suivent partagent une carte repliée : son en-tête dit
// combien, de quelles sortes, et ce qui tourne en ce moment.
import type { Element } from '../../shared/conversation'
import {
  estModification,
  groupable,
  nombreActions,
  resumeGroupe,
  resumeModifs
} from '../../shared/groupes-actions'
import { icone, roue } from './icones'

type Outil = Extract<Element, { type: 'outil' }>

export const ICONES_OUTILS: Record<string, string> = {
  Bash: 'terminal',
  Read: 'file',
  Edit: 'pencil',
  Write: 'file-plus',
  Grep: 'search',
  Glob: 'search',
  WebSearch: 'globe',
  WebFetch: 'globe',
  Agent: 'bot',
  Task: 'bot',
  Skill: 'puzzle'
}
export const dessinOutil = (nom: string): string => ICONES_OUTILS[nom] ?? 'wrench'

export function marqueFin(e: Outil): SVGElement {
  if (e.resultat === null) return roue('var(--jaune)')
  const svg = e.erreur ? icone('x', 'var(--rouge)', 13) : icone('check', 'var(--vert)', 13)
  for (const p of svg.querySelectorAll('path')) p.setAttribute('pathLength', '1')
  return svg
}

const el = (tag: string, classe: string, texte = ''): HTMLElement => {
  const e = document.createElement(tag)
  e.className = classe
  e.textContent = texte
  return e
}

function creerGroupe(): HTMLElement {
  const g = el('div', 'agent-outil agent-groupe')
  const d = document.createElement('details')
  const s = document.createElement('summary')
  const chevron = icone('chevron-right', 'var(--gris)', 12)
  chevron.classList.add('chevron')
  s.append(
    icone('wrench', 'var(--gris-clair)'),
    el('span', 'agent-groupe-nombre'),
    el('span', 'agent-resume'),
    chevron,
    el('span', 'agent-fin')
  )
  d.append(s, el('div', 'agent-groupe-liste'))
  g.append(d)
  return g
}

const liste = (g: HTMLElement): HTMLElement =>
  g.querySelector(':scope > details > .agent-groupe-liste')!

// Les modifications de fichiers qui se suivent : une ligne repliée « Modifié
// 3 fichiers +18 −3 », qui déplie leurs diffs.
function creerModifs(): HTMLElement {
  const g = el('div', 'agent-modifs')
  const d = document.createElement('details')
  const s = document.createElement('summary')
  const chevron = icone('chevron-right', 'var(--gris)', 12)
  chevron.classList.add('chevron')
  // L'icône d'abord, sur le trait des étapes.
  s.append(
    icone('pencil', 'var(--gris-clair)'),
    el('span', 'agent-modifs-verbe'),
    el('span', 'agent-modifs-cible'),
    el('span', 'agent-comptes-diff'),
    chevron,
    el('span', 'agent-fin')
  )
  d.append(s, el('div', 'agent-groupe-liste'))
  g.append(d)
  return g
}

function majModifs(g: HTMLElement, elements: Map<string, Element>): void {
  const outils = [...liste(g).children].flatMap((n) => {
    const e = elements.get((n as HTMLElement).dataset['id'] ?? '')
    return e?.type === 'outil' ? [e] : []
  })
  if (!outils.length) return
  // Une modification ratée ne compte pas, sauf s'il n'y a qu'elles.
  const faites = outils.filter((o) => !o.erreur)
  const r = resumeModifs(faites.length ? faites : outils)
  const s = g.querySelector<HTMLElement>(':scope > details > summary')!
  s.querySelector('.agent-modifs-verbe')!.textContent = r.verbe
  s.querySelector('.agent-modifs-cible')!.textContent = r.cible
  const comptes = s.querySelector('.agent-comptes-diff')!
  comptes.replaceChildren(
    ...(r.plus ? [el('span', 'plus', `+${r.plus}`)] : []),
    ...(r.moins ? [el('span', 'moins', `−${r.moins}`)] : [])
  )
  // Seulement pendant l'écriture, ou après un échec : une roue ou une croix.
  const enCours = outils.find((o) => o.resultat === null)
  const echec = outils.find((o) => o.erreur)
  const etat = enCours ? 'cours' : echec ? 'echec' : 'fini'
  if (g.dataset['etat'] !== etat) {
    g.dataset['etat'] = etat
    s.querySelector('.agent-fin')!.replaceChildren(
      ...(enCours || echec ? [marqueFin((enCours ?? echec)!)] : [])
    )
  }
}

// Un outil qui vient d'être dessiné rejoint le groupe juste avant lui, ou forme
// un groupe avec l'action qui le précède. Une modification rejoint la ligne
// des modifications juste avant, ou en ouvre une.
export function rangerOutil(n: HTMLElement, e: Outil, elements: Map<string, Element>): void {
  n.dataset['id'] = e.id
  if (estModification(e) && !e.parMoi) {
    const avant = n.previousElementSibling as HTMLElement | null
    const g = avant?.classList.contains('agent-modifs') ? avant : creerModifs()
    if (g !== avant) n.before(g)
    liste(g).append(n)
    majModifs(g, elements)
    return
  }
  if (!groupable(e)) return
  n.dataset['groupable'] = '1'
  const avant = n.previousElementSibling as HTMLElement | null
  if (avant?.classList.contains('agent-groupe')) {
    liste(avant).append(n)
    majGroupe(avant, elements)
  } else if (avant?.dataset['groupable']) {
    const g = creerGroupe()
    avant.before(g)
    liste(g).append(avant, n)
    majGroupe(g, elements)
  }
}

// L'outil a changé (fini, échoué) : l'en-tête de son groupe suit.
export function majGroupeDe(n: HTMLElement, elements: Map<string, Element>): void {
  const g = n.parentElement?.closest<HTMLElement>('.agent-groupe, .agent-modifs')
  if (g?.classList.contains('agent-modifs')) majModifs(g, elements)
  else if (g) majGroupe(g, elements)
}

export function majGroupe(g: HTMLElement, elements: Map<string, Element>): void {
  const outils = [...liste(g).children].flatMap((n) => {
    const e = elements.get((n as HTMLElement).dataset['id'] ?? '')
    return e?.type === 'outil' ? [e] : []
  })
  if (!outils.length) return
  const s = g.querySelector<HTMLElement>(':scope > details > summary')!
  const enCours = outils.filter((o) => o.resultat === null).at(-1)
  const echecs = outils.filter((o) => o.erreur)
  const dernier = enCours ?? outils.at(-1)!
  s.querySelector('.agent-groupe-nombre')!.textContent = nombreActions(outils.length)
  s.querySelector('.agent-resume')!.textContent = enCours
    ? enCours.resume || enCours.nom
    : resumeGroupe(outils.map((o) => o.nom))
  const dessin = dessinOutil(dernier.nom)
  if (g.dataset['icone'] !== dessin) {
    g.dataset['icone'] = dessin
    // Comme une action seule, l'icône est enfant du résumé : elle s'anime pareil.
    s.children[0].replaceWith(icone(dessin, 'var(--gris-clair)'))
  }
  // La marque n'est refaite que si l'état change : la roue ne repart pas.
  const etat = enCours ? 'cours' : echecs.length ? 'echec' : 'fini'
  if (g.dataset['etat'] !== etat) {
    g.dataset['etat'] = etat
    s.querySelector('.agent-fin')!.replaceChildren(marqueFin(enCours ?? echecs.at(-1) ?? dernier))
  }
  g.classList.toggle('en-cours', !!enCours)
  // Une erreur se montre : le groupe s'ouvre, une fois par erreur nouvelle.
  if (echecs.length > Number(g.dataset['echecs'] ?? 0)) g.querySelector('details')!.open = true
  g.dataset['echecs'] = String(echecs.length)
}

// Après un ménage du fil : les groupes vidés s'en vont, les autres se recomptent.
export function nettoyerGroupes(fil: HTMLElement, elements: Map<string, Element>): void {
  for (const g of fil.querySelectorAll<HTMLElement>(':scope > .agent-groupe')) {
    if (!liste(g).children.length) g.remove()
    else majGroupe(g, elements)
  }
  for (const g of fil.querySelectorAll<HTMLElement>(':scope > .agent-modifs')) {
    if (!liste(g).children.length) g.remove()
    else majModifs(g, elements)
  }
}

// Le groupe où Claude travaille est ouvert ; il se replie quand Claude passe à
// autre chose (un texte le suit, ou le tour est fini). Seuls ces changements
// le touchent : un groupe fermé à la main pendant le travail le reste. Une
// erreur le garde ouvert.
export function suivreGroupesActifs(fil: HTMLElement, travaille: boolean): void {
  for (const g of fil.querySelectorAll<HTMLElement>(':scope > .agent-groupe')) {
    let apres = g.nextElementSibling as HTMLElement | null
    while (apres && (apres.hidden || apres.classList.contains('en-attente')))
      apres = apres.nextElementSibling as HTMLElement | null
    const actif = travaille && !apres
    if (g.dataset['actif'] === String(actif)) continue
    g.dataset['actif'] = String(actif)
    const d = g.querySelector<HTMLDetailsElement>(':scope > details')!
    if (actif) d.open = true
    else if (g.dataset['etat'] !== 'echec') d.open = false
  }
}
