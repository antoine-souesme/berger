// Protocole entre Berger et l'hôte de Claude : une ligne JSON par message, sur une prise Unix.
export const PROTOCOLE = 1

export type ModeHote = 'default' | 'acceptEdits' | 'plan' | 'auto' | 'bypassPermissions'
export const MODES_HOTE: ModeHote[] = [
  'default',
  'acceptEdits',
  'plan',
  'auto',
  'bypassPermissions'
]

export type QuestionHote = {
  question: string
  entete: string
  options: { libelle: string; detail?: string }[]
  plusieurs: boolean
}
export type Demande =
  | {
      id: string
      genre: 'permission'
      outil: string
      resume: string
      detail: string
      toujours: boolean
    }
  | { id: string; genre: 'question'; questions: QuestionHote[] }
  | { id: string; genre: 'plan'; plan: string; modes: ModeHote[] }

export type JaugeHote = { pct: number; remise: number | null } // remise : ms depuis l'époque

export type EtatHote = {
  protocole: number
  session: string | null // identifiant de la conversation
  compte: string // dossier du compte
  dossier: string // dossier de travail
  travaille: boolean
  demande: Demande | null
  mode: ModeHote | null
  modele: string | null
  effort: string | null
  contexte: JaugeHote | null
  cinqHeures: JaugeHote | null
  semaine: JaugeHote | null
  suggestion: string | null
  erreur: string | null
  version: string | null // version de Claude Code lancée
  debut: number | null // lancement du processus de Claude (ms) : les commandes de fond d'avant sont mortes
}

export type Reponse =
  | { genre: 'permission'; choix: 'oui' | 'toujours' | 'non'; mot?: string }
  | { genre: 'question'; reponses: Record<string, string> }
  | { genre: 'plan'; choix: ModeHote | 'continuer'; mot?: string }

// Berger → hôte. `n` : numéro de la requête, repris dans la réponse.
export type Ordre =
  | { n: number; type: 'envoyer'; texte: string }
  | { n: number; type: 'arreter' }
  | { n: number; type: 'repondre'; id: string; reponse: Reponse }
  | { n: number; type: 'regler'; quoi: 'modele' | 'effort' | 'mode'; valeur: string }
  | { n: number; type: 'commandes' }
  | { n: number; type: 'nouvelle' } // /clear
  | { n: number; type: 'reprendre'; session: string } // /resume
  | { n: number; type: 'relancer' } // /restart, mise à jour
  | { n: number; type: 'quitter' } // « Ouvrir dans le terminal »
  | { n: number; type: 'arreter-fond'; tache: string }

// Hôte → Berger.
export type Nouvelle =
  | { type: 'etat'; etat: EtatHote }
  | { type: 'resultat'; n: number; ok: true; valeur?: unknown }
  | { type: 'resultat'; n: number; ok: false; erreur: string }

export function encoder(m: Ordre | Nouvelle): string {
  return JSON.stringify(m) + '\n'
}

// Rend les lignes complètes reçues, parsées ; garde la fin coupée pour le morceau suivant.
export function decoupeur(): (morceau: string) => unknown[] {
  let reste = ''
  return (morceau) => {
    reste += morceau
    const lignes = reste.split('\n')
    reste = lignes.pop()!
    const sortie: unknown[] = []
    for (const l of lignes) {
      if (!l.trim()) continue
      try {
        sortie.push(JSON.parse(l))
      } catch {
        // ligne invalide : ignorée
      }
    }
    return sortie
  }
}

const objet = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)
const texte = (v: unknown): v is string => typeof v === 'string'
const entier = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v)
const estMode = (v: unknown): v is ModeHote => MODES_HOTE.includes(v as ModeHote)
const motOk = (v: unknown): boolean => v === undefined || texte(v)

function lireReponse(v: unknown): Reponse | null {
  if (!objet(v)) return null
  if (v.genre === 'permission') {
    if (!['oui', 'toujours', 'non'].includes(v.choix as string) || !motOk(v.mot)) return null
    return v as Reponse
  }
  if (v.genre === 'question') {
    if (!objet(v.reponses) || !Object.values(v.reponses).every(texte)) return null
    return v as Reponse
  }
  if (v.genre === 'plan') {
    if (!(v.choix === 'continuer' || estMode(v.choix)) || !motOk(v.mot)) return null
    return v as Reponse
  }
  return null
}

export function lireOrdre(v: unknown): Ordre | null {
  if (!objet(v) || !entier(v.n)) return null
  switch (v.type) {
    case 'envoyer':
      return texte(v.texte) ? (v as Ordre) : null
    case 'repondre':
      return texte(v.id) && lireReponse(v.reponse) ? (v as Ordre) : null
    case 'regler':
      return ['modele', 'effort', 'mode'].includes(v.quoi as string) && texte(v.valeur)
        ? (v as Ordre)
        : null
    case 'reprendre':
      return texte(v.session) && /^[\w-]+$/.test(v.session) ? (v as Ordre) : null
    case 'arreter-fond':
      return texte(v.tache) ? (v as Ordre) : null
    case 'arreter':
    case 'commandes':
    case 'nouvelle':
    case 'relancer':
    case 'quitter':
      return v as Ordre
    default:
      return null
  }
}

export function lireNouvelle(v: unknown): Nouvelle | null {
  if (!objet(v)) return null
  if (v.type === 'etat') return objet(v.etat) && entier(v.etat.protocole) ? (v as Nouvelle) : null
  if (v.type === 'resultat' && entier(v.n)) {
    if (v.ok === true) return v as Nouvelle
    if (v.ok === false && texte(v.erreur)) return v as Nouvelle
  }
  return null
}

// La prise d'un hôte, d'après l'identifiant de son terminal.
export function cheminPrise(cache: string, terminal: string): string {
  if (!/^[\w-]+$/.test(terminal)) throw new Error('Identifiant de terminal impossible.')
  return `${cache}/berger/hotes/${terminal}.sock`
}
