import { expect, test } from 'vitest'
import { miseAJourDispo, versionDuLien } from '../src/shared/maj-claude'

test('versionDuLien', () => {
  expect(versionDuLien('/u/.local/share/claude/versions/2.1.337')).toBe('2.1.337')
  expect(versionDuLien('/u/.local/share/claude/versions/latest')).toBeNull()
  expect(versionDuLien('')).toBeNull()
})

test('miseAJourDispo : seulement plus récente', () => {
  expect(miseAJourDispo('2.1.336', '2.1.337')).toBe('2.1.337')
  expect(miseAJourDispo('2.1.336', '2.1.336')).toBeNull()
  expect(miseAJourDispo('2.1.337', '2.1.336')).toBeNull()
  expect(miseAJourDispo('2.1.99', '2.1.100')).toBe('2.1.100') // pas de comparaison de texte
  expect(miseAJourDispo(null, '2.1.337')).toBeNull()
  expect(miseAJourDispo('2.1.336', null)).toBeNull()
  expect(miseAJourDispo('bizarre', '2.1.337')).toBeNull()
})
