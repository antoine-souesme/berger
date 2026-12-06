import { expect, test } from 'vitest'
import {
  commandeHote,
  commandeLancement,
  estHote,
  commandeReprise,
  comptesDe,
  lancementEnCours,
  shellLibre
} from '../src/shared/comptes'

test('comptesDe : ~/.claude et ~/.claude-<nom>, rien d’autre', () => {
  expect(
    comptesDe(['.claude', '.claude-antoine', '.claude.json', ".claude-l'autre"], '/m')
  ).toEqual([
    { nom: 'claude', dossier: '/m/.claude' },
    { nom: 'antoine', dossier: '/m/.claude-antoine' }
  ])
})

test('commandeLancement : variable seulement hors du compte par défaut', () => {
  expect(commandeLancement({ nom: 'claude', dossier: '/m/.claude' }, '/m')).toBe('claude')
  expect(commandeLancement({ nom: 'antoine', dossier: '/m/.claude-antoine' }, '/m')).toBe(
    "CLAUDE_CONFIG_DIR='/m/.claude-antoine' claude"
  )
  expect(() => commandeLancement({ nom: 'x', dossier: "/m/.claude-l'x" }, '/m')).toThrow()
})

const invite = { pid: 1, foreground: { pid: 1, cwd: '/x/mon dossier' } }
test.each([
  ['➜  berger git:(main) ✗', true],
  ['➜  berger git:(main)', true],
  ['➜  ~', true],
  ['➜  mon dossier', true],
  ['antoine@mac berger %', true],
  ['$', true],
  ['sortie\n❯ \n\n', true],
  ['➜  x git:(main) ls', false],
  ['➜  x ls', false],
  ['antoine@mac berger % echo 5%', false],
  ['dquote>', false],
  ['> echo 50%', false],
  ['', false]
])('shellLibre : %j → %s', (ecran, attendu) => {
  expect(shellLibre(invite, ecran)).toBe(attendu)
})

test('shellLibre : un programme tourne', () => {
  expect(shellLibre({ pid: 1, foreground: { pid: 2 } }, '➜  x')).toBe(false)
  expect(shellLibre({ pid: 1, foreground: null }, '➜  x')).toBe(false)
})

test('lancementEnCours : notre commande, même coupée par la largeur', () => {
  expect(
    lancementEnCours(
      "➜  x CLAUDE_CONFIG_DIR='/m/.clau\nde-antoine' claude\n",
      "CLAUDE_CONFIG_DIR='/m/.claude-antoine' claude"
    )
  ).toBe(true)
  expect(lancementEnCours('➜  x ls', 'claude')).toBe(false)
})

test('commandeReprise', () => {
  expect(commandeReprise({ nom: 'claude', dossier: '/m/.claude' }, '/m', 'ab-12')).toBe(
    'claude --resume ab-12'
  )
  expect(commandeReprise({ nom: 'antoine', dossier: '/m/.claude-antoine' }, '/m', 'ab-12')).toBe(
    "CLAUDE_CONFIG_DIR='/m/.claude-antoine' claude --resume ab-12"
  )
  expect(() => commandeReprise({ nom: 'claude', dossier: '/m/.claude' }, '/m', 'a;b')).toThrow()
})

test('commandeHote compte par défaut', () => {
  expect(
    commandeHote(
      { nom: 'claude', dossier: '/m/.claude' },
      '/m',
      '/A/Berger',
      '/A/out/main/hote.js',
      null
    )
  ).toBe(
    "ELECTRON_RUN_AS_NODE=1 '/A/Berger' '/A/out/main/hote.js' --berger-hote --compte '/m/.claude'"
  )
})

test('commandeHote avec reprise', () => {
  expect(
    commandeHote(
      { nom: 'antoine', dossier: '/m/.claude-antoine' },
      '/m',
      '/A/Berger',
      '/A/hote.js',
      'ab-12'
    )
  ).toBe(
    "ELECTRON_RUN_AS_NODE=1 '/A/Berger' '/A/hote.js' --berger-hote --compte '/m/.claude-antoine' --reprendre ab-12"
  )
})

test('commandeHote refuse un identifiant suspect', () => {
  const c = { nom: 'claude', dossier: '/m/.claude' }
  expect(() => commandeHote(c, '/m', '/A/Berger', '/A/hote.js', 'a; rm x')).toThrow()
  expect(() => commandeHote(c, '/m', "/A/l'app/Berger", '/A/hote.js', null)).toThrow()
  expect(() =>
    commandeHote({ nom: 'x', dossier: "/m/.claude-l'x" }, '/m', '/A/B', '/A/h.js', null)
  ).toThrow()
})

test('estHote', () => {
  expect(estHote(['/A/Berger', '/A/hote.js', '--berger-hote', '--compte', '/m/.claude'])).toBe(true)
  expect(estHote(['claude', '--resume', 'x'])).toBe(false)
  expect(estHote(undefined)).toBe(false)
})
