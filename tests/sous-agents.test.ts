import { expect, test } from 'vitest'
import { lireSousAgent } from '../src/shared/sous-agents'
import { lireEntrees, type Element } from '../src/shared/conversation'

const meta = (o: object): string =>
  JSON.stringify({ agentType: 'Explore', description: 'Cherche', ...o })

test('lireSousAgent : fini, arrêté, au travail', () => {
  expect(lireSousAgent('a1', meta({ finished: true }), 10, 50)).toEqual({
    id: 'a1',
    type: 'Explore',
    description: 'Cherche',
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
