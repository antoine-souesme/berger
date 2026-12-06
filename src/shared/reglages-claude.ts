// Le modèle et l'effort avec lesquels Claude Code démarre, d'après ses réglages, tant
// que Claude ne les a pas dits lui-même (le SDK ne les donne qu'au premier message ;
// l'effort arrive ensuite avec chaque tour, par les hooks).
const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max']

const valide = (v: unknown): string | null =>
  typeof v === 'string' && EFFORTS.includes(v) ? v : null

// `CLAUDE_CODE_EFFORT_LEVEL`, puis les fichiers de réglages du plus fort au plus faible
// (local, projet, utilisateur) ; dans chacun, l'effort du modèle (`modelSettings`, où
// `/effort` l'enregistre) passe avant l'effort général.
export function effortDesReglages(
  variable: string | undefined,
  fichiers: unknown[],
  modele: string | null
): string | null {
  const v = valide(variable)
  if (v) return v
  const id = modele?.replace(/\[.*\]$/, '') ?? null
  for (const f of fichiers) {
    if (!f || typeof f !== 'object') continue
    const r = f as { effortLevel?: unknown; modelSettings?: Record<string, unknown> }
    const parModele = id ? r.modelSettings?.[id] : undefined
    const e =
      valide((parModele as { effortLevel?: unknown } | undefined)?.effortLevel) ??
      valide(r.effortLevel)
    if (e) return e
  }
  return null
}

// L'effort d'un hook (`effort.level`), seulement pour la conversation principale.
export function effortDuHook(entree: unknown): string | null {
  const e = entree as { effort?: { level?: unknown }; agent_id?: unknown } | null
  if (!e || e.agent_id) return null
  return valide(e.effort?.level)
}

// Le modèle de départ : `ANTHROPIC_MODEL`, sinon le `model` du réglage le plus fort,
// sinon « default » ; un alias (`opus`, `default`) devient le modèle qu'il désigne
// dans la liste donnée par Claude au lancement.
export function modeleDeDepart(
  variable: string | undefined,
  fichiers: unknown[],
  modeles: { value: string; resolvedModel?: string }[]
): string | null {
  const reglage = fichiers
    .map((f) => (f && typeof f === 'object' ? (f as { model?: unknown }).model : undefined))
    .find((m): m is string => typeof m === 'string' && m.length > 0)
  const choix = variable || reglage || 'default'
  // `opus[1m]` : l'alias, et la grande fenêtre de contexte gardée à la fin.
  const suffixe = /\[.*\]$/.exec(choix)?.[0] ?? ''
  const alias = choix.slice(0, choix.length - suffixe.length)
  const ligne = modeles.find((m) => m.value === alias)
  if (ligne) return (ligne.resolvedModel ?? ligne.value) + suffixe
  return alias === 'default' ? null : choix
}
