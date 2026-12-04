import { expect, test } from 'vitest'
import { activite, dureeTour, texteJetons } from '../src/shared/activite'
import type { Element } from '../src/shared/conversation'

const outil = (nom: string, resultat: string | null = null): Element => ({
  id: nom,
  type: 'outil',
  nom,
  resume: '',
  detail: '',
  diff: null,
  resultat,
  erreur: false
})

test.each([
  ['Bash', 'Lance une commande'],
  ['Edit', 'Modifie un fichier'],
  ['Write', 'Modifie un fichier'],
  ['Read', 'Lit un fichier'],
  ['Grep', 'Cherche'],
  ['Glob', 'Cherche'],
  ['WebSearch', 'Consulte le web'],
  ['WebFetch', 'Consulte le web'],
  ['Agent', 'Lance un sous-agent'],
  ['Task', 'Lance un sous-agent'],
  ['mcp__x', 'Utilise un outil']
])('activite : %s → %s', (nom, attendu) => {
  expect(activite([outil(nom)])).toBe(attendu)
})

test('activite : le dernier outil sans résultat, sinon « Réfléchit »', () => {
  expect(activite([])).toBe('Réfléchit')
  expect(activite([outil('Bash', 'ok')])).toBe('Réfléchit')
  expect(activite([outil('Read'), outil('Bash', 'ok')])).toBe('Lit un fichier')
})

test('dureeTour', () => {
  expect(dureeTour(72_000)).toBe('1 min 12 s')
  expect(dureeTour(8_000)).toBe('8 s')
  expect(dureeTour(-5)).toBe('0 s')
  expect(dureeTour(3_700_000)).toBe('1 h 1 min')
})

test('texteJetons', () => {
  expect(texteJetons(0)).toBe('')
  expect(texteJetons(1)).toBe('1 token')
  expect(texteJetons(15)).toBe('15 tokens')
  expect(texteJetons(1234)).toBe('1,2 k tokens')
  expect(texteJetons(2000)).toBe('2 k tokens')
})
