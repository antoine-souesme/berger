// Ce que le processus principal envoie à la vue agent, et les règles pures de ce
// qu'elle montre selon qui pilote Claude dans le panneau.
import type { Artefact, Element } from './conversation'
import type { CommandeFond } from './arriere-plan'
import type { Demande, ModeHote } from './hote'
import type { Jauges } from './jauges'
import type { SousAgent } from './sous-agents'

// `hote` : l'hôte de Berger au premier plan ; `terminal` : Claude Code lancé dans le
// terminal (lecture seule) ; null : un shell, ou rien.
export type Pilote = 'hote' | 'terminal' | null

export type EnvoiAgent = {
  adresse: string
  pilote: Pilote
  session: boolean
  remise?: boolean
  elements: Element[]
  sousAgents: SousAgent[]
  fonds: CommandeFond[]
  jetons: number // écrits par Claude depuis le dernier message tapé
  artefact: Artefact | null // lié à la conversation
  miseAJour: string | null // version de Claude Code à laquelle passer en relançant
  // Claude ne travaille pas : il attend seulement ses commandes en arrière-plan.
  attente: boolean
  travaille: boolean
  demande: Demande | null // pilote 'hote' seulement
  mode: ModeHote | null
  modele: string | null
  effort: string | null
  jauges: Jauges | null
  suggestion: string | null
  versionHote: 'ok' | 'ancienne' | null // protocole différent : relance proposée
  erreur: string | null
}
