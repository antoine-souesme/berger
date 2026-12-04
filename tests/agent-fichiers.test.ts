import { expect, test } from 'vitest'
import {
  ajouterSansDoublon,
  doitAttendre,
  estImage,
  messageAvecFichiers
} from '../src/shared/agent-fichiers'

test('messageAvecFichiers : chemins échappés, puis le texte', () => {
  expect(messageAvecFichiers('Regarde', ['/a/été b.png'])).toBe('/a/été\\ b.png Regarde')
  expect(messageAvecFichiers('', ['/a/b.png', '/a/c'])).toBe('/a/b.png /a/c')
  expect(messageAvecFichiers('', [`/a/d'"e`])).toBe(`/a/d\\'\\"e`)
  expect(messageAvecFichiers('Regarde', [])).toBe('Regarde')
})

test('ajouterSansDoublon : un fichier déjà joint est ignoré', () => {
  expect(ajouterSansDoublon(['/a'], ['/a', '/b', '/b', ''])).toEqual(['/a', '/b'])
})

test('estImage : par extension, sans la casse', () => {
  expect(estImage('/a/B.PNG')).toBe(true)
  expect(estImage('/a/b.mp4')).toBe(false)
})

test('doitAttendre : seulement derrière une image pas encore prise', () => {
  expect(doitAttendre([])).toBe(false)
  expect(doitAttendre([{ chemins: [] }, { chemins: ['/a/b.txt'] }])).toBe(false)
  expect(doitAttendre([{ chemins: ['/a/capture.png'] }])).toBe(true)
})
