import { expect, test } from 'vitest'
import {
  INTEGREES,
  chercher,
  commandeEnTete,
  commandesDeHote,
  commandesDuJournal,
  debutDeCommande,
  lireEntete,
  pluginsActifs,
  reunir
} from '../src/shared/commandes'

const c = (nom: string, description = ''): { nom: string; description: string } => ({
  nom,
  description
})

test('lireEntete : description simple, entre guillemets, en bloc ; skill interne refusé', () => {
  expect(lireEntete('---\nname: a\ndescription: Fait ceci\n---\ncorps')).toEqual({
    description: 'Fait ceci'
  })
  expect(lireEntete('---\ndescription: "Dit \\"oui\\" : vite"\n---')?.description).toBe(
    'Dit "oui" : vite'
  )
  expect(lireEntete('---\ndescription: >\n  un\n  deux\nname: a\n---')?.description).toBe('un deux')
  expect(lireEntete('---\ndescription: x\nuser-invocable: false\n---')).toBe(null)
  expect(lireEntete('sans en-tête')).toEqual({ description: '' })
})

test('pluginsActifs : activés seulement, et pour ce projet', () => {
  const installes = {
    plugins: {
      'a@m': [{ installPath: '/p/a' }],
      'b@m': [{ installPath: '/p/b' }],
      'c@m': [{ installPath: '/p/c', projectPath: '/autre' }]
    }
  }
  const compte = { enabledPlugins: { 'a@m': true, 'b@m': true, 'c@m': true } }
  expect(
    pluginsActifs(installes, [compte, null, { enabledPlugins: { 'b@m': false } }], '/ici')
  ).toEqual([{ nom: 'a', chemin: '/p/a' }])
  expect(pluginsActifs(null, [], '/ici')).toEqual([])
})

test('commandesDuJournal : la dernière liste, l’alias à taper', () => {
  const ligne = (names: string[], content: string): string =>
    JSON.stringify({ attachment: { type: 'skill_listing', content, names } })
  const journal = [
    ligne(['vieux'], '- vieux: x'),
    ligne(['a:b', 'ship-local'], '- a:b: Fait\n- pas un skill: x\n- ship-local (ship): Envoie'),
    '{"type":"user"}'
  ].join('\n')
  expect(commandesDuJournal(journal)).toEqual([c('a:b', 'Fait'), c('ship', 'Envoie')])
  expect(commandesDuJournal('')).toEqual([])
})

test('recherche et réunion', () => {
  const l = reunir([c('clear', '1')], [c('clear', '2'), c('antoine:handoff'), c('un-hand')])
  expect(l).toHaveLength(3)
  expect(l[0].description).toBe('1')
  expect(chercher(l, 'HAND').map((x) => x.nom)).toEqual(['antoine:handoff', 'un-hand'])
  expect(chercher(l, '')).toHaveLength(3)
  expect(debutDeCommande('/cl')).toBe('cl')
  expect(debutDeCommande('/')).toBe('')
  expect(debutDeCommande('/clear ')).toBe(null)
  expect(debutDeCommande('a /cl')).toBe(null)
})

test('commandeEnTete : seulement une commande connue', () => {
  const noms = new Set(['clear', 'antoine:handoff'])
  expect(commandeEnTete('/antoine:handoff plan.md', noms)).toBe('/antoine:handoff')
  expect(commandeEnTete('/tmp est plein', noms)).toBe(null)
  expect(commandeEnTete('dis /clear', noms)).toBe(null)
})

test('commandeEnTete : « ! » lance une commande du terminal', () => {
  expect(commandeEnTete('! ls -la', new Set())).toBe('!')
})

test('INTEGREES : /restart relance Claude Code', () => {
  expect(INTEGREES).toContainEqual({
    nom: 'restart',
    description: 'Relancer Claude Code et garder la session'
  })
})

test('INTEGREES : les écrans de la vue et /reload', () => {
  const noms = INTEGREES.map((c) => c.nom)
  for (const n of ['mcp', 'agents', 'context', 'cost', 'status', 'reload'])
    expect(noms).toContain(n)
  expect(INTEGREES).toContainEqual({ nom: 'mcp', description: 'Voir et gérer les serveurs MCP' })
  expect(INTEGREES).toContainEqual({
    nom: 'reload',
    description: 'Recharger les skills, les plugins et les styles de réponse'
  })
})

test('commandesDeHote : sans celles que Berger fait ou qui ouvrent un écran de Claude Code', () => {
  expect(
    commandesDeHote([
      { name: 'compact', description: 'Résume' },
      { name: 'model', description: 'x' },
      { name: 'usage', description: 'x' },
      { name: 'config', description: 'x' },
      { name: '__remote-workflow', description: 'x' },
      { name: 'antoine:discord', description: '(antoine) Discord' }
    ])
  ).toEqual([
    { nom: 'compact', description: 'Résume' },
    { nom: 'antoine:discord', description: '(antoine) Discord' }
  ])
  expect(commandesDeHote(null)).toEqual([])
})
