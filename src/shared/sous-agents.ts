// Règles pures des sous-agents d'une session (`subagents/agent-*.meta.json`).
export type SousAgent = {
  id: string
  type: string
  description: string
  etat: 'travail' | 'fini' | 'arrete'
  debut: number
  fin: number | null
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
  return {
    id,
    type,
    description: texte(m['description']) || type,
    etat,
    debut,
    fin: etat === 'travail' ? null : modif
  }
}
