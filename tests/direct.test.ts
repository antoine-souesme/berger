import { expect, test } from 'vitest'
import {
  DIRECT_VIDE,
  appliquerDirect,
  dureeOutil,
  libelleEssai,
  texteCouvert,
  type Direct
} from '../src/shared/direct'

const flux = (event: Record<string, unknown>, parent: string | null = null): unknown => ({
  type: 'stream_event',
  event,
  parent_tool_use_id: parent
})
const debut = (id: string): unknown => flux({ type: 'message_start', message: { id } })
const bloc = (index: number, type: string): unknown =>
  flux({ type: 'content_block_start', index, content_block: { type } })
const morceau = (index: number, text: string): unknown =>
  flux({ type: 'content_block_delta', index, delta: { type: 'text_delta', text } })

const jouer = (messages: unknown[], d: Direct = DIRECT_VIDE, maintenant = 1000): Direct =>
  messages.reduce<Direct>((acc, m) => appliquerDirect(acc, m, maintenant), d)

test('texte au fil de l’eau', () => {
  const d = jouer([debut('msg_1'), bloc(0, 'text'), morceau(0, 'Bon'), morceau(0, 'jour')])
  expect(d.texte).toEqual({ msg: 'msg_1', rang: 0, texte: 'Bonjour' })
})

test('rang des blocs de texte d’un même message', () => {
  const d = jouer([
    debut('msg_1'),
    bloc(0, 'text'),
    morceau(0, 'Bonjour'),
    // Claude rend le bloc fini : le texte reste, le journal le remplacera.
    { type: 'assistant', message: { id: 'msg_1', content: [{ type: 'text', text: 'Bonjour' }] } },
    bloc(1, 'tool_use'),
    bloc(2, 'text')
  ])
  expect(d.texte).toEqual({ msg: 'msg_1', rang: 1, texte: '' })
  expect(jouer([morceau(2, 'Suite')], d).texte).toEqual({ msg: 'msg_1', rang: 1, texte: 'Suite' })
})

test('un bloc de texte vide ne compte pas dans le rang', () => {
  const d = jouer([debut('msg_1'), bloc(0, 'text'), morceau(0, '\n'), bloc(1, 'text')])
  expect(d.texte?.rang).toBe(0)
})

test('sous-agent ignoré', () => {
  const d = jouer([debut('msg_1'), bloc(0, 'text'), morceau(0, 'Bon')])
  expect(appliquerDirect(d, flux({ type: 'message_start', message: { id: 'x' } }, 'x'), 1)).toBe(d)
  expect(appliquerDirect(d, morceau(0, 'jour'), 1)).not.toBe(d)
  expect(
    appliquerDirect(
      d,
      flux(
        { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'z' } },
        'x'
      ),
      1
    )
  ).toBe(d)
})

