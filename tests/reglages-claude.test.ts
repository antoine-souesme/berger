import { expect, test } from 'vitest'
import { effortDesReglages, effortDuHook, modeleDeDepart } from '../src/shared/reglages-claude'

const UTILISATEUR = {
  effortLevel: 'medium',
  modelSettings: { 'claude-opus-5-5': { effortLevel: 'high' } }
}

test("l'effort du modèle passe avant l'effort général", () => {
  expect(effortDesReglages(undefined, [UTILISATEUR], 'claude-opus-5-5')).toBe('high')
  expect(effortDesReglages(undefined, [UTILISATEUR], 'claude-opus-5-5[1m]')).toBe('high')
  expect(effortDesReglages(undefined, [UTILISATEUR], 'claude-haiku-5-5')).toBe('medium')
})

test('le fichier le plus fort gagne, la variable avant tout', () => {
  expect(
    effortDesReglages(undefined, [{ effortLevel: 'low' }, UTILISATEUR], 'claude-opus-5-5')
  ).toBe('low')
  expect(effortDesReglages(undefined, [null, {}, UTILISATEUR], 'claude-opus-5-5')).toBe('high')
  expect(effortDesReglages('xhigh', [UTILISATEUR], 'claude-opus-5-5')).toBe('xhigh')
  expect(effortDesReglages('unset', [UTILISATEUR], 'claude-opus-5-5')).toBe('high')
})

test('rien de réglé : inconnu', () => {
  expect(effortDesReglages(undefined, [{}, { effortLevel: 'beaucoup' }], 'claude-opus-5-5')).toBe(
    null
  )
})

test("l'effort d'un hook, pas celui d'un sous-agent", () => {
  expect(effortDuHook({ hook_event_name: 'Stop', effort: { level: 'high' } })).toBe('high')
  expect(effortDuHook({ effort: { level: 'high' }, agent_id: 'a1' })).toBe(null)
  expect(effortDuHook({ hook_event_name: 'Stop' })).toBe(null)
})

const MODELES = [
  { value: 'default', resolvedModel: 'claude-opus-5-5' },
  { value: 'haiku', resolvedModel: 'claude-haiku-5-5' }
]

test('le modèle de départ : variable, réglage, puis celui par défaut', () => {
  expect(modeleDeDepart(undefined, [{}, { model: 'haiku' }], MODELES)).toBe('claude-haiku-5-5')
  expect(modeleDeDepart(undefined, [{}], MODELES)).toBe('claude-opus-5-5')
  expect(modeleDeDepart('haiku', [{ model: 'opus' }], MODELES)).toBe('claude-haiku-5-5')
  expect(modeleDeDepart(undefined, [{ model: 'claude-sonnet-4-6' }], MODELES)).toBe(
    'claude-sonnet-4-6'
  )
  expect(modeleDeDepart(undefined, [], [])).toBe(null)
  expect(modeleDeDepart(undefined, [{ model: 'haiku[1m]' }], MODELES)).toBe('claude-haiku-5-5[1m]')
  expect(
    effortDesReglages(
      undefined,
      [{ effortLevel: 'medium', modelSettings: { 'claude-haiku-5-5': { effortLevel: 'high' } } }],
      modeleDeDepart(undefined, [{ model: 'haiku[1m]' }], MODELES)
    )
  ).toBe('high')
})
