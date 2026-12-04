// Règles pures de `/resume` dans la vue agent : les conversations d'un dossier,
// lues dans leurs journaux, et la recherche dans leur liste.
import { texteTape } from './conversation'

export type Conversation = {
  id: string
  titre: string
  branche: string | null
  date: number // dernière écriture du journal
}

// Le dossier où Claude Code range les journaux d'un dossier de travail.
export const dossierDesJournaux = (travail: string): string => travail.replace(/[^a-zA-Z0-9]/g, '-')

type Obj = Record<string, unknown>
const objet = (v: unknown): Obj | null =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : null

function lignes(texte: string): Obj[] {
  return texte.split('\n').flatMap((l) => {
    if (!l.startsWith('{')) return []
    try {
      const o = objet(JSON.parse(l))
      return o ? [o] : []
    } catch {
      return [] // une ligne coupée par la lecture d'un morceau
    }
  })
}

const UNE_LIGNE = (t: string): string => t.replace(/\s+/g, ' ').trim().slice(0, 200)

// Le premier message tapé (pas ceux que Claude Code ajoute lui-même).
function premierMessage(entrees: Obj[]): string | null {
  for (const e of entrees) {
    if (e['type'] !== 'user' || e['isMeta'] === true || e['isSidechain'] === true) continue
    const contenu = objet(e['message'])?.['content']
    const brut =
      typeof contenu === 'string'
        ? contenu
        : Array.isArray(contenu)
          ? contenu
              .map((b) => objet(b))
              .filter((b) => b?.['type'] === 'text')
              .map((b) => String(b?.['text'] ?? ''))
              .join('\n')
          : ''
    const t = texteTape(brut)
    if (t) return UNE_LIGNE(t)
  }
  return null
}

// Le titre et la branche d'une conversation, à partir du début et de la fin de
// son journal (Claude Code réécrit ses titres vers la fin). Null : rien à reprendre.
export function lireConversation(
  tete: string,
  queue: string
): { titre: string; branche: string | null } | null {
  const debut = lignes(tete)
  const fin = lignes(queue)
  const tout = [...debut, ...fin]
  const dernier = (type: string, cle: string): string | null => {
    const e = tout.findLast((x) => x['type'] === type && typeof x[cle] === 'string' && x[cle])
    return e ? UNE_LIGNE(e[cle] as string) : null
  }
  const titre =
    dernier('custom-title', 'customTitle') ??
    dernier('ai-title', 'aiTitle') ??
    dernier('summary', 'summary') ??
    premierMessage(debut)
  if (!titre) return null
  // « HEAD » : pas de branche (dossier hors git, ou détaché).
  const b = tout.findLast(
    (x) => typeof x['gitBranch'] === 'string' && x['gitBranch'] && x['gitBranch'] !== 'HEAD'
  )
  return { titre, branche: b ? (b['gitBranch'] as string) : null }
}

// Celles dont le titre ou la branche contient tous les mots cherchés.
export function filtrerConversations(liste: Conversation[], cherche: string): Conversation[] {
  const mots = cherche.toLowerCase().split(/\s+/).filter(Boolean)
  if (!mots.length) return liste
  return liste.filter((c) => {
    const t = `${c.titre} ${c.branche ?? ''}`.toLowerCase()
    return mots.every((m) => t.includes(m))
  })
}

// « il y a 3 min », « hier », « il y a 4 jours »…
export function age(date: number, maintenant: number): string {
  const s = Math.max(0, Math.round((maintenant - date) / 1000))
  if (s < 60) return 'à l’instant'
  const m = Math.round(s / 60)
  if (m < 60) return `il y a ${m} min`
  const h = Math.round(m / 60)
  if (h < 24) return `il y a ${h} h`
  const j = Math.round(h / 24)
  if (j === 1) return 'hier'
  if (j < 30) return `il y a ${j} jours`
  const mois = Math.round(j / 30)
  return mois < 12
    ? `il y a ${mois} mois`
    : `il y a ${Math.round(mois / 12)} an${mois >= 24 ? 's' : ''}`
}

// `/resume` seul, ou suivi d'une recherche ; null pour un autre message.
export function commandeReprise(texte: string): { cherche: string } | null {
  const m = /^\/resume(?:\s+([\s\S]*))?$/.exec(texte.trim())
  return m ? { cherche: (m[1] ?? '').trim() } : null
}

export const estCommandePermissions = (texte: string): boolean =>
  /^\/(permissions|allowed-tools)$/.test(texte.trim())
