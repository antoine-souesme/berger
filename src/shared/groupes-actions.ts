// Règles pures des groupes d'actions de la vue agent : les actions qui se
// suivent partagent une carte repliée. Une modification de fichier garde la
// sienne, avec son diff.
const MODIFICATIONS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit'])

export const groupable = (o: { nom: string; diff: unknown; parMoi?: true }): boolean =>
  !o.diff && !o.parMoi && !MODIFICATIONS.has(o.nom)

// Les modifications de fichiers qui se suivent partagent une ligne :
// « Créé poeme.md +11 », « Modifié 3 fichiers +18 −3 ».
export const estModification = (o: { nom: string; diff: unknown }): boolean =>
  !!o.diff || MODIFICATIONS.has(o.nom)

type Modif = {
  fichier: string | null
  resume: string
  cree?: true
  diff: { plus: number; moins: number } | null
}

export function resumeModifs(outils: Modif[]): {
  verbe: string
  cible: string
  plus: number
  moins: number
} {
  const fichiers = new Map<string, boolean>()
  for (const o of outils) {
    const f = o.fichier ?? o.resume
    // Créé puis modifié dans la même suite : il reste créé.
    fichiers.set(f, (fichiers.get(f) ?? false) || !!o.cree)
  }
  const crees = [...fichiers.values()].filter(Boolean).length
  const verbe = crees === fichiers.size ? 'Créé' : crees ? 'Créé et modifié' : 'Modifié'
  const seul = fichiers.size === 1 ? [...fichiers.keys()][0] : null
  return {
    verbe,
    cible: seul
      ? seul.slice(seul.lastIndexOf('/') + 1)
      : compte(fichiers.size, 'fichier', 'fichiers'),
    plus: outils.reduce((t, o) => t + (o.diff?.plus ?? 0), 0),
    moins: outils.reduce((t, o) => t + (o.diff?.moins ?? 0), 0)
  }
}

const SORTES: { noms: string[]; un: string; plusieurs: string }[] = [
  { noms: ['Bash'], un: 'commande', plusieurs: 'commandes' },
  { noms: ['Read'], un: 'fichier lu', plusieurs: 'fichiers lus' },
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
