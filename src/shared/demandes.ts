// Demandes du SDK (canUseTool) traduites en cartes de la vue agent, et réponses rendues au SDK.
import type { Demande, ModeHote, Reponse } from './hote'

type Entree = Record<string, unknown>
type Resultat =
  | { behavior: 'allow'; updatedInput: Entree; updatedPermissions?: unknown[] }
  | { behavior: 'deny'; message: string; interrupt?: boolean }

// Les modes de départ proposés par Claude Code à la fin d'un plan.
const MODES_PLAN: ModeHote[] = ['auto', 'acceptEdits', 'default']

const CLES = [
  'command',
  'file_path',
  'notebook_path',
  'path',
  'url',
  'pattern',
  'query',
  'description'
]

function principal(entree: Entree): string {
  for (const c of CLES) if (typeof entree[c] === 'string' && entree[c]) return entree[c] as string
  return ''
}

const uneLigne = (t: string, max = 160): string => {
  const l = t.replace(/\s+/g, ' ').trim()
  return l.length > max ? l.slice(0, max - 1) + '…' : l
}

export function resumeOutil(outil: string, entree: Entree): string {
  const p = principal(entree)
  return p ? `${outil} : ${uneLigne(p)}` : outil
}

function detailDe(entree: Entree): string {
  const p = principal(entree)
  if (p) return p
  try {
    return JSON.stringify(entree, null, 2)
  } catch {
    return ''
  }
}

export function demandeDe(
  id: string,
  outil: string,
  entree: Entree,
  suggestions: unknown[] | undefined
): Demande {
  if (outil === 'AskUserQuestion' && Array.isArray(entree.questions)) {
    return {
      id,
      genre: 'question',
      questions: (entree.questions as Entree[]).map((q) => ({
        question: String(q.question ?? ''),
        entete: String(q.header ?? ''),
        options: (Array.isArray(q.options) ? (q.options as Entree[]) : []).map((o) =>
          typeof o.description === 'string' && o.description
            ? { libelle: String(o.label ?? ''), detail: o.description }
            : { libelle: String(o.label ?? '') }
        ),
        plusieurs: q.multiSelect === true
      }))
    }
  }
  if (outil === 'ExitPlanMode') {
    return {
      id,
      genre: 'plan',
      plan: typeof entree.plan === 'string' ? entree.plan : '',
      modes: MODES_PLAN
    }
  }
  return {
    id,
    genre: 'permission',
    outil,
    resume: resumeOutil(outil, entree),
    detail: detailDe(entree),
    toujours: !!suggestions?.length
  }
}

export function resultatDe(
  d: Demande,
  r: Reponse,
  entree: Entree,
  suggestions: unknown[] | undefined
): Resultat {
  if (d.genre === 'question' && r.genre === 'question')
    return { behavior: 'allow', updatedInput: { ...entree, answers: r.reponses } }
  if (d.genre === 'plan' && r.genre === 'plan') {
    if (r.choix === 'continuer')
      return { behavior: 'deny', message: r.mot?.trim() || 'Continue à planifier.' }
    return {
      behavior: 'allow',
      updatedInput: entree,
      updatedPermissions: [{ type: 'setMode', mode: r.choix, destination: 'session' }]
    }
  }
  if (d.genre === 'permission' && r.genre === 'permission') {
    if (r.choix === 'oui') return { behavior: 'allow', updatedInput: entree }
    if (r.choix === 'toujours')
      return suggestions?.length
        ? { behavior: 'allow', updatedInput: entree, updatedPermissions: suggestions }
        : { behavior: 'allow', updatedInput: entree }
    return { behavior: 'deny', message: r.mot?.trim() || 'Refusé par Antoine.' }
  }
  throw new Error('Réponse qui ne correspond pas à la demande.')
}
