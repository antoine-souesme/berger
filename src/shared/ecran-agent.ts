// Les modes, modèles et efforts proposés sous le champ de la vue agent, et le champ
// de message de Claude Code lu à l'écran (seulement pour ne pas effacer un brouillon
// avant de taper `/exit` dans un Claude lancé en terminal).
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

// Le champ de message de Claude, entre ses deux traits (`───`), le plus bas à
// l'écran : son texte, lignes jointes, ou « file » quand il propose de reprendre
// les messages en attente. Null s'il n'est pas à l'écran.
export function lireChampClaude(ecran: string): { texte: string; file: boolean } | null {
  const l = ecran.split('\n')
  const bas = l.findLastIndex((x) => /^\s*─{10,}/.test(x))
  const haut = l.slice(0, bas).findLastIndex((x) => /^\s*─{10,}/.test(x))
  if (haut < 0 || !/^❯/.test(l[haut + 1] ?? '')) return null
  const lignes = l
    .slice(haut + 1, bas)
    .map((x, i) => (i === 0 ? x.replace(/^❯ ?/, '') : x.replace(/^ {2}/, '')))
  const texte = lignes.join('\n').trimEnd()
  if (/^Press up to edit queued messages$/.test(texte.trim())) return { texte: '', file: true }
  return { texte, file: false }
}
