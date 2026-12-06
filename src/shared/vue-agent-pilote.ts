// Ce que le processus principal envoie à la vue agent, et les règles pures de ce
// qu'elle montre selon qui pilote Claude dans le panneau.
import type { Artefact, Choix, Element } from './conversation'
import type { CommandeFond } from './arriere-plan'
import type { Demande, ModeHote, Reponse } from './hote'
import type { Jauges } from './jauges'
import type { SousAgent } from './sous-agents'

// `hote` : Claude piloté par Berger (Agent SDK) ; `terminal` : Claude Code lancé dans un
// terminal, piloté par la lecture de son écran et la frappe de ses touches ; `lecture` :
// un panneau d'agent piloté par un autre Berger, montré sans rien pouvoir y faire ;
// null : un shell, ou rien.
export type Pilote = 'hote' | 'terminal' | 'lecture' | null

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
  // Pilote 'terminal' seulement : le choix lu à l'écran de Claude, quand il attend.
  bloque: boolean
  choix: Choix | null
  mode: ModeHote | null
  modele: string | null
  effort: string | null
  jauges: Jauges | null
  suggestion: string | null
  pilotePar: string | null // pilote 'lecture' : le Berger qui pilote ce panneau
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

// Ce que propose le panneau pour changer de côté : la conversation de l'hôte s'ouvre
// dans le vrai Claude Code d'un terminal ; un Claude en terminal passe d'une vue à
// l'autre (terminal ou conversation). Rien sinon, ni tant qu'on ne sait pas.
export function bascule(pilote: Pilote | undefined): 'vers-terminal' | 'deux-vues' | null {
  if (pilote === 'hote') return 'vers-terminal'
  if (pilote === 'terminal') return 'deux-vues'
  return null
}

// À la place du champ d'un panneau piloté par un autre Berger : lequel.
export function textePilotePar(berger: string): string {
  if (berger === 'Berger') return 'Piloté par Berger'
  if (berger === 'Berger-dev') return 'Piloté par Berger (développement)'
  return `Piloté par un autre Berger (${berger})`
}
