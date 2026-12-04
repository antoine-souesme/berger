import { expect, test } from 'vitest'
import {
  artefactLie,
  jetonsDuTour,
  lireChoix,
  lireEntrees,
  texteTape,
  type Element,
  type SuiviJournal
} from '../src/shared/conversation'

const l = (o: object): string => JSON.stringify(o)

test('un outil reçoit son résultat', () => {
  const m = new Map<string, Element>()
  lireEntrees(m, [
    l({ type: 'user', uuid: 'a', message: { content: 'Salut' } }),
    l({
      type: 'assistant',
      uuid: 'b',
      message: {
        content: [
          { type: 'text', text: 'Je regarde' },
          { type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'ls' } }
        ]
      }
    })
  ])
  expect([...m.values()].map((e) => e.type)).toEqual(['moi', 'texte', 'outil'])
  const changes = lireEntrees(m, [
    l({
      type: 'user',
      uuid: 'c',
      message: { content: [{ type: 'tool_result', tool_use_id: 't1', content: 'a.txt' }] }
    })
  ])
  expect(changes).toMatchObject([{ id: 't1', resultat: 'a.txt', erreur: false }])
})

test('ni messages internes, ni sous-agents, ni lignes abîmées', () => {
  const m = new Map<string, Element>()
  lireEntrees(m, [
    '{abîmé',
    l({ type: 'user', uuid: 'a', isMeta: true, message: { content: 'x' } }),
    l({ type: 'user', uuid: 'b', isSidechain: true, message: { content: 'x' } }),
    l({ type: 'user', uuid: 'c', message: { content: '<task-notification>x' } })
  ])
  expect(m.size).toBe(0)
})

test('un message envoyé pendant le travail est montré', () => {
  const m = new Map<string, Element>()
  lireEntrees(m, [
    l({ type: 'attachment', uuid: 'a', attachment: { type: 'queued_command', prompt: 'Et ça ?' } })
  ])
  expect([...m.values()]).toMatchObject([{ type: 'moi', texte: 'Et ça ?' }])
})

test('une commande lancée est reconnue, un message non', () => {
  const m = new Map<string, Element>()
  lireEntrees(m, [
    l({
      type: 'user',
      uuid: 'a',
      message: {
        content:
          '<command-message>x:y</command-message>\n<command-name>/x:y</command-name>\n<command-args>z</command-args>'
      }
    }),
    l({ type: 'user', uuid: 'b', message: { content: '/tmp est plein' } })
  ])
  expect([...m.values()]).toMatchObject([
    { texte: '/x:y z', commande: '/x:y' },
    { texte: '/tmp est plein', commande: null }
  ])
})

test('texteTape : commandes et rappels', () => {
  expect(texteTape('<command-name>/clear</command-name><command-args></command-args>')).toBe(
    '/clear'
  )
  expect(texteTape('<system-reminder>x</system-reminder>\nBonjour')).toBe('Bonjour')
})

test('lireChoix : le texte et les options, sans le reste de l’écran', () => {
  const ecran = [
    '1. une liste',
    '2. ailleurs',
    '────────────────────',
    ' Bash command',
    '   npm test',
    '',
    ' Do you want to proceed?',
    ' ❯ 1. Yes',
    '   2. No, and tell Claude what to do',
    '',
    ' Esc to cancel'
  ].join('\n')
  expect(lireChoix(ecran)).toEqual({
    texte: ' Bash command\n   npm test\n\n Do you want to proceed?',
    options: [
      { touche: '1', libelle: 'Yes' },
      { touche: '2', libelle: 'No, and tell Claude what to do' }
    ]
  })
})

test('lireChoix : rien sans curseur ; des cases à cocher', () => {
  expect(lireChoix('1. a\n2. b')).toBeNull()
  expect(
    lireChoix(
      '❯ 1. [✔] Pomme\n  2. [ ] Poire\n  3. [ ] Type something\n     Submit\n────────────\n  4. Chat about this'
    )
  ).toMatchObject({
    cases: true,
    options: [
      { touche: '1', libelle: 'Pomme', coche: true },
      { touche: '2', libelle: 'Poire', coche: false }
    ]
  })
})

