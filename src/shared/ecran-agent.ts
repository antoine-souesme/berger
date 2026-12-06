// Les modes, modèles et efforts proposés sous le champ de la vue agent.
import type { ModeHote } from './hote'

export const MODES: { id: ModeHote; libelle: string }[] = [
  { id: 'default', libelle: 'Manuel' },
  { id: 'acceptEdits', libelle: 'Modifications acceptées' },
  { id: 'plan', libelle: 'Plan' },
  { id: 'auto', libelle: 'Auto' },
  { id: 'bypassPermissions', libelle: 'Sans autorisation' }
]
// Ceux qu'on propose : jamais « sans autorisation ».
export const MODES_PROPOSES = MODES.filter((m) => m.id !== 'bypassPermissions')
// `valeur` : l'alias que Claude Code accepte pour changer de modèle.
export const MODELES = ['Opus', 'Fable', 'Sonnet', 'Haiku'].map((libelle) => ({
  valeur: libelle.toLowerCase(),
  libelle
}))
export const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max']

// « claude-opus-5-5[1m] » → « Opus 5.5 » ; un nom déjà lisible reste tel quel.
export function nomModele(id: string): string {
  const m = /^(?:claude-)?([a-z]+)((?:-\d{1,2})*)(?:-\d{8})?(?:\[.*\])?$/.exec(id)
  if (!m) return id
  const famille = m[1][0].toUpperCase() + m[1].slice(1)
  const version = m[2].slice(1).split('-').filter(Boolean).join('.')
  return version ? `${famille} ${version}` : famille
}
