import { expect, test } from 'vitest'
import {
  age,
  commandeReprise,
  dossierDesJournaux,
  estCommandePermissions,
  filtrerConversations,
  lireConversation
} from '../src/shared/reprise'

const j = (...o: object[]): string => o.map((x) => JSON.stringify(x)).join('\n')
const moi = (texte: string, plus: object = {}): object => ({
  type: 'user',
  message: { role: 'user', content: texte },
  gitBranch: 'develop',
  ...plus
})

test('dossierDesJournaux : comme Claude Code', () => {
  expect(dossierDesJournaux('/Users/a/dev/playground/berger')).toBe(
    '-Users-a-dev-playground-berger'
  )
  expect(dossierDesJournaux('/a/b.c_d')).toBe('-a-b-c-d')
})

test('lireConversation : nom donné, puis titre de Claude, puis premier message', () => {
  const tete = j(
    moi('<local-command-caveat>x</local-command-caveat>', { isMeta: true }),
    moi('Corrige   le\nbouton')
  )
  expect(lireConversation(tete, '')).toEqual({ titre: 'Corrige le bouton', branche: 'develop' })
  const queue = j(
    { type: 'ai-title', aiTitle: 'Ancien' },
    { type: 'ai-title', aiTitle: 'Bouton corrigé' },
    moi('suite', { gitBranch: 'feature/x' })
  )
  expect(lireConversation(tete, queue)).toEqual({ titre: 'Bouton corrigé', branche: 'feature/x' })
  expect(
    lireConversation(tete, j({ type: 'custom-title', customTitle: 'salut' }) + '\n' + queue)?.titre
  ).toBe('salut')
})

test('lireConversation : « HEAD » n’est pas une branche', () => {
  expect(lireConversation(j(moi('a', { gitBranch: 'HEAD' })), '')?.branche).toBe(null)
})

test('lireConversation : une commande compte comme message, une ligne coupée est ignorée', () => {
  const tete = j(moi('<command-name>/clear</command-name><command-args></command-args>'))
  expect(lireConversation(tete, '"type":"ai-ti')?.titre).toBe('/clear')
  expect(lireConversation(j({ type: 'system' }), '')).toBe(null)
})

test('filtrerConversations : tous les mots, titre ou branche', () => {
  const l = [
    { id: 'a', titre: 'Vue agent : commandes', branche: 'develop', date: 0 },
    { id: 'b', titre: 'Charge CPU', branche: 'feature/cpu', date: 0 }
  ]
  expect(filtrerConversations(l, '').map((c) => c.id)).toEqual(['a', 'b'])
  expect(filtrerConversations(l, 'AGENT dev').map((c) => c.id)).toEqual(['a'])
  expect(filtrerConversations(l, 'cpu').map((c) => c.id)).toEqual(['b'])
})

test('age', () => {
  const h = 3600_000
  expect(age(0, 10_000)).toBe('à l’instant')
  expect(age(0, 5 * 60_000)).toBe('il y a 5 min')
  expect(age(0, 3 * h)).toBe('il y a 3 h')
  expect(age(0, 26 * h)).toBe('hier')
  expect(age(0, 24 * 4 * h)).toBe('il y a 4 jours')
})

test('commandeReprise et estCommandePermissions', () => {
  expect(commandeReprise('/resume')).toEqual({ cherche: '' })
  expect(commandeReprise('/resume  bouton rouge ')).toEqual({ cherche: 'bouton rouge' })
  expect(commandeReprise('/resumer')).toBe(null)
  expect(commandeReprise('dis /resume')).toBe(null)
  expect(estCommandePermissions('/permissions')).toBe(true)
  expect(estCommandePermissions('/allowed-tools ')).toBe(true)
  expect(estCommandePermissions('/permissions x')).toBe(false)
})
