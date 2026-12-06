import { expect, test } from 'vitest'
import {
  ajouterSansDoublon,
  decouperMessage,
  estImage,
  imagesAEnvoyer,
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

test('imagesAEnvoyer : les images lisibles, dans l’ordre', async () => {
  const tailles: Record<string, number> = { '/a.png': 3, '/b.txt': 3, '/c.jpg': 9e6, '/d.gif': 1 }
  const lus: string[] = []
  const r = await imagesAEnvoyer(['/a.png', '/b.txt', '/c.jpg', '/d.gif'], {
    taille: async (c) => tailles[c],
    base64: async (c) => {
      lus.push(c)
      return `B64${c}`
    }
  })
  expect(r).toEqual([
    { media: 'image/png', donnees: 'B64/a.png' },
    { media: 'image/gif', donnees: 'B64/d.gif' }
  ])
  expect(lus).toEqual(['/a.png', '/d.gif'])
})

test('image illisible : chemin seul', async () => {
  const lever = async (): Promise<never> => {
    throw new Error('ENOENT')
  }
  expect(await imagesAEnvoyer(['/a.png'], { taille: lever, base64: lever })).toEqual([])
  expect(await imagesAEnvoyer(['/a.png'], { taille: async () => 3, base64: lever })).toEqual([])
})
