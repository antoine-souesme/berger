// Règles pures des sous-agents d'une session (`subagents/agent-*.meta.json`).
export type SousAgent = {
  id: string
  type: string
  description: string
  modele: string | null // « Opus 5.5 »
  etat: 'travail' | 'attente' | 'fini' | 'arrete'
  debut: number
  fin: number | null
  commandes?: number // en attente : ses commandes en arrière-plan qui tournent encore
  outil?: string // le tool_use_id qui l'a lancé (son résumé en direct)
}

// `claude-opus-5-5`, `claude-haiku-4-5-20251001[1m]` : « Opus 5.5 », « Haiku 4.5 ».
export function nomModele(id: string): string | null {
  const m = /^claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?:-\d{8})?(?:\[.*\])?$/.exec(id.trim())
  if (!m) return id.trim() || null
  const nom = m[1][0].toUpperCase() + m[1].slice(1)
  return m[3] ? `${nom} ${m[2]}.${m[3]}` : `${nom} ${m[2]}`
}

// `debut` : naissance du fichier ; `modif` : dernière écriture de son journal.
export function lireSousAgent(
  id: string,
  meta: string,
  debut: number,
  modif: number
): SousAgent | null {
  let o: unknown
  try {
    o = JSON.parse(meta)
  } catch {
    return null
  }
  if (!o || typeof o !== 'object') return null
  const m = o as Record<string, unknown>
  const texte = (v: unknown): string => (typeof v === 'string' ? v.trim() : '')
  const type = texte(m['agentType']) || 'agent'
  const etat = m['stoppedByUser'] === true ? 'arrete' : m['finished'] === true ? 'fini' : 'travail'
  const outil = texte(m['toolUseId'])
  return {
    id,
    type,
    description: texte(m['description']) || type,
    modele: nomModele(texte(m['model'])),
    etat,
    debut,
    fin: etat === 'travail' ? null : modif,
    ...(outil ? { outil } : {})
  }
}

// Un sous-agent qui a fini de parler mais dont des commandes en arrière-plan
// tournent encore n'est pas fini : il attend (Claude Code le réveille à leur fin).
export function enAttente(s: SousAgent, commandes: number): SousAgent {
  if (s.etat !== 'fini' || commandes < 1) return s
  return { ...s, etat: 'attente', fin: null, commandes }
}
