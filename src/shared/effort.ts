// L'effort avec lequel Claude Code démarre, d'après ses réglages, tant que Claude ne
// l'a pas dit lui-même (le SDK ne le donne pas au lancement ; il arrive ensuite avec
// chaque tour, par les hooks).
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
