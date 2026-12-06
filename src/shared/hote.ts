// Ce qui passe entre Berger et l'hôte de Claude d'un panneau d'agent (`src/hote/hote.ts`) :
// ses ordres, ses nouvelles et son état.

export type ModeHote = 'default' | 'acceptEdits' | 'plan' | 'auto' | 'bypassPermissions'
export const MODES_HOTE: ModeHote[] = [
  'default',
  'acceptEdits',
  'plan',
  'auto',
  'bypassPermissions'
]

// L'affichage de la réflexion de Claude (« Résumée », « Masquée ») ou son arrêt (« Coupée »).
export type Reflexion = 'resumee' | 'masquee' | 'coupee'
export const REFLEXIONS: Reflexion[] = ['resumee', 'masquee', 'coupee']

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
  // Le modèle a refusé la demande : Claude propose de réessayer avec `modele`.
  | {
      id: string
      genre: 'refus'
      titre: string
      texte: string | null
      lien: string | null
      modele: string
    }

export type JaugeHote = { pct: number; remise: number | null } // remise : ms depuis l'époque

export type EtatHote = {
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
  abonnement: string | null // l'abonnement du compte (« Claude Max »…), donné au lancement
  // Retour en arrière : la conversation `session` est coupée après cette entrée du journal.
  // Claude n'écrit la copie coupée qu'au premier message ; d'ici là, la vue lit l'ancienne
  // jusqu'à ce point.
  coupe: string | null
  reflexion: Reflexion // l'affichage de la réflexion, ou coupée
}

export type Reponse =
  | { genre: 'permission'; choix: 'oui' | 'toujours' | 'non'; mot?: string }
  | { genre: 'question'; reponses: Record<string, string> }
  | { genre: 'plan'; choix: ModeHote | 'continuer'; mot?: string }
  | { genre: 'refus'; choix: ChoixRefus }

export type ChoixRefus = 'retry_fallback' | 'edit_prompt' | 'cancelled'
// Les écrans que la vue ouvre à la place de ceux de Claude Code (`src/shared/ecrans-agent.ts`).
export type EcranHote = 'mcp' | 'agents' | 'contexte' | 'cout' | 'statut'
export type ActionMcpHote = 'couper' | 'rallumer' | 'reconnecter'

export type ImageEnvoyee = { media: string; donnees: string }

// Berger → hôte. `n` : numéro de la requête, repris dans la réponse.
export type Ordre =
  // `images` : des images jointes, envoyées comme images (`donnees` en base64).
  | { n: number; type: 'envoyer'; texte: string; images?: ImageEnvoyee[] }
  | { n: number; type: 'arreter' }
  | { n: number; type: 'repondre'; id: string; reponse: Reponse }
  | { n: number; type: 'regler'; quoi: 'modele' | 'effort' | 'mode' | 'reflexion'; valeur: string }
  | { n: number; type: 'commandes' }
  | { n: number; type: 'nouvelle' } // /clear
  | { n: number; type: 'reprendre'; session: string } // /resume
  | { n: number; type: 'relancer' } // /restart, mise à jour
  | { n: number; type: 'quitter' } // « Ouvrir dans le terminal »
  | { n: number; type: 'arreter-fond'; tache: string }
  // ⌃B : la commande ou le sous-agent `outil` (tool_use_id), ou tout ce qui bloque le tour.
  | { n: number; type: 'arriere-plan'; outil?: string }
  // Retour en arrière (`src/shared/retour.ts`) : `message`, l'uuid du message choisi ;
  // `point`, l'entrée du journal juste avant lui (null : premier message, conversation neuve).
  | { n: number; type: 'apercu-retour'; message: string }
  | { n: number; type: 'retour-code'; message: string }
  | { n: number; type: 'retour-conversation'; point: string | null }
  // Les données brutes d'un écran ; Claude est lancé d'abord s'il ne l'est pas.
  | { n: number; type: 'ecran'; quoi: EcranHote }
  | { n: number; type: 'mcp'; action: ActionMcpHote; serveur: string }
  | { n: number; type: 'recharger' } // skills, plugins et styles de réponse

// Hôte → Berger.
export type Nouvelle =
  | { type: 'etat'; etat: EtatHote }
  | { type: 'resultat'; n: number; ok: true; valeur?: unknown }
  | { type: 'resultat'; n: number; ok: false; erreur: string }
