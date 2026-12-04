import { expect, test } from 'vitest'
import {
  ajouterSansDoublon,
  decouperMessage,
  doitAttendre,
  estImage,
  messageArrive,
  messageAvecFichiers,
  messageRepris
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

test('decouperMessage : les chemins de tête sont les fichiers joints', () => {
  const texte = messageAvecFichiers('regarde ça', ['/tmp/a b/image.png', '/Users/x/note.md'])
  expect(decouperMessage(texte)).toEqual({
    fichiers: ['/tmp/a b/image.png', '/Users/x/note.md'],
    morceaux: ['regarde ça']
  })
})

test('decouperMessage : un chemin dans le texte, sans la ponctuation qui le suit', () => {
  expect(decouperMessage('ouvre /src/main/agent.ts, puis lance /compact')).toEqual({
    fichiers: [],
    morceaux: ['ouvre ', { chemin: '/src/main/agent.ts' }, ', puis lance /compact']
  })
})

test('decouperMessage : un message fait d’un seul chemin', () => {
  expect(decouperMessage('/var/folders/T/image.png et ça ?')).toEqual({
    fichiers: ['/var/folders/T/image.png'],
    morceaux: ['et ça ?']
  })
})

test('messageArrive : un message de fichiers seuls ne prend pas n’importe quel message', () => {
  const image = { texte: '', chemins: ['/Users/a/photo écran.png'] }
  expect(messageArrive(image, 'Réponds seulement OK', 0)).toBe(false)
  expect(messageArrive(image, '', 0)).toBe(false)
  expect(messageArrive(image, '[Image #1]', 1)).toBe(true)
  expect(messageArrive(image, '', 1)).toBe(true)
  expect(messageArrive(image, '/Users/a/photo\\ écran.png', 0)).toBe(true)
  expect(messageArrive({ texte: 'salut', chemins: [] }, ' salut ', 0)).toBe(true)
  expect(messageArrive({ texte: 'lis', chemins: ['/a/b.md'] }, '/a/b.md lis', 0)).toBe(true)
  expect(messageArrive({ texte: '', chemins: [] }, '', 0)).toBe(false)
})

test('messageRepris : un chemin avec espace ou parenthèse, échappé dans le champ', () => {
  const a = { texte: '', chemins: ['/Users/a/mon fichier (1).pdf'] }
  expect(messageRepris(a, '/Users/a/mon\\ fichier\\ \\(1\\).pdf')).toBe(true)
  expect(messageRepris(a, 'autre chose')).toBe(false)
  expect(messageRepris(a, '')).toBe(false)
  expect(messageRepris({ texte: 'salut', chemins: [] }, 'salut\nça va')).toBe(true)
})

test('messageArrive : les accents d’un nom de fichier de macOS, réécrits par Claude Code', () => {
  // Sur le disque : « e » puis l'accent ; dans le journal : un seul caractère.
  const chemin = '/Bureau/Enregistrement de l’écran à 18.mov'.normalize('NFD')
  const journal = '/Bureau/Enregistrement\\ de\\ l’écran\\ à\\ 18.mov'.normalize('NFC')
  expect(messageArrive({ texte: '', chemins: [chemin] }, journal, 0)).toBe(true)
  expect(messageRepris({ texte: '', chemins: [chemin] }, journal)).toBe(true)
})
