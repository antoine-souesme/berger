import { expect, test } from 'vitest'
import {
  commandesEnCours,
  lancement,
  lirePs,
  shellAArreter,
  tacheFinie
} from '../src/shared/arriere-plan'
import { lireEntrees, type Element, type SuiviJournal } from '../src/shared/conversation'

const outil = { resume: 'Suit la CI', detail: 'gh pr checks 103 --watch' }

test('lancement : numéro et fichier de sortie, sinon null', () => {
  expect(
    lancement({ backgroundTaskId: 'bgf1', backgroundOutputPath: '/tmp/x/bgf1.output' }, outil, 5)
  ).toEqual({
    id: 'bgf1',
    description: 'Suit la CI',
    commande: 'gh pr checks 103 --watch',
    sortie: '/tmp/x/bgf1.output',
    debut: 5
  })
  expect(lancement({ stdout: 'ok' }, outil, 5)).toBeNull()
  expect(lancement({ backgroundTaskId: '../x' }, outil, 5)).toBeNull()
  expect(lancement(null, outil, 5)).toBeNull()
  expect(
    lancement({ backgroundTaskId: 'b' }, { resume: '', detail: 'ls\npwd' }, 5)?.description
  ).toBe('ls')
})

test('tacheFinie : lit le numéro d’une notification de fin', () => {
  const n =
    '<task-notification>\n<task-id>bgf1</task-id>\n<status>completed</status>\n</task-notification>'
  expect(tacheFinie(n)).toBe('bgf1')
  expect(tacheFinie('voir <task-notification><task-id>bgf1</task-id><status>')).toBeNull()
  expect(tacheFinie('<task-notification><task-id>bgf1</task-id>')).toBeNull()
})

test('commandesEnCours : ignore celles d’avant le démarrage, trie', () => {
  const c = (id: string, debut: number) => ({
    id,
    description: id,
    commande: id,
    sortie: '',
    debut
  })
  const fonds = { b: c('b', 30), a: c('a', 20), v: c('v', 5) }
  expect(commandesEnCours(fonds, 10).map((x) => x.id)).toEqual(['a', 'b'])
  expect(commandesEnCours(fonds, null).map((x) => x.id)).toEqual(['v', 'a', 'b'])
  expect(commandesEnCours(undefined, null)).toEqual([])
})

const ligne = (o: object): string =>
  JSON.stringify({ uuid: Math.random().toString(36), timestamp: '2026-12-04T12:00:00.000Z', ...o })
const notification = (id: string) =>
  `<task-notification>\n<task-id>${id}</task-id>\n<status>completed</status>\n</task-notification>`

test('lireEntrees : suit le lancement et la fin des commandes en arrière-plan', () => {
  const lancer = (id: string, tool: string): string[] => [
    ligne({
      type: 'assistant',
      message: {
        content: [
          {
            type: 'tool_use',
            id: tool,
            name: 'Bash',
            input: { command: `sleep ${id}`, description: `Attend ${id}`, run_in_background: true }
          }
        ]
      }
    }),
    ligne({
      type: 'user',
      toolUseResult: { backgroundTaskId: id, backgroundOutputPath: `/tmp/${id}.output` },
      message: {
        content: [
          { type: 'tool_result', tool_use_id: tool, content: 'Command running in background' }
        ]
      }
    })
  ]
  const elements = new Map<string, Element>()
  const suivi: SuiviJournal = { dernier: 0 }
  lireEntrees(
    elements,
    [...lancer('a', 't1'), ...lancer('b', 't2'), ...lancer('c', 't3'), ...lancer('d', 't4')],
    {
      suivi
    }
  )
  expect(Object.keys(suivi.fonds ?? {}).sort()).toEqual(['a', 'b', 'c', 'd'])
  expect(suivi.fonds?.['a']).toMatchObject({
    description: 'Attend a',
    commande: 'sleep a',
    sortie: '/tmp/a.output'
  })
  lireEntrees(
    elements,
    [
      JSON.stringify({ type: 'queue-operation', operation: 'enqueue', content: notification('a') }),
      ligne({
        type: 'attachment',
        attachment: {
          type: 'queued_command',
          commandMode: 'task-notification',
          prompt: notification('b')
        }
      }),
      ligne({ type: 'user', message: { role: 'user', content: notification('c') } })
    ],
    { suivi }
  )
  expect(Object.keys(suivi.fonds ?? {})).toEqual(['d'])
})

test('shellAArreter : seul l’enfant direct de Claude, chef de son groupe', () => {
  const ps = lirePs('12967 17584 12967\n16489 12967 12967\n  900   1   900\n')
  expect(ps).toEqual([
    { pid: 12967, ppid: 17584, pgid: 12967 },
    { pid: 16489, ppid: 12967, pgid: 12967 },
    { pid: 900, ppid: 1, pgid: 900 }
  ])
  expect(shellAArreter(ps, 17584)).toBe(12967)
  expect(shellAArreter(ps, 4242)).toBeNull()
  expect(shellAArreter([{ pid: 5, ppid: 7, pgid: 3 }], 7)).toBeNull()
  expect(
    shellAArreter(
      [
        { pid: 5, ppid: 7, pgid: 5 },
        { pid: 6, ppid: 7, pgid: 6 }
      ],
      7
    )
  ).toBeNull()
  expect(lirePs('abc\n\n1 2')).toEqual([])
})