test('lireChoix : confiance d’un dossier, sans numéros', () => {
  const ecran = [
    '─'.repeat(40),
    ' Accessing workspace:',
    '',
    ' Security guide',
    '',
    ' ❯ No, exit',
    '   Yes, I trust this folder',
    '',
    ' Enter to confirm · Esc to cancel'
  ].join('\n')
  expect(lireChoix(ecran)).toEqual({
    texte: ' Accessing workspace:\n\n Security guide',
    options: [
      { touche: '1', libelle: 'No, exit' },
      { touche: '2', libelle: 'Yes, I trust this folder' }
    ],
    curseur: 0
  })
  expect(lireChoix(ecran.replace('Enter to confirm', 'Autre'))).toBeNull()
})

// Écran réel de Claude Code 2.1.335 (autorisation de Bash).
test('lireChoix : autorisation réelle, commande entre pointillés et option sur deux lignes', () => {
  const ecran = [
    '⏺ Creating essai.txt then waiting 3 seconds',
    '  ⎿  $ touch essai.txt && sleep 3',
    '',
    '─'.repeat(114),
    ' Bash command',
    ' Create essai.txt then wait 3 seconds',
    '╌'.repeat(114),
    ' touch essai.txt && sleep 3',
    '╌'.repeat(114),
    ' Do you want to proceed?',
    ' ❯ 1. Yes',
    '   2. Yes, and always allow access to',
    '      /private/var/folders/jj/8jn6ns855696s7j811pjxt3c0000gn/T/berger-essai-agent-XQanjO from this project',
    '   3. Yes, and switch to auto mode',
    '   4. No',
    '',
    ' Esc to cancel · Tab to amend · ctrl+x r to report unwanted prompt'
  ].join('\n')
  expect(lireChoix(ecran)).toEqual({
    texte:
      ' Bash command\n Create essai.txt then wait 3 seconds\n\n touch essai.txt && sleep 3\n\n Do you want to proceed?',
    options: [
      { touche: '1', libelle: 'Yes' },
      {
        touche: '2',
        libelle:
          'Yes, and always allow access to /private/var/folders/jj/8jn6ns855696s7j811pjxt3c0000gn/T/berger-essai-agent-XQanjO from this project'
      },
      { touche: '3', libelle: 'Yes, and switch to auto mode' },
      { touche: '4', libelle: 'No' }
    ]
  })
})

test('un message avec image mis en attente : son texte seul, et l’image comptée', () => {
  const m = new Map<string, Element>()
  lireEntrees(m, [
    l({
      type: 'attachment',
      uuid: 'a',
      attachment: {
        type: 'queued_command',
        prompt: [{ type: 'text', text: 'Regarde' }, { type: 'image' }]
      }
    })
  ])
  expect([...m.values()]).toMatchObject([{ type: 'moi', texte: 'Regarde', images: 1 }])
})

test('/compact : la note du résumé vient après la commande', () => {
  const m = new Map<string, Element>()
  lireEntrees(m, [
    l({ type: 'user', uuid: 'a', message: { content: 'Salut' } }),
    l({ type: 'system', subtype: 'compact_boundary', uuid: 'b' }),
    l({
      type: 'user',
      uuid: 'c',
      isCompactSummary: true,
      message: { content: 'This session is being continued…' }
    }),
    l({
      type: 'user',
      uuid: 'd',
      isMeta: true,
      message: { content: '<local-command-caveat>…</local-command-caveat>' }
    }),
    l({
      type: 'user',
      uuid: 'e',
      message: {
        content:
          '<command-name>/compact</command-name>\n<command-message>compact</command-message>\n<command-args></command-args>'
      }
    })
  ])
  expect([...m.values()].map((e) => (e.type === 'note' ? e.texte : e.type))).toEqual([
    'moi',
    'moi',
    'Conversation résumée'
  ])
})

test('résumé automatique, sans commande : la note est montrée', () => {
  const m = new Map<string, Element>()
  lireEntrees(m, [l({ type: 'system', subtype: 'compact_boundary', uuid: 'b' })])
  expect([...m.values()]).toMatchObject([{ type: 'note', texte: 'Conversation résumée' }])
})

