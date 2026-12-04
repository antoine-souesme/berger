import { expect, test } from 'vitest'
import { suggestionEcran, type Morceau } from '../src/shared/suggestion'

const m = (texte: string, estompe = false): Morceau => ({ texte, estompe })
const trait = [m('────────────')]

test('suggestionEcran : le texte grisé après ❯', () => {
  expect(
    suggestionEcran([
      [m('✻ Cogitated for 3s')],
      trait,
      [m('❯ '), m('ajoute des tomates à la liste', true)],
      trait,
      [m('  Haiku 5.5 (medium)')]
    ])
  ).toBe('ajoute des tomates à la liste')
})

test('suggestionEcran : longue, sur deux lignes', () => {
  expect(
    suggestionEcran([
      trait,
      [m('❯ '), m('relance les tests puis', true)],
      [m('  '), m('pousse sur develop', true)],
      trait
    ])
  ).toBe('relance les tests puis pousse sur develop')
})

test('suggestionEcran : un texte tapé ou un champ vide ne sont pas des suggestions', () => {
  expect(suggestionEcran([trait, [m('❯ ajoute du pain')], trait])).toBeNull()
  expect(suggestionEcran([trait, [m('❯ ')], trait])).toBeNull()
  expect(suggestionEcran([[m('rien ici')]])).toBeNull()
})
