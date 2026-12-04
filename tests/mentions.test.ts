import { expect, test } from 'vitest'
import { mentionAvant, rappel, texteMention } from '../src/shared/mentions'

test('mentionAvant : au début ou après un blanc, pas dans une adresse', () => {
  expect(mentionAvant('lis @src/a')).toEqual({ place: 4, cherche: 'src/a' })
  expect(mentionAvant('@')).toEqual({ place: 0, cherche: '' })
  expect(mentionAvant('moi@exemple')).toBeNull()
  expect(mentionAvant('@a fini')).toBeNull()
})

test('texteMention : guillemets quand le chemin a un blanc', () => {
  expect(texteMention('a/b.ts')).toBe('@a/b.ts')
  expect(texteMention('a/b c.ts')).toBe('@"a/b c.ts"')
})

test('rappel : monte, redescend, ne touche pas un texte commencé', () => {
  const l = ['un', 'deux']
  expect(rappel(l, 2, '', -1)).toEqual({ i: 1, texte: 'deux' })
  expect(rappel(l, 1, 'deux', -1)).toEqual({ i: 0, texte: 'un' })
  expect(rappel(l, 0, 'un', -1)).toBeNull()
  expect(rappel(l, 1, 'deux', 1)).toEqual({ i: 2, texte: '' })
  expect(rappel(l, 1, 'deux !', -1)).toBeNull()
  expect(rappel(l, 2, '', 1)).toBeNull()
  expect(rappel([], 0, '', -1)).toBeNull()
})
