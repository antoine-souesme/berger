// Règles pures des commandes que Claude a lancées en arrière-plan (`Bash` avec
// `run_in_background`) : leur lancement et leur fin se lisent dans le journal.
export type CommandeFond = {
  id: string
  description: string
  commande: string
  sortie: string // le fichier où Claude Code écrit sa sortie
  debut: number
}

const estObj = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v)
const chaine = (v: unknown): string => (typeof v === 'string' ? v : '')

// Le résultat d'un `Bash` lancé en arrière-plan porte son numéro et son fichier de sortie.
export function lancement(
  resultat: unknown,
  outil: { resume: string; detail: string },
  moment: number
): CommandeFond | null {
  if (!estObj(resultat)) return null
  const id = chaine(resultat['backgroundTaskId'])
  if (!/^[\w-]+$/.test(id)) return null
  const commande = outil.detail.trim()
  return {
    id,
    description: outil.resume.trim() || commande.split('\n')[0],
    commande,
    sortie: chaine(resultat['backgroundOutputPath']),
    debut: moment
  }
}

// `<task-notification><task-id>…</task-id>…<status>…</status>` : la tâche est finie.
export function tacheFinie(texte: string): string | null {
  if (!texte.trimStart().startsWith('<task-notification>')) return null
  if (!/<status>/.test(texte)) return null
  return /<task-id>([\w-]+)<\/task-id>/.exec(texte)?.[1] ?? null
}

// Celles qui tournent encore, les plus anciennes d'abord. `depuis` : démarrage du
// processus de Claude ; celles d'avant sont mortes avec l'ancien.
export function commandesEnCours(
  fonds: Record<string, CommandeFond> | undefined,
  depuis: number | null
): CommandeFond[] {
  return Object.values(fonds ?? {})
    .filter((c) => depuis === null || c.debut >= depuis)
    .sort((a, b) => a.debut - b.debut)
}
