import { expect, test } from 'vitest'
import { effortDesReglages, effortDuHook } from '../src/shared/effort'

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
  expect(effortDesReglages(undefined, [{ effortLevel: 'low' }, UTILISATEUR], 'claude-opus-5-5')).toBe(
    'low'
  )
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
