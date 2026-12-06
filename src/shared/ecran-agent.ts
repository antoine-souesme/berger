// Les modes, modèles et efforts proposés sous le champ de la vue agent ; et l'écran de
// Claude Code lancé dans un terminal : son mode, ses listes du modèle et de l'effort
// (vues dans la version 2.1.335 ; le mode revu en 2.1.336), son champ de message.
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

// Le mode tel qu'il s'écrit sous le champ de Claude Code en terminal.
export type ModeEcran = 'manuel' | 'modifications' | 'plan' | 'auto' | 'sans-limite'

const MODES_ECRAN: { id: ModeEcran; hote: ModeHote; ecran: RegExp }[] = [
  { id: 'manuel', hote: 'default', ecran: /\bmanual mode on\b/ },
  { id: 'modifications', hote: 'acceptEdits', ecran: /\baccept edits on\b/ },
  { id: 'plan', hote: 'plan', ecran: /\bplan mode on\b/ },
  { id: 'auto', hote: 'auto', ecran: /\bauto mode on\b/ },
  { id: 'sans-limite', hote: 'bypassPermissions', ecran: /\bbypass permissions on\b/ }
]

// La vue montre et choisit les modes de l'hôte ; l'écran a les siens.
export const modeHoteDe = (m: ModeEcran): ModeHote => MODES_ECRAN.find((x) => x.id === m)!.hote
export const modeEcranDe = (m: string): ModeEcran | null =>
  MODES_ECRAN.find((x) => x.hote === m)?.id ?? null

const lignesUtiles = (ecran: string): string[] => ecran.split('\n').filter((l) => l.trim())

// Écrit tout en bas, sous le champ de message.
export function lireMode(ecran: string): ModeEcran | null {
  const bas = lignesUtiles(ecran).slice(-4).reverse()
  for (const l of bas) {
    if (!/^\s*[⏵⏸]/.test(l)) continue
    const m = MODES_ECRAN.find((x) => x.ecran.test(l))
    if (m) return m.id
  }
  return null
}

// Les lignes du dernier panneau ouvert (`▔▔▔`) s'il porte ce titre et finit l'écran.
function panneau(ecran: string, titre: RegExp): string[] | null {
  const l = lignesUtiles(ecran)
  const haut = l.findLastIndex((x) => /^\s*▔{10,}/.test(x))
  if (haut < 0 || !titre.test(l[haut + 1] ?? '')) return null
  const p = l.slice(haut + 1)
  // Le bas passe à la ligne dans un panneau étroit.
  return /Esc to cancel$/.test(deplier(p)) ? p : null
}
const deplier = (l: string[]): string => l.join(' ').replace(/\s+/g, ' ').trim()
const pourLaSession = (p: string[]): boolean => /\bs to use this session only\b/.test(deplier(p))

// Une de ces listes est à l'écran, même si on n'a pas su la lire.
export function listeOuverte(ecran: string): boolean {
  const l = lignesUtiles(ecran)
  const haut = l.findLastIndex((x) => /^\s*▔{10,}/.test(x))
  return haut >= 0 && /^\s*(Select model|Switch model\?|Effort)\s*$/.test(l[haut + 1] ?? '')
}

export type ListeModeles = { lignes: { nom: string; curseur: boolean }[]; session: boolean }

export function lireListeModeles(ecran: string): ListeModeles | null {
  const p = panneau(ecran, /^\s*Select model\s*$/)
  if (!p) return null
  const lignes = p.flatMap((l) => {
    const m = /^\s*(❯)?\s*\d\.\s+(.+?)(?:\s{2,}.*)?$/.exec(l)
    return m ? [{ nom: m[2].replace(/\s*✔$/, ''), curseur: !!m[1] }] : []
  })
  if (!lignes.some((x) => x.curseur)) return null
  return { lignes, session: pourLaSession(p) }
}

// De combien de lignes descendre (négatif : monter) ; null si absent.
export function versModele(l: ListeModeles, famille: string): number | null {
  const ici = l.lignes.findIndex((x) => x.curseur)
  const la = l.lignes.findIndex((x) => x.nom.toLowerCase().startsWith(famille.toLowerCase()))
  return ici < 0 || la < 0 ? null : la - ici
}

// « Switch model? » : la conversation sera relue par le nouveau modèle.
export function confirmeModele(ecran: string, famille: string): boolean {
  const p = panneau(ecran, /^\s*Switch model\?\s*$/)
  return !!p && new RegExp(`❯ 1\\. Yes, switch to ${famille}\\b`, 'i').test(deplier(p))
}

// Le niveau sous le repère ▲, et ceux que ce modèle propose.
export function lireEffort(
  ecran: string
): { niveau: string; niveaux: string[]; session: boolean } | null {
  const p = panneau(ecran, /^\s*Effort\s*$/)
  if (!p) return null
  const i = p.findIndex((l) => l.includes('▲'))
  const noms = p[i + 1]
  if (i < 0 || !noms) return null
  const x = p[i].indexOf('▲')
  const places = [...noms.matchAll(/\b(low|medium|high|xhigh|max)\b/g)].map((m) => ({
    nom: m[1],
    ecart: Math.abs(m.index + m[1].length / 2 - 0.5 - x)
  }))
  if (!places.length) return null
  const niveau = places.reduce((a, b) => (b.ecart < a.ecart ? b : a)).nom
  return {
    niveau,
    niveaux: places.map((q) => q.nom),
    session: pourLaSession(p)
  }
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
