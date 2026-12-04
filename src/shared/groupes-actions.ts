// Règles pures des groupes d'actions de la vue agent : les actions qui se
// suivent partagent une carte repliée, modifications de fichiers comprises
// (leur diff s'ouvre au clic).
const MODIFICATIONS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit'])

// Une commande lancée par Antoine avec « ! » reste à part.
export const groupable = (o: { parMoi?: true }): boolean => !o.parMoi

// Une modification de fichier : ses +/− comptent dans l'en-tête du groupe.
export const estModification = (o: { nom: string; diff: unknown }): boolean =>
  !!o.diff || MODIFICATIONS.has(o.nom)

const SORTES: { noms: string[]; un: string; plusieurs: string }[] = [
  { noms: ['Bash'], un: 'commande', plusieurs: 'commandes' },
  { noms: ['Read'], un: 'fichier lu', plusieurs: 'fichiers lus' },
  { noms: ['Edit', 'MultiEdit', 'NotebookEdit'], un: 'modification', plusieurs: 'modifications' },
  { noms: ['Write'], un: 'fichier écrit', plusieurs: 'fichiers écrits' },
  { noms: ['Grep', 'Glob'], un: 'recherche', plusieurs: 'recherches' },
  { noms: ['WebSearch', 'WebFetch'], un: 'page web', plusieurs: 'pages web' },
  { noms: ['Agent', 'Task'], un: 'sous-agent', plusieurs: 'sous-agents' }
]

const compte = (n: number, un: string, plusieurs: string): string =>
  `${n} ${n > 1 ? plusieurs : un}`

export const nombreActions = (n: number): string => compte(n, 'action', 'actions')

// « 8 commandes · 3 fichiers lus », dans l'ordre où chaque sorte apparaît.
export function resumeGroupe(noms: string[]): string {
  const comptes = new Map<string, number>()
  for (const nom of noms) {
    const s = SORTES.find((x) => x.noms.includes(nom))
    const cle = s ? s.un : 'autre'
    comptes.set(cle, (comptes.get(cle) ?? 0) + 1)
  }
  return [...comptes]
    .map(([cle, n]) => {
      const s = SORTES.find((x) => x.un === cle)
      return s ? compte(n, s.un, s.plusieurs) : compte(n, 'autre', 'autres')
    })
    .join(' · ')
}
