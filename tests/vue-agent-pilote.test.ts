import { expect, test } from 'vitest'
import { textePilotePar, boutonsDemande } from '../src/shared/vue-agent-pilote'

const permission = (toujours: boolean) =>
  ({
    id: 'a',
    genre: 'permission',
    outil: 'Bash',
    resume: 'Bash : ls',
    detail: 'ls',
    toujours
  }) as const

test('boutonsDemande : permission avec toujours', () => {
  expect(boutonsDemande(permission(true))).toEqual([
    { libelle: 'Autoriser', reponse: { genre: 'permission', choix: 'oui' } },
    { libelle: 'Toujours autoriser', reponse: { genre: 'permission', choix: 'toujours' } },
    { libelle: 'Refuser', reponse: { genre: 'permission', choix: 'non' } },
    { libelle: 'Refuser avec un mot', reponse: null, mot: true }
  ])
})

test('boutonsDemande : permission sans toujours', () => {
  expect(boutonsDemande(permission(false)).map((b) => b.libelle)).toEqual([
    'Autoriser',
    'Refuser',
    'Refuser avec un mot'
  ])
})

test('boutonsDemande : plan, trois modes et continuer', () => {
  expect(
    boutonsDemande({ id: 'p', genre: 'plan', plan: 'x', modes: ['auto', 'acceptEdits', 'default'] })
  ).toEqual([
    { libelle: 'Lancer en auto', reponse: { genre: 'plan', choix: 'auto' } },
    {
      libelle: 'Lancer en acceptant les modifications',
      reponse: { genre: 'plan', choix: 'acceptEdits' }
    },
    {
      libelle: 'Lancer en validant chaque modification',
      reponse: { genre: 'plan', choix: 'default' }
    },
    { libelle: 'Continuer à planifier', reponse: null, mot: true }
  ])
})

test('boutonsDemande : une question a sa propre carte', () => {
  expect(boutonsDemande({ id: 'q', genre: 'question', questions: [] })).toEqual([])
})

test('textePilotePar : le Berger qui pilote un panneau, nommé lisiblement', () => {
  expect(textePilotePar('Berger')).toBe('Piloté par Berger')
  expect(textePilotePar('Berger-dev')).toBe('Piloté par Berger (développement)')
  expect(textePilotePar('berger-essai-x')).toBe('Piloté par un autre Berger (berger-essai-x)')
})

test('boutonsDemande : refus du modèle', () => {
  expect(
    boutonsDemande({
      id: 'r',
      genre: 'refus',
      titre: 'Opus 5.5 a refusé cette demande.',
      texte: null,
      lien: null,
      modele: 'Sonnet 4.6'
    })
  ).toEqual([
    { libelle: 'Réessayer avec Sonnet 4.6', reponse: { genre: 'refus', choix: 'retry_fallback' } },
    { libelle: 'Modifier mon message', reponse: { genre: 'refus', choix: 'edit_prompt' } },
    { libelle: 'Annuler', reponse: { genre: 'refus', choix: 'cancelled' } }
  ])
})
