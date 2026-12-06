// Ce que le processus principal envoie à la vue agent, et les règles pures de ce
// qu'elle montre selon qui pilote Claude dans le panneau.
import type { Artefact, Element } from './conversation'
import type { CommandeFond } from './arriere-plan'
import type { Demande, ModeHote, Reponse } from './hote'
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

// Un bouton d'une carte : `reponse` null et `mot` : il ouvre un champ pour un mot à Claude.
export type BoutonDemande = { libelle: string; reponse: Reponse | null; mot?: true }

const LANCER: Record<ModeHote, string> = {
  auto: 'Lancer en auto',
  acceptEdits: 'Lancer en acceptant les modifications',
  default: 'Lancer en validant chaque modification',
  plan: 'Rester en plan',
  bypassPermissions: 'Lancer sans autorisation'
}

export function boutonsDemande(d: Demande): BoutonDemande[] {
  if (d.genre === 'permission')
    return [
      { libelle: 'Autoriser', reponse: { genre: 'permission', choix: 'oui' } },
      ...(d.toujours
        ? [
            {
              libelle: 'Toujours autoriser',
              reponse: { genre: 'permission', choix: 'toujours' }
            } as BoutonDemande
          ]
        : []),
      { libelle: 'Refuser', reponse: { genre: 'permission', choix: 'non' } },
      { libelle: 'Refuser avec un mot', reponse: null, mot: true }
    ]
  if (d.genre === 'plan')
    return [
      ...d.modes.map((m): BoutonDemande => ({
        libelle: LANCER[m],
        reponse: { genre: 'plan', choix: m }
      })),
      { libelle: 'Continuer à planifier', reponse: null, mot: true }
    ]
  return []
}

// Ce que propose le panneau pour changer de côté : l'hôte s'ouvre dans le vrai Claude
// Code du terminal, un Claude en terminal se reprend dans la vue, un shell montre
// l'écran de départ. Rien tant qu'on ne sait pas.
export function bascule(
  pilote: Pilote | undefined
): 'vers-terminal' | 'vers-vue' | 'depart' | null {
  if (pilote === undefined) return null
  return pilote === 'hote' ? 'vers-terminal' : pilote === 'terminal' ? 'vers-vue' : 'depart'
}