test('résumé automatique : contexte plein, ou cache expiré après une pause', () => {
  const resume = (uuid: string, timestamp: string): string =>
    l({
      type: 'system',
      subtype: 'compact_boundary',
      uuid,
      timestamp,
      compactMetadata: { trigger: 'auto' }
    })
  const moi = (uuid: string, timestamp: string): string =>
    l({ type: 'user', uuid, timestamp, message: { content: 'Salut' } })
  const m = new Map<string, Element>()
  const suivi = { dernier: 0 }
  lireEntrees(m, [moi('a', '2026-12-04T09:00:00Z'), resume('b', '2026-12-04T09:00:02Z')], { suivi })
  // Lu plus tard : la pause compte depuis la dernière entrée du lot précédent.
  lireEntrees(m, [resume('c', '2026-12-04T09:55:02Z')], { suivi })
  expect(m.get('b')).toMatchObject({
    texte: 'Conversation résumée automatiquement : le contexte était plein'
  })
  expect(m.get('c')).toMatchObject({
    texte:
      'Conversation résumée automatiquement : en pause depuis 55 min, le cache de Claude allait expirer'
  })
})

test('lireEntrees : une commande lancée par « ! » et sa sortie', () => {
  const elements = new Map()
  const ligne = (uuid: string, content: string): string =>
    JSON.stringify({ type: 'user', uuid, message: { role: 'user', content } })
  lireEntrees(elements, [
    ligne('a', '<bash-input> ls -la</bash-input>'),
    ligne(
      'b',
      '<bash-stdout>a.txt\n\u001b[1mb.txt\u001b[0m</bash-stdout><bash-stderr></bash-stderr>'
    )
  ])
  expect(elements.get('a')).toMatchObject({ type: 'moi', texte: '! ls -la', commande: '!' })
  expect(elements.get('b')).toMatchObject({
    type: 'outil',
    nom: 'Bash',
    resume: 'ls -la',
    resultat: 'a.txt\nb.txt',
    erreur: false,
    parMoi: true
  })
})

test('lu en deux fois : la commande « ! » garde son nom, la note suit /compact', () => {
  const ligne = (uuid: string, content: string): string =>
    JSON.stringify({ type: 'user', uuid, message: { role: 'user', content } })
  const m = new Map<string, Element>()
  const suivi = { dernier: 0 }
  lireEntrees(m, [ligne('a', '<bash-input>npm run build</bash-input>')], { suivi })
  lireEntrees(m, [ligne('b', '<bash-stdout>fini</bash-stdout><bash-stderr></bash-stderr>')], {
    suivi
  })
  expect(m.get('b')).toMatchObject({ resume: 'npm run build' })

  const n = new Map<string, Element>()
  const suivi2 = { dernier: 0 }
  lireEntrees(n, [l({ type: 'system', subtype: 'compact_boundary', uuid: 'c' })], {
    suivi: suivi2
  })
  lireEntrees(n, [ligne('d', '<command-name>/compact</command-name>')], { suivi: suivi2 })
  expect([...n.keys()]).toEqual(['d', 'c'])
  // Sans la commande, la note paraît à la lecture suivante.
  const o = new Map<string, Element>()
  const suivi3 = { dernier: 0 }
  lireEntrees(o, [l({ type: 'system', subtype: 'compact_boundary', uuid: 'e' })], {
    suivi: suivi3
  })
  expect(o.size).toBe(0)
  lireEntrees(o, [], { suivi: suivi3 })
  expect([...o.keys()]).toEqual(['e'])
})

test('jetonsDuTour : chaque réponse comptée une fois, remis à zéro par un message tapé', () => {
  const rep = (uuid: string, id: string, n: number): string =>
    l({ type: 'assistant', uuid, message: { id, usage: { output_tokens: n }, content: [] } })
  const suivi = { dernier: 0 }
  const m = new Map<string, Element>()
  lireEntrees(m, [rep('a', 'm1', 10), rep('b', 'm1', 12), rep('c', 'm2', 5)], { suivi })
  expect(jetonsDuTour(suivi)).toBe(17)
  lireEntrees(m, [l({ type: 'user', uuid: 'd', message: { content: 'Salut' } })], { suivi })
  expect(jetonsDuTour(suivi)).toBe(0)
})

