import { expect, test } from 'vitest'
import { MODELES, MODES_PROPOSES, nomModele } from '../src/shared/ecran-agent'

test('nomModele : le nom lisible d’un identifiant de modèle', () => {
  expect(nomModele('claude-opus-5-5')).toBe('Opus 5.5')
  expect(nomModele('claude-fable-5-2[1m]')).toBe('Fable 5.2')
  expect(nomModele('claude-haiku-4-5-20251001')).toBe('Haiku 4.5')
  expect(nomModele('sonnet')).toBe('Sonnet')
  expect(nomModele('Opus 5.5')).toBe('Opus 5.5')
})

test('modes de l’hôte : manuel, modifications, plan, auto ; jamais sans autorisation', () => {
  expect(MODES_PROPOSES.map((m) => m.id)).toEqual(['default', 'acceptEdits', 'plan', 'auto'])
  expect(MODELES.map((m) => m.valeur)).toEqual(['opus', 'fable', 'sonnet', 'haiku'])
})
