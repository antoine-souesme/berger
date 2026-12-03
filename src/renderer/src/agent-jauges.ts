// Sous le champ de message : le modèle et son effort, puis les jauges contexte, 5 h, semaine. Sans
// valeur, la jauge est absente ; une vieille valeur est grisée avec son âge.
import { AGE_MAX, texteAge, type Jauge, type Jauges } from '../../shared/jauges'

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
  g.title = `${nom} : ${pct} %${remise}`
  const libelle = document.createElement('span')
  libelle.textContent = nom
  const barre = document.createElement('span')
  barre.className = 'agent-barre'
  const plein = document.createElement('span')
  plein.style.width = `${Math.min(100, pct)}%`
  barre.append(plein)
  const valeur = document.createElement('span')
  valeur.textContent = `${pct} %` + (vieille ? ` · ${texteAge(j.age)}` : '')
  g.append(libelle, barre, valeur)
  return [g]
}

function reglage(nom: string, valeur: string | null): HTMLElement[] {
  if (!valeur) return []
  const s = document.createElement('span')
  s.className = 'agent-modele'
  s.title = `${nom} : ${valeur}`
  s.textContent = valeur
  return [s]
}

export function remplirJauges(el: HTMLElement, j: Jauges | null): void {
  const contenu = j
    ? [
        ...reglage('Modèle', j.modele),
        ...reglage('Effort', j.effort),
        ...jauge('Contexte', j.contexte, ROUGE),
        ...jauge('5 h', j.cinqHeures, null),
        ...jauge('Semaine', j.semaine, null)
      ]
    : []
  el.hidden = !contenu.length
  el.replaceChildren(...contenu)
}
