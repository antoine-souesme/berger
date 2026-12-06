// Sous le champ de message : le modèle et son effort, puis les jauges contexte, 5 h, semaine. Sans
// valeur, la jauge est absente ; une vieille valeur est grisée, son âge dans la bulle.
import { EFFORTS, MODELES, MODES, MODES_PROPOSES, nomModele } from '../../shared/ecran-agent'
import type { ModeHote } from '../../shared/hote'
import { ouvrirMenu } from './menus'
import { AGE_MAX, texteAge, type Jauge, type Jauges } from '../../shared/jauges'
import type { Artefact } from '../../shared/conversation'

const ROUGE = 50

function jauge(nom: string, j: Jauge | null, rougeAuDela: number | null): HTMLElement[] {
  if (!j) return []
  const pct = Math.max(0, Math.floor(j.pct))
  const g = document.createElement('span')
  g.className = 'agent-jauge'
  const vieille = j.age > AGE_MAX
  g.classList.toggle('vieille', vieille)
  g.classList.toggle('rouge', rougeAuDela !== null && j.pct > rougeAuDela)
  const remise =
    j.remise === null
      ? ''
      : ` · remise à zéro ${new Date(j.remise).toLocaleString('fr-FR', { weekday: 'short', hour: '2-digit', minute: '2-digit' })}`
  const seuil = j.seuil === undefined ? '' : ` · résumé automatique à ${Math.round(j.seuil)} %`
  const age = vieille ? ` · relevé ${texteAge(j.age)}` : ''
  g.title = `${nom} : ${pct} %${seuil}${remise}${age}`
  const libelle = document.createElement('span')
  libelle.textContent = nom
  const barre = document.createElement('span')
  barre.className = 'agent-barre'
  const plein = document.createElement('span')
  plein.style.width = `${Math.min(100, pct)}%`
  barre.append(plein)
  // Le seuil du résumé automatique : un trait en travers de la barre.
  if (j.seuil !== undefined) {
    const trait = document.createElement('i')
    trait.className = 'seuil'
    trait.style.left = `${j.seuil}%`
    barre.append(trait)
  }
  const valeur = document.createElement('span')
  valeur.textContent = `${pct} %`
  g.append(libelle, barre, valeur)
  return [g]
}

export type Regler = (quoi: 'modele' | 'effort' | 'mode', valeur: string) => void
type Proposee = { valeur: string; libelle: string }

// Un réglage de la session : un clic ouvre ses choix, au-dessus.
function reglage(
  nom: string,
  quoi: Parameters<Regler>[0],
  valeur: string | null,
  proposees: Proposee[],
  estIci: (p: Proposee) => boolean,
  regler: Regler | null
): HTMLElement[] {
  if (!valeur) return []
  // Claude en terminal : montré, pas changé.
  if (!regler) {
    const s = document.createElement('span')
    s.className = 'agent-modele'
    s.title = `${nom} : ${valeur}`
    s.textContent = valeur
    return [s]
  }
  const b = document.createElement('button')
  b.type = 'button'
  b.className = 'agent-modele'
  b.dataset['quoi'] = quoi
  b.title = `${nom} : ${valeur}`
  b.textContent = valeur
  b.addEventListener('click', () => {
    const r = b.getBoundingClientRect()
    ouvrirMenu(
      r.left,
      // Au-dessus du bouton : une ligne de menu fait moins de 32 px.
      r.top - proposees.length * 32 - 14,
      proposees.map((p) => ({
        libelle: p.libelle,
        icone: ICONES[quoi],
        coche: estIci(p),
        faire: () => {
          if (!estIci(p)) regler(quoi, p.valeur)
        }
      })),
      nom
    )
  })
  return [b]
}
const ICONES = { modele: 'bot', effort: 'monitor', mode: 'pencil' }
const simple = (v: string): Proposee => ({ valeur: v, libelle: v })

export function remplirJauges(
  el: HTMLElement,
  j: Jauges | null,
  mode: ModeHote | null,
  regler: Regler | null, // null : Claude en terminal, rien ne se change d'ici
  miseAJour: string | null = null,
  relancer: () => void = () => {},
  artefact: Artefact | null = null
): void {
  const contenu = [
    ...reglage(
      'Modèle',
      'modele',
      j?.modele ? nomModele(j.modele) : null,
      MODELES,
      (p) => !!j?.modele?.toLowerCase().includes(p.valeur),
      regler
    ),
    ...reglage(
      'Effort',
      'effort',
      // L'hôte ne connaît l'effort qu'une fois choisi : avant, celui par défaut.
      j?.effort ?? (regler && j?.modele ? 'effort par défaut' : null),
      EFFORTS.map(simple),
      (p) => p.valeur === j?.effort,
      regler
    ),
    ...reglage(
      'Mode',
      'mode',
      MODES.find((m) => m.id === mode)?.libelle ?? null,
      MODES_PROPOSES.map((m) => ({ valeur: m.id, libelle: m.libelle })),
      (p) => p.valeur === mode,
      regler
    ),
    ...(j
      ? [
          ...jauge('Contexte', j.contexte, ROUGE),
          ...jauge('5 h', j.cinqHeures, null),
          ...jauge('Semaine', j.semaine, null)
        ]
      : []),
    ...pastilleMiseAJour(miseAJour, relancer),
    ...lienArtefact(artefact)
  ]
  el.hidden = !contenu.length
  el.replaceChildren(...contenu)
}

// Une version plus récente de Claude Code est installée : un clic le relance dessus.
function pastilleMiseAJour(version: string | null, relancer: () => void): HTMLElement[] {
  if (!version) return []
  const b = document.createElement('button')
  b.type = 'button'
  b.className = 'agent-maj'
  b.title = `Relancer Claude Code sur la version ${version} et garder la session`
  b.textContent = `Mise à jour ${version}`
  b.addEventListener('click', relancer)
  return [b]
}

// L'artefact lié à la conversation, comme Claude Code le montre : au bout de la
// ligne, ouvert dans le navigateur au clic.
function lienArtefact(a: Artefact | null): HTMLElement[] {
  if (!a) return []
  const b = document.createElement('button')
  b.type = 'button'
  b.className = 'agent-artefact'
  b.title = `Ouvrir l'artefact « ${a.titre} » dans le navigateur`
  const signe = document.createElement('span')
  signe.className = 'signe'
  signe.textContent = '⧉'
  const titre = document.createElement('span')
  titre.className = 'titre'
  titre.textContent = a.titre
  b.append(signe, titre)
  b.addEventListener('click', () => window.berger.envoyer('berger:ouvrir-lien', { url: a.url }))
  return [b]
}
