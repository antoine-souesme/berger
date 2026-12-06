import { expect, test } from 'vitest'
import { enAttente, lireSousAgent, nomModele } from '../src/shared/sous-agents'
import { lireEntrees, type Element } from '../src/shared/conversation'

const meta = (o: object): string =>
  JSON.stringify({ agentType: 'Explore', description: 'Cherche', ...o })

test('lireSousAgent : fini, arrêté, au travail', () => {
  expect(lireSousAgent('a1', meta({ finished: true }), 10, 50)).toEqual({
    id: 'a1',
    type: 'Explore',
    description: 'Cherche',
    modele: null,
    etat: 'fini',
    debut: 10,
    fin: 50
  })
  expect(lireSousAgent('a1', meta({ stoppedByUser: true }), 10, 50)).toMatchObject({
    etat: 'arrete',
    fin: 50
  })
  expect(lireSousAgent('a1', meta({}), 10, 50)).toMatchObject({ etat: 'travail', fin: null })
})

test('lireSousAgent : l’outil qui l’a lancé, pour son résumé en direct', () => {
  expect(lireSousAgent('a1', meta({ toolUseId: 'toolu_9' }), 1, 2)?.outil).toBe('toolu_9')
  expect(lireSousAgent('a1', meta({}), 1, 2)?.outil).toBeUndefined()
})

test('lireSousAgent : sans description, son type ; JSON abîmé, null', () => {
  expect(lireSousAgent('a1', meta({ description: undefined }), 1, 2)?.description).toBe('Explore')
  expect(lireSousAgent('a1', '{abîmé', 1, 2)).toBeNull()
  expect(lireSousAgent('a1', 'null', 1, 2)).toBeNull()
})

test('lireEntrees : la conversation d’un sous-agent, seulement avec l’option', () => {
  const l = [
    JSON.stringify({ type: 'user', uuid: 'a', isSidechain: true, message: { content: 'Cherche' } })
  ]
  expect(lireEntrees(new Map<string, Element>(), l)).toEqual([])
  expect(lireEntrees(new Map<string, Element>(), l, { sousAgent: true })).toMatchObject([
    { type: 'moi', texte: 'Cherche' }
  ])
})

test('nomModele : le modèle d’un sous-agent, lisible', () => {
  expect(nomModele('claude-opus-5-5')).toBe('Opus 5.5')
  expect(nomModele('claude-haiku-4-5-20251001')).toBe('Haiku 4.5')
  expect(nomModele('claude-sonnet-5-5[1m]')).toBe('Sonnet 5.5')
  expect(nomModele('claude-fable-5')).toBe('Fable 5')
  expect(nomModele('')).toBeNull()
  expect(lireSousAgent('a1', meta({ model: 'claude-opus-5-5' }), 1, 2)?.modele).toBe('Opus 5.5')
})

test('enAttente : un sous-agent fini dont des commandes tournent encore attend', () => {
  const fini = lireSousAgent('a1', meta({ finished: true }), 10, 50)!
  expect(enAttente(fini, 1)).toMatchObject({ etat: 'attente', fin: null, commandes: 1 })
  expect(enAttente(fini, 0)).toBe(fini)
  const arrete = lireSousAgent('a1', meta({ stoppedByUser: true }), 10, 50)!
  expect(enAttente(arrete, 2)).toBe(arrete)
  const travail = lireSousAgent('a1', meta({}), 10, 50)!
  expect(enAttente(travail, 2)).toBe(travail)
})
