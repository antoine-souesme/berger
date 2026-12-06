// Règles pures du « direct » de la vue agent : ce que Claude n'annonce qu'en direct
// (texte en cours d'écriture, nouvel essai, temps écoulé d'un outil, résumé d'un
// sous-agent, refus automatique), à part du journal, qui reste la seule mémoire.
// L'hôte (`src/hote/hote.ts`) y passe chaque message du SDK ; la vue le montre par-dessus
// la conversation lue dans le journal, qui prend sa place dès qu'il apporte le vrai bloc.

// `msg` : identifiant du message de l'API ; `rang` : n-ième bloc de texte non vide de ce
// message (0, 1…), comme le journal les pose (`src/shared/conversation.ts`).
export type TexteEnCours = { msg: string; rang: number; texte: string }
export type Essai = { tentative: number; max: number; jusqua: number; statut: number | null } // jusqua : ms depuis l'époque
export type Direct = {
  msg: string | null // le message de l'API en cours d'écriture (conversation principale)
  texte: TexteEnCours | null
  essai: Essai | null
  outils: Record<string, number> // tool_use_id → secondes écoulées
  // tool_use_id → début (ms) d'une commande ou d'un sous-agent (task_started) : son temps
  // écoulé quand Claude ne donne pas de tool_progress (une commande Bash n'en donne pas).
  debuts: Record<string, number>
  resumes: Record<string, string> // tool_use_id du sous-agent → dernier résumé
  refus: Record<string, string> // tool_use_id → raison
}

export const DIRECT_VIDE: Direct = {
  msg: null,
  texte: null,
  essai: null,
  outils: {},
  debuts: {},
  resumes: {},
  refus: {}
}

type Obj = Record<string, unknown>
const estObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v)
const chaine = (v: unknown): string => (typeof v === 'string' ? v : '')
const nombre = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) ? v : null

// Un message de Claude arrive : le nouvel essai est passé.
const sansEssai = (d: Direct): Direct => (d.essai ? { ...d, essai: null } : d)

function flux(d: Direct, m: Obj): Direct {
  // Les sous-agents n'ont pas de texte au fil de l'eau.
  if (m['parent_tool_use_id']) return d
  const ev = m['event']
  if (!estObj(ev)) return sansEssai(d)
  const type = ev['type']
  if (type === 'message_start') {
    const msg = estObj(ev['message']) ? chaine(ev['message']['id']) : ''
    return { ...d, essai: null, texte: null, msg: msg || null }
  }
  const courant = d.msg
  if (type === 'content_block_start') {
    const b = ev['content_block']
    if (!estObj(b) || b['type'] !== 'text' || !courant) return sansEssai(d)
    const t = d.texte
    const rang = t && t.msg === courant ? (t.texte.trim() ? t.rang + 1 : t.rang) : 0
    return { ...d, essai: null, texte: { msg: courant, rang, texte: '' } }
  }
  if (type === 'content_block_delta') {
    const delta = ev['delta']
    if (!estObj(delta) || delta['type'] !== 'text_delta' || !d.texte) return sansEssai(d)
    const morceau = chaine(delta['text'])
    if (!morceau) return sansEssai(d)
    return { ...d, essai: null, texte: { ...d.texte, texte: d.texte.texte + morceau } }
  }
  return sansEssai(d)
}

function systeme(d: Direct, m: Obj, maintenant: number): Direct {
  switch (m['subtype']) {
    case 'api_retry': {
      const delai = nombre(m['retry_delay_ms']) ?? 0
      return {
        ...d,
        essai: {
          tentative: nombre(m['attempt']) ?? 1,
          max: nombre(m['max_retries']) ?? 1,
          jusqua: maintenant + delai,
          statut: nombre(m['error_status'])
        }
      }
    }
    case 'task_started': {
      const id = chaine(m['tool_use_id'])
      if (!id || d.debuts[id] !== undefined) return d
      return { ...d, debuts: { ...d.debuts, [id]: maintenant } }
    }
    case 'task_progress': {
      const id = chaine(m['tool_use_id'])
      const resume = (chaine(m['summary']) || chaine(m['description'])).trim()
      if (!id || !resume || d.resumes[id] === resume) return d
      return { ...d, resumes: { ...d.resumes, [id]: resume } }
    }
    case 'permission_denied': {
      const id = chaine(m['tool_use_id'])
      const raison = chaine(m['decision_reason']).trim() || chaine(m['message']).trim() || 'Refusé.'
      if (!id || d.refus[id] === raison) return d
      return { ...d, refus: { ...d.refus, [id]: raison } }
    }
  }
  return d
}

// Renvoie `d` lui-même si rien ne change.
export function appliquerDirect(d: Direct, m: unknown, maintenant: number): Direct {
  if (!estObj(m)) return d
  switch (m['type']) {
    case 'stream_event':
      return flux(d, m)
    case 'assistant': {
      if (m['parent_tool_use_id']) return d
      // Le bloc fini du message en cours garde son texte : le journal le remplacera
      // à sa place, sans saut. Un autre message (pas suivi en direct) l'efface.
      const msg = estObj(m['message']) ? chaine(m['message']['id']) : ''
      const garde = d.texte && msg && d.texte.msg === msg
      if (garde) return sansEssai(d)
      if (!d.texte && !d.essai) return d
      return { ...d, essai: null, texte: null }
    }
    case 'tool_progress': {
      const id = chaine(m['tool_use_id'])
      const s = nombre(m['elapsed_time_seconds'])
      if (!id || s === null || d.outils[id] === s) return d
      return { ...d, outils: { ...d.outils, [id]: s } }
    }
    case 'system':
      return systeme(d, m, maintenant)
    case 'result':
      return { ...d, msg: null, texte: null, essai: null, outils: {}, debuts: {} }
  }
  return d
}

// « Serveur surchargé, nouvel essai dans 8 s (2 sur 10) ».
export function libelleEssai(e: Essai, maintenant: number): string {
  const s = Math.max(0, Math.ceil((e.jusqua - maintenant) / 1000))
  const quoi =
    e.statut === 529
      ? 'Serveur surchargé'
      : e.statut === null
        ? 'Erreur du serveur'
        : `Erreur du serveur (${e.statut})`
  return `${quoi}, nouvel essai dans ${s} s (${e.tentative} sur ${e.max})`
}

// Le temps écoulé d'un outil en cours : rien sous 5 s ; « 42 s », « 3 min 10 ».
export function dureeOutil(secondes: number): string | null {
  const s = Math.floor(secondes)
  if (!(s >= 5)) return null
  if (s < 60) return `${s} s`
  const reste = s % 60
  return `${Math.floor(s / 60)} min${reste ? ' ' + String(reste).padStart(2, '0') : ''}`
}

// Le journal a-t-il déjà posé le bloc de ce texte en cours ?
export function texteCouvert(t: TexteEnCours, elements: { type: string; msg?: string }[]): boolean {
  let n = 0
  for (const e of elements) if (e.type === 'texte' && e.msg === t.msg && n++ === t.rang) return true
  return false
}