test('rien ne change : même objet', () => {
  const d = jouer([debut('msg_1'), bloc(0, 'text')])
  expect(
    appliquerDirect(
      d,
      flux({ type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta' } }),
      1
    )
  ).toBe(d)
  expect(appliquerDirect(d, flux({ type: 'content_block_stop', index: 0 }), 1)).toBe(d)
  expect(appliquerDirect(d, null, 1)).toBe(d)
  expect(appliquerDirect(d, { type: 'user' }, 1)).toBe(d)
})

test('nouveau message', () => {
  const d = jouer([debut('msg_1'), bloc(0, 'text'), morceau(0, 'Bon')])
  expect(jouer([debut('msg_2')], d).texte).toBeNull()
  expect(jouer([debut('msg_2'), bloc(0, 'text')], d).texte).toEqual({
    msg: 'msg_2',
    rang: 0,
    texte: ''
  })
  expect(
    jouer(
      [{ type: 'assistant', parent_tool_use_id: null, message: { id: 'msg_9', content: [] } }],
      d
    ).texte
  ).toBeNull()
})

test('fin de tour efface le texte en cours', () => {
  const d = jouer([
    debut('msg_1'),
    bloc(0, 'text'),
    morceau(0, 'Bon'),
    { type: 'tool_progress', tool_use_id: 't1', elapsed_time_seconds: 9 },
    { type: 'system', subtype: 'permission_denied', tool_use_id: 't2', decision_reason: 'r' },
    { type: 'system', subtype: 'task_progress', tool_use_id: 'a1', summary: 's' },
    {
      type: 'system',
      subtype: 'api_retry',
      attempt: 1,
      max_retries: 10,
      retry_delay_ms: 1000,
      error_status: 529
    }
  ])
  const f = appliquerDirect(d, { type: 'result', subtype: 'success' }, 2000)
  expect(f.texte).toBeNull()
  expect(f.essai).toBeNull()
  expect(f.outils).toEqual({})
  expect(f.refus).toEqual({ t2: 'r' })
  expect(f.resumes).toEqual({ a1: 's' })
})

test('nouvel essai', () => {
  const d = appliquerDirect(
    DIRECT_VIDE,
    {
      type: 'system',
      subtype: 'api_retry',
      attempt: 2,
      max_retries: 10,
      retry_delay_ms: 8000,
      error_status: 529
    },
    1000
  )
  expect(d.essai).toEqual({ tentative: 2, max: 10, jusqua: 9000, statut: 529 })
  expect(appliquerDirect(d, debut('msg_1'), 1).essai).toBeNull()
  expect(
    appliquerDirect(d, { type: 'assistant', message: { id: 'm', content: [] } }, 1).essai
  ).toBeNull()
})

test('libellé de l’essai', () => {
  expect(libelleEssai({ tentative: 2, max: 10, jusqua: 9000, statut: 529 }, 1000)).toBe(
    'Serveur surchargé, nouvel essai dans 8 s (2 sur 10)'
  )
  expect(libelleEssai({ tentative: 2, max: 10, jusqua: 9000, statut: 500 }, 1000)).toBe(
    'Erreur du serveur (500), nouvel essai dans 8 s (2 sur 10)'
  )
  expect(libelleEssai({ tentative: 1, max: 3, jusqua: 9000, statut: null }, 1000)).toBe(
    'Erreur du serveur, nouvel essai dans 8 s (1 sur 3)'
  )
  expect(libelleEssai({ tentative: 1, max: 3, jusqua: 900, statut: 529 }, 1000)).toBe(
    'Serveur surchargé, nouvel essai dans 0 s (1 sur 3)'
  )
})

test('temps écoulé', () => {
  const d = appliquerDirect(
    DIRECT_VIDE,
    { type: 'tool_progress', tool_use_id: 't1', elapsed_time_seconds: 42 },
    1
  )
  expect(d.outils).toEqual({ t1: 42 })
  expect(dureeOutil(4)).toBeNull()
  expect(dureeOutil(5)).toBe('5 s')
  expect(dureeOutil(42)).toBe('42 s')
  expect(dureeOutil(190)).toBe('3 min 10')
  expect(dureeOutil(180)).toBe('3 min')
  expect(dureeOutil(65.6)).toBe('1 min 05')
})

test('résumé de sous-agent', () => {
  const d = appliquerDirect(
    DIRECT_VIDE,
    {
      type: 'system',
      subtype: 'task_progress',
      task_id: 'k',
      tool_use_id: 'a1',
      description: 'Explore',
      summary: 'Lit les tests'
    },
    1
  )
  expect(d.resumes).toEqual({ a1: 'Lit les tests' })
  const e = appliquerDirect(
    d,
    { type: 'system', subtype: 'task_progress', tool_use_id: 'a2', description: 'Cherche' },
    1
  )
  expect(e.resumes).toEqual({ a1: 'Lit les tests', a2: 'Cherche' })
})

test('refus automatique', () => {
  const d = appliquerDirect(
    DIRECT_VIDE,
    {
      type: 'system',
      subtype: 'permission_denied',
      tool_name: 'Bash',
      tool_use_id: 't2',
      decision_reason: 'règle deny',
      message: '…'
    },
    1
  )
  expect(d.refus).toEqual({ t2: 'règle deny' })
  const e = appliquerDirect(
    d,
    { type: 'system', subtype: 'permission_denied', tool_use_id: 't3', message: 'Non.' },
    1
  )
  expect(e.refus.t3).toBe('Non.')
})

test('texte couvert', () => {
  const t = { msg: 'msg_1', rang: 1, texte: '…' }
  expect(
    texteCouvert(t, [
      { type: 'texte', msg: 'msg_1' },
      { type: 'outil', msg: 'msg_1' },
      { type: 'texte', msg: 'msg_1' }
    ])
  ).toBe(true)
  expect(texteCouvert(t, [{ type: 'texte', msg: 'msg_1' }])).toBe(false)
  expect(texteCouvert({ ...t, rang: 0 }, [{ type: 'texte', msg: 'msg_2' }])).toBe(false)
})

test('début d’une commande (task_started) : le temps écoulé sans tool_progress', () => {
  const d = appliquerDirect(
    DIRECT_VIDE,
    { type: 'system', subtype: 'task_started', task_id: 'b1', tool_use_id: 't1', description: 'x' },
    5000
  )
  expect(d.debuts).toEqual({ t1: 5000 })
  expect(appliquerDirect(d, { type: 'system', subtype: 'task_started', task_id: 'b2' }, 1)).toBe(d)
  expect(appliquerDirect(d, { type: 'result', subtype: 'success' }, 6000).debuts).toEqual({})
})
