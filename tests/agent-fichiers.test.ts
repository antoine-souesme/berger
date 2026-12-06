import { expect, test } from 'vitest'
import {
  ajouterSansDoublon,
  decouperMessage,
  estImage,
  imagesAEnvoyer,
  mediaDuContenu,
  mediaImage,
  messageArrive,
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

test('messageArrive : les accents d’un nom de fichier de macOS, réécrits par Claude Code', () => {
  // Sur le disque : « e » puis l'accent ; dans le journal : un seul caractère.
  const chemin = '/Bureau/Enregistrement de l’écran à 18.mov'.normalize('NFD')
  const journal = '/Bureau/Enregistrement\\ de\\ l’écran\\ à\\ 18.mov'.normalize('NFC')
  expect(messageArrive({ texte: '', chemins: [chemin] }, journal, 0)).toBe(true)
})

test('mediaImage : formats acceptés par Claude, moins de 5 Mo', () => {
  expect(mediaImage('/a/b.PNG', 10)).toBe('image/png')
  expect(mediaImage('/a/b.jpg', 10)).toBe('image/jpeg')
  expect(mediaImage('/a/b.jpeg', 10)).toBe('image/jpeg')
  expect(mediaImage('/a/b.webp', 10)).toBe('image/webp')
  expect(mediaImage('/a/b.gif', 10)).toBe('image/gif')
  expect(mediaImage('/a/b.mp4', 10)).toBeNull()
  expect(mediaImage('/a/b.heic', 10)).toBeNull()
  expect(mediaImage('/a/b.png', 5 * 1024 * 1024)).toBeNull()
  // L'API compte l'image en base64 (un tiers de plus) : 5 Mo encodés au plus.
  expect(mediaImage('/a/b.png', 4 * 1024 * 1024)).toBeNull()
  expect(mediaImage('/a/b.png', 3 * 1024 * 1024)).toBe('image/png')
})

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]).toString(
  'base64'
)
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46]).toString('base64')
const GIF = Buffer.from('GIF89a\x01\x00', 'latin1').toString('base64')
const WEBP = Buffer.from('RIFF\x10\x00\x00\x00WEBPVP8 ', 'latin1').toString('base64')

test('mediaDuContenu : le type lu dans les premiers octets', () => {
  expect(mediaDuContenu(PNG)).toBe('image/png')
  expect(mediaDuContenu(JPEG)).toBe('image/jpeg')
  expect(mediaDuContenu(GIF)).toBe('image/gif')
  expect(mediaDuContenu(WEBP)).toBe('image/webp')
  expect(mediaDuContenu(Buffer.from('bonjour tout le monde').toString('base64'))).toBeNull()
  expect(mediaDuContenu('')).toBeNull()
})

test('imagesAEnvoyer : les images lisibles, dans l’ordre, avec leur vrai type', async () => {
  const tailles: Record<string, number> = {
    '/a.png': 3,
    '/b.txt': 3,
    '/c.jpg': 9e6,
    '/d.gif': 1,
    '/e.png': 3,
    '/f.png': 3
  }
  const contenus: Record<string, string> = {
    '/a.png': PNG,
    '/d.gif': GIF,
    '/e.png': JPEG, // une photo enregistrée en .png
    '/f.png': Buffer.from('pas une image').toString('base64')
  }
  const lus: string[] = []
  const r = await imagesAEnvoyer(['/a.png', '/b.txt', '/c.jpg', '/d.gif', '/e.png', '/f.png'], {
    taille: async (c) => tailles[c],
    base64: async (c) => {
      lus.push(c)
      return contenus[c]
    }
  })
  expect(r).toEqual([
    { media: 'image/png', donnees: PNG },
    { media: 'image/gif', donnees: GIF },
    { media: 'image/jpeg', donnees: JPEG }
  ])
  expect(lus).toEqual(['/a.png', '/d.gif', '/e.png', '/f.png'])
})

test('image illisible : chemin seul', async () => {
  const lever = async (): Promise<never> => {
    throw new Error('ENOENT')
  }
  expect(await imagesAEnvoyer(['/a.png'], { taille: lever, base64: lever })).toEqual([])
  expect(await imagesAEnvoyer(['/a.png'], { taille: async () => 3, base64: lever })).toEqual([])
})
