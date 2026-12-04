import { expect, test } from 'vitest'
import { lireEntrees, type Element } from '../src/shared/conversation'
import {
  bilanTour,
  decouperTours,
  dureeCommande,
  nomModele,
  piedReponse,
  resumeTour,
  sortieCommande,
  texteReflexion
} from '../src/shared/tours'

const l = (o: object): string => JSON.stringify(o)
const t = (s: number): string => new Date(Date.UTC(2026, 11, 4, 13, 0, s)).toISOString()

test('le fil se coupe en tours : travail, puis réponse finale', () => {
  expect(
    decouperTours([
      { id: 'a', sorte: 'texte' },
      { id: 'm1', sorte: 'moi' },
      { id: 'x', sorte: 'texte' },
      { id: 'o1', sorte: 'travail' },
      { id: 'n', sorte: 'note' },
      { id: 'r1', sorte: 'texte' },
      { id: 'r2', sorte: 'texte' },
      { id: 'm2', sorte: 'moi' },
      { id: 'o2', sorte: 'travail' }
    ])
  ).toEqual([
    { moi: null, travail: [], reponse: ['a'] },
    { moi: 'm1', travail: ['x', 'o1'], reponse: ['r1', 'r2'] },
    { moi: 'm2', travail: ['o2'], reponse: [] }
  ])
})

test('le journal donne heures, modèle, tokens et réflexion', () => {
  const m = new Map<string, Element>()
  lireEntrees(m, [
    l({ type: 'user', uuid: 'a', timestamp: t(0), message: { content: 'Salut' } }),
    l({
      type: 'assistant',
      uuid: 'b',
      timestamp: t(8),
      message: {
        id: 'r1',
        model: 'claude-opus-5-5',
        usage: { output_tokens: 40 },
        content: [{ type: 'thinking', thinking: '', signature: 'x' }]
      }
    }),
    l({
      type: 'assistant',
      uuid: 'c',
      timestamp: t(9),
      message: {
        id: 'r1',
        model: 'claude-opus-5-5',
        usage: { output_tokens: 90 },
        content: [{ type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'ls' } }]
      }
    }),
    l({
      type: 'user',
      uuid: 'd',
      timestamp: t(12),
      message: { content: [{ type: 'tool_result', tool_use_id: 't1', content: 'a' }] }
    }),
    // Vide, juste après un outil : pas montrée.
    l({
      type: 'assistant',
      uuid: 'e',
      timestamp: t(14),
      message: { id: 'r2', content: [{ type: 'thinking', thinking: '' }] }
    }),
    l({
      type: 'assistant',
      uuid: 'f',
      timestamp: t(15),
      message: {
        id: 'r2',
        model: 'claude-opus-5-5',
        usage: { output_tokens: 30 },
        content: [{ type: 'text', text: 'Fini' }]
      }
    })
  ])
  const e = [...m.values()]
  expect(e.map((x) => x.type)).toEqual(['moi', 'reflexion', 'outil', 'texte'])
  expect(e[1]).toMatchObject({ type: 'reflexion', duree: 8000, texte: '' })
  expect(e[2]).toMatchObject({ moment: Date.parse(t(9)), fin: Date.parse(t(12)), msg: 'r1' })
  const b = bilanTour(e[0], e.slice(1))
  expect(b).toMatchObject({ etapes: 1, jetons: 120, modele: 'claude-opus-5-5' })
  expect(b.fin! - b.debut!).toBe(15000)
  expect(resumeTour(b)).toBe('A travaillé 15 s · 1 étape')
  expect(piedReponse(b, null)).toBe('15 s · Opus 5.5 · 120 tokens')
})

test('le bilan compte les fichiers modifiés, sans les échecs', () => {
  const modif = (id: string, fichier: string, plus: number, erreur = false): Element => ({
    id,
    type: 'outil',
    nom: 'Edit',
    resume: fichier,
    detail: '',
    fichier,
    diff: { morceaux: [], plus, moins: 1 },
    resultat: 'ok',
    erreur
  })
  const b = bilanTour(null, [
    modif('a', '/x/a.ts', 3),
    modif('b', '/x/a.ts', 2),
    modif('c', '/x/b.ts', 5),
    modif('d', '/x/c.ts', 9, true)
  ])
  expect(b).toMatchObject({ etapes: 4, fichiers: 2, plus: 10, moins: 3 })
  expect(resumeTour(b)).toBe('A travaillé · 4 étapes · 2 fichiers')
})

test('noms des modèles', () => {
  expect(nomModele('claude-opus-5-5')).toBe('Opus 5.5')
  expect(nomModele('claude-sonnet-4-5-20250929')).toBe('Sonnet 4.5')
  expect(nomModele('claude-3-5-haiku-20241022')).toBe('Haiku 3.5')
  expect(nomModele('claude-opus-4-6[1m]')).toBe('Opus 4.6')
  expect(nomModele('gpt-5')).toBe('gpt-5')
})

test('réflexion et durée des commandes', () => {
  expect(texteReflexion(8200)).toBe('A réfléchi 8 s')
  expect(texteReflexion(0)).toBe('A réfléchi')
  expect(dureeCommande(3240)).toBe('3,2 s')
  expect(dureeCommande(2000)).toBe('2 s')
  expect(dureeCommande(72_000)).toBe('1 min 12 s')
})

test('sortie d’une commande échouée : code, lignes réussies et ratées', () => {
  const s = sortieCommande('Exit code 1\n ✓ tri\n ✗ ordre\n  attendu')
  expect(s.code).toBe(1)
  expect(s.lignes.map((x) => x.sorte)).toEqual(['ok', 'echec', ''])
  expect(sortieCommande('Error: Exit code 2\nboum').code).toBe(2)
  expect(sortieCommande('rien').code).toBe(null)
})