test('lireChoix : une question avec descriptions et une réponse libre', () => {
  const ecran = [
    '─'.repeat(120),
    ' ☐ Couleur',
    'Quelle est ta couleur préférée ?',
    '❯ 1. Bleu',
    '     Une couleur calme et stable,',
    '     souvent associée à la confiance.',
    '  2. Vert',
    '     Une couleur naturelle.',
    '  3. Type something.',
    '─'.repeat(120),
    '  4. Chat about this',
    'Enter to select · ↑/↓ to navigate · Esc to cancel'
  ].join('\n')
  expect(lireChoix(ecran)?.options).toEqual([
    {
      touche: '1',
      libelle: 'Bleu',
      detail: 'Une couleur calme et stable, souvent associée à la confiance.'
    },
    { touche: '2', libelle: 'Vert', detail: 'Une couleur naturelle.' },
    { touche: '3', libelle: 'Type something.', libre: true },
    { touche: '4', libelle: 'Chat about this' }
  ])
})

test('artefactLie : le dernier artefact publié, son titre gardé à la republication', () => {
  const m = new Map<string, Element>()
  const suivi: SuiviJournal = { dernier: 0 }
  const appel = (uuid: string, id: string, name: string): string =>
    l({
      type: 'assistant',
      uuid,
      message: { content: [{ type: 'tool_use', id, name, input: {} }] }
    })
  const reponse = (uuid: string, id: string, o: object, erreur = false): string =>
    l({
      type: 'user',
      uuid,
      message: {
        content: [
          {
            type: 'tool_result',
            tool_use_id: id,
            is_error: erreur,
            content: [
              { type: 'text', text: 'Une note avant le JSON' },
              { type: 'text', text: JSON.stringify(o) }
            ]
          }
        ]
      }
    })
  const N = 'mcp__claude-artifacts__'
  lireEntrees(
    m,
    [appel('a', 't1', N + 'guide'), reponse('b', 't1', { slug: 'x', title: 'Pas lui' })],
    { suivi }
  )
  expect(artefactLie(suivi)).toBeNull()
  lireEntrees(
    m,
    [
      appel('c', 't2', N + 'create_from_type'),
      reponse('d', 't2', { slug: 's1', title: 'Maquette', url: 'https://claude.ai/artifact/A' }),
      appel('e', 't3', N + 'publish_files'),
      reponse('f', 't3', { slug: 's1', url: 'https://claude.ai/artifact/A' })
    ],
    { suivi }
  )
  expect(artefactLie(suivi)).toEqual({ titre: 'Maquette', url: 'https://claude.ai/artifact/A' })
  // Une publication refusée ne change rien.
  lireEntrees(
    m,
    [
      appel('g', 't4', N + 'publish_version'),
      reponse('h', 't4', { slug: 's2', title: 'Non' }, true)
    ],
    { suivi }
  )
  expect(artefactLie(suivi)?.titre).toBe('Maquette')
})

test('messages d’information de Claude Code : montrés en note, sauf le résumé déjà noté', () => {
  const m = new Map<string, Element>()
  const info = (uuid: string, content: unknown, level = 'notice'): string =>
    l({ type: 'system', subtype: 'informational', level, uuid, content })
  lireEntrees(m, [
    info('a', 'Automatic compaction gave up: the conversation is still too long'),
    info('b', 'Unknown command: /cleart. Did you mean /clear?', 'warning'),
    info(
      'c',
      'Compacted while idle, before the prompt cache expired · turn off with "idleCompaction": false in settings.json'
    ),
    info('d', '  '),
    info('e', 42)
  ])
  // La commande inconnue n'est pas écrite au journal : elle est posée avant sa note.
  expect([...m.values()]).toEqual([
    {
      id: 'a',
      type: 'note',
      texte: 'Automatic compaction gave up: the conversation is still too long'
    },
    { id: 'b-commande', type: 'moi', texte: '/cleart', images: 0, commande: '/cleart' },
    { id: 'b', type: 'note', texte: 'Unknown command: /cleart. Did you mean /clear?' }
  ])
})
