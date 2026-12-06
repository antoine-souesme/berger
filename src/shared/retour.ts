// Le retour en arrière d'un panneau d'agent (double Échap de Claude Code) : le point de
// coupure dans le journal, et ce que dit la carte qui propose le retour.
import { decouperMessage } from './agent-fichiers'
import { echapperChemin } from './depot'

// La forme de `RewindFilesResult` de l'Agent SDK.
export type ApercuRetour = {
  canRewind: boolean
  error?: string
  filesChanged?: string[]
  insertions?: number
  deletions?: number
}
export type QuoiRetour = 'les-deux' | 'conversation' | 'code'

const TITRE_MAX = 60

// Le point de coupure : l'entrée du journal juste avant le message choisi (son `parentUuid`),
// la dernière gardée. Null pour le premier message (rien à garder) ou un message absent.
export function pointDeRetour(lignes: unknown[], uuid: string): string | null {
  for (const l of lignes) {
    if (!l || typeof l !== 'object') continue
    const e = l as { uuid?: unknown; parentUuid?: unknown }
    if (e.uuid !== uuid) continue
    return typeof e.parentUuid === 'string' && e.parentUuid ? e.parentUuid : null
  }
  return null
}

const aDuCode = (a: ApercuRetour | null): boolean =>
  !!a?.canRewind && (a.filesChanged === undefined || a.filesChanged.length > 0)

export function choixRetour(
  a: ApercuRetour | null
): { quoi: QuoiRetour | 'annuler'; libelle: string }[] {
  const code = aDuCode(a)
  return [
    ...(code
      ? [{ quoi: 'les-deux' as const, libelle: 'Restaurer le code et la conversation' }]
      : []),
    { quoi: 'conversation' as const, libelle: 'Restaurer la conversation' },
    ...(code ? [{ quoi: 'code' as const, libelle: 'Restaurer le code' }] : []),
    { quoi: 'annuler' as const, libelle: 'Annuler' }
  ]
}

const lignes = (a: ApercuRetour): string => `(+${a.insertions ?? 0} −${a.deletions ?? 0})`

// « 3 fichiers modifiés depuis (+12 −40) ».
function modifies(a: ApercuRetour): string {
  const n = a.filesChanged?.length ?? 0
  return `${n} fichier${n > 1 ? 's' : ''} modifié${n > 1 ? 's' : ''} depuis ${lignes(a)}`
}

// La note du fil après « Restaurer le code » (d'après l'aperçu : le vrai retour ne le dit pas).
export const noteRestaures = (a: ApercuRetour): string =>
  `Fichiers restaurés : ${a.filesChanged?.length ?? 0} ${lignes(a)}`

export function resumeRetour(
  texte: string,
  a: ApercuRetour | null
): { titre: string; detail: string } {
  const ligne = texte.replace(/\s+/g, ' ').trim()
  const debut = ligne.length > TITRE_MAX ? ligne.slice(0, TITRE_MAX - 1) + '…' : ligne
  const titre = `Revenir à « ${debut} »`
  if (a && !a.canRewind && a.error) return { titre, detail: a.error }
  if (!aDuCode(a)) return { titre, detail: 'Aucun fichier à restaurer' }
  return { titre, detail: modifies(a!) }
}

// L'erreur de l'hôte quand Claude refuse le point de coupure.
export const REFUS_COUPURE = 'Claude a refusé de revenir à ce message.'

// Claude refuse le point de coupure : la conversation reste telle quelle, sans nouvel essai
// (le refus est le même à chaque fois).
export const estRefusCoupure = (message: string): boolean =>
  message.includes('Resume rejected by --resume-drops-turn:')

// Le message choisi, remis dans le champ après le retour de la conversation : ses fichiers
// joints (les chemins de tête) à part, le reste en texte. Une image collée sans chemin
// (`[Image #1]`) ne se retrouve pas.
export function brouillonDuMessage(texte: string): { texte: string; chemins: string[] } {
  const { fichiers, morceaux } = decouperMessage(texte)
  const reste = morceaux
    .map((m) => (typeof m === 'string' ? m : echapperChemin(m.chemin)))
    .join('')
    .replace(/\[Image #\d+\]/g, '')
    .trim()
  return { texte: reste, chemins: fichiers }
}

// Une conversation coupée que Claude n'a pas encore copiée (il ne l'écrit qu'au premier
// message) : la vue lit l'ancienne jusqu'au point de coupure compris, rien après.
// `atteinte` : le point a déjà été lu (lectures précédentes du même journal).
export function couperLignes(
  lignes: string[],
  coupe: string | null,
  atteinte: boolean
): { lignes: string[]; atteinte: boolean } {
  if (!coupe) return { lignes, atteinte }
  if (atteinte) return { lignes: [], atteinte }
  const marque = `"uuid":"${coupe}"`
  const i = lignes.findIndex((l) => l.includes(marque) && uuidDe(l) === coupe)
  return i < 0 ? { lignes, atteinte: false } : { lignes: lignes.slice(0, i + 1), atteinte: true }
}

function uuidDe(ligne: string): unknown {
  try {
    return (JSON.parse(ligne) as { uuid?: unknown } | null)?.uuid
  } catch {
    return undefined
  }
}

// Le retour choisi : le code d'abord (rien d'autre ne bouge s'il échoue), puis la
// conversation. Si elle échoue après le code, l'erreur dit que les fichiers sont revenus.
export async function enchainerRetour(
  quoi: QuoiRetour,
  faire: { code(): Promise<ApercuRetour>; conversation(): Promise<void> }
): Promise<void> {
  if (quoi !== 'conversation') {
    const r = await faire.code()
    if (!r?.canRewind) throw new Error(r?.error || 'Les fichiers n’ont pas pu revenir.')
  }
  if (quoi === 'code') return
  try {
    await faire.conversation()
  } catch (e) {
    if (quoi === 'conversation') throw e
    throw new Error(`Le code est revenu, mais pas la conversation : ${(e as Error).message}`, {
      cause: e
    })
  }
}
