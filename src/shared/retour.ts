// Le retour en arrière d'un panneau d'agent (double Échap de Claude Code) : le point de
// coupure dans le journal, et ce que dit la carte qui propose le retour.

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

// « 3 fichiers modifiés depuis (+12 −40) » ; aussi pour la note après « Restaurer le code ».
export function modifies(a: ApercuRetour): string {
  const n = a.filesChanged?.length ?? 0
  return `${n} fichier${n > 1 ? 's' : ''} modifié${n > 1 ? 's' : ''} depuis (+${a.insertions ?? 0} −${a.deletions ?? 0})`
}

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

// Claude refuse le point de coupure : la conversation reste telle quelle, sans nouvel essai
// (le refus est le même à chaque fois).
export const estRefusCoupure = (message: string): boolean =>
  message.includes('Resume rejected by --resume-drops-turn:')
