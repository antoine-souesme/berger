import { expect, test, vi } from 'vitest'
import { creerAgentsPanneau } from '../src/main/agents-panneau'
import type { QueryFn } from '../src/hote/hote'
import { MOD_AGENT, type PlaceAgent, type PropsAgent } from '../src/shared/panneau-agent'
import { fauxSdk } from './faux/sdk'

const props = (p: Partial<PropsAgent> = {}): PropsAgent => ({
  compte: '/m/.claude-antoine',
  dossier: '/m/dev/x',
  session: null,
  berger: 'Berger',
  ...p
})

// Un document d'un space, d'un onglet, avec ces blocs d'agent.
const doc = (blocs: { id: string; props: PropsAgent }[]): unknown => ({
  spaces: [
    {
      id: 'sp1',
      tabs: [
        {
          id: 'tb1',
          root: {
            type: 'row',
            id: 'tb1',
            children: blocs.map((b) => ({
              type: 'block',
              id: b.id,
              content: { mod: MOD_AGENT, props: b.props }
            }))
          }
        }
      ]
    }
  ]
})

function monter(berger = 'Berger', avant: (p: PropsAgent) => Promise<void> = async () => {}) {
  const sdk = fauxSdk()
  const ecrits: { place: PlaceAgent; props: PropsAgent }[] = []
  const agents = creerAgentsPanneau({
    berger,
    maison: '/m',
    query: sdk.query as unknown as QueryFn,
    claude: () => '/m/.local/bin/claude',
    ecrireProps: async (place, p) => {
      await avant(p)
      ecrits.push({ place, props: p })
    }
  })
  return { sdk, ecrits, agents, r: () => sdk.requetes[sdk.requetes.length - 1] }
}

test('relance de Berger : aucun Claude lancé', async () => {
  const { sdk, agents, r } = monter()
  agents.synchroniser(
    doc([
      { id: 'p1', props: props({ session: 's-1' }) },
      { id: 'p2', props: props({ session: 's-2' }) }
    ])
  )
  expect(sdk.requetes).toHaveLength(0)
  expect(agents.terminaux().map((t) => [t.address, t.status?.state])).toEqual([
    ['agent:p1', 'idle'],
    ['agent:p2', 'idle']
  ])
  // Rien à arrêter ni à quitter : aucun Claude lancé pour autant.
  expect((await agents.ordre('p1', { n: 1, type: 'arreter' })).type).toBe('resultat')
  expect((await agents.ordre('p1', { n: 2, type: 'quitter' })).type).toBe('resultat')
  expect(sdk.requetes).toHaveLength(0)
  const n = await agents.ordre('p1', { n: 3, type: 'envoyer', texte: 'bonjour' })
  expect(n).toEqual({ type: 'resultat', n: 3, ok: true })
  expect(sdk.requetes).toHaveLength(1)
  expect(r().options.resume).toBe('s-1')
  expect(r().options.cwd).toBe('/m/dev/x')
  expect((r().options.env as Record<string, string>).CLAUDE_CONFIG_DIR).toBe('/m/.claude-antoine')
  await vi.waitFor(() => expect(r().recus).toHaveLength(1))
  await agents.fermerTout()
})

test('panneau d’un autre Berger : jamais lancé', async () => {
  const { sdk, agents } = monter('Berger')
  agents.synchroniser(doc([{ id: 'p1', props: props({ berger: 'Berger-dev' }) }]))
  expect(agents.proprietaire('p1')).toBe(false)
  await expect(agents.ordre('p1', { n: 1, type: 'envoyer', texte: 'x' })).rejects.toThrow(
    'Ce panneau est piloté par un autre Berger (Berger-dev).'
  )
  agents.lancer('p1')
  expect(sdk.requetes).toHaveLength(0)
  expect(agents.terminaux()[0].status?.state).toBe('idle')
  expect(agents.etat('p1')).toBeNull()
})

test('bloc disparu : Claude arrêté', async () => {
  const { agents, r } = monter()
  agents.synchroniser(doc([{ id: 'p1', props: props() }]))
  agents.lancer('p1')
  expect(r().fermee).toBe(false)
  agents.synchroniser(doc([]))
  await vi.waitFor(() => expect(r().fermee).toBe(true))
  expect(agents.terminaux()).toEqual([])
  expect(agents.props('p1')).toBeNull()
})

test('session changée : props suivies', async () => {
  const { agents, ecrits, r } = monter()
  agents.synchroniser(doc([{ id: 'p1', props: props() }]))
  agents.lancer('p1')
  r().emettre({ type: 'system', subtype: 'init', session_id: 's2', model: 'claude-haiku' })
  await vi.waitFor(() => expect(ecrits).toHaveLength(1))
  expect(ecrits[0].props.session).toBe('s2')
  expect(ecrits[0].place).toMatchObject({ space: 'sp1', onglet: 'tb1', panneau: 'p1' })
  // Le même état revu : une seule écriture par changement.
  r().emettre({ type: 'system', subtype: 'status', permissionMode: 'default' })
  await new Promise((ok) => setTimeout(ok, 20))
  expect(ecrits).toHaveLength(1)
  await agents.fermerTout()
})

test('session : une écriture ratée est refaite au prochain état', async () => {
  let rate = true
  const { agents, ecrits, r } = monter('Berger', async () => {
    if (rate) {
      rate = false
      throw new Error('core absent')
    }
  })
  const erreur = vi.spyOn(console, 'error').mockImplementation(() => {})
  agents.synchroniser(doc([{ id: 'p1', props: props() }]))
  agents.lancer('p1')
  // Les infos de départ (abonnement, modèle) sont parties : le prochain état est le nôtre.
  await new Promise((ok) => setTimeout(ok, 20))
  r().emettre({ type: 'system', subtype: 'init', session_id: 's2', model: 'claude-haiku' })
  await new Promise((ok) => setTimeout(ok, 20))
  expect(ecrits).toHaveLength(0)
  r().emettre({ type: 'system', subtype: 'status', permissionMode: 'default' })
  await vi.waitFor(() => expect(ecrits.map((e) => e.props.session)).toEqual(['s2']))
  erreur.mockRestore()
  await agents.fermerTout()
})

test('session : deux changements rapides, la dernière reste écrite', async () => {
  let lente = true
  const { agents, ecrits, r } = monter('Berger', async () => {
    if (lente) {
      lente = false
      await new Promise((ok) => setTimeout(ok, 50))
    }
  })
  agents.synchroniser(doc([{ id: 'p1', props: props() }]))
  agents.lancer('p1')
  r().emettre({ type: 'system', subtype: 'init', session_id: 's2', model: 'claude-haiku' })
  await new Promise((ok) => setTimeout(ok, 5))
  r().emettre({ type: 'system', subtype: 'init', session_id: 's3', model: 'claude-haiku' })
  await new Promise((ok) => setTimeout(ok, 120))
  expect(ecrits.map((e) => e.props.session).at(-1)).toBe('s3')
  await agents.fermerTout()
})

test('état bloqué, au travail, fini', async () => {
  const { agents, r } = monter()
  const changements = vi.fn()
  agents.surChangement(changements)
  agents.synchroniser(doc([{ id: 'p1', props: props() }]))
  await agents.ordre('p1', { n: 1, type: 'envoyer', texte: 'x' })
  expect(agents.terminaux()[0].status?.state).toBe('working')
  expect(agents.auTravail()).toBe(1)
  void r().demander('Bash', { command: 'ls' })
  await vi.waitFor(() => expect(agents.terminaux()[0].status?.state).toBe('blocked'))
  expect(changements).toHaveBeenCalled()
  const id = agents.etat('p1')!.demande!.id
  await agents.ordre('p1', {
    n: 2,
    type: 'repondre',
    id,
    reponse: { genre: 'permission', choix: 'oui' }
  })
  r().emettre({ type: 'result', subtype: 'success', is_error: false, result: 'ok' })
  await vi.waitFor(() => expect(agents.terminaux()[0].status?.state).toBe('done'))
  expect(agents.auTravail()).toBe(0)
  const t = agents.terminaux()[0]
  expect(t.turn).toBe(1)
  expect(typeof t.status_ms).toBe('number')
  await agents.fermerTout()
})

test('arrêter un panneau ferme son Claude', async () => {
  const { agents, r } = monter()
  agents.synchroniser(doc([{ id: 'p1', props: props() }]))
  agents.lancer('p1')
  await agents.arreter('p1')
  expect(r().fermee).toBe(true)
  expect(agents.etat('p1')).toBeNull()
})

test('le direct d’un panneau : celui de son Claude, vide à l’arrêt, rien pour un autre Berger', async () => {
  const { agents, r } = monter()
  agents.synchroniser(
    doc([
      { id: 'p1', props: props() },
      { id: 'p2', props: props({ berger: 'Berger-dev' }) }
    ])
  )
  const recus: { panneau: string; texte: string | null }[] = []
  agents.surDirect((panneau, d) => recus.push({ panneau, texte: d.texte?.texte ?? null }))
  expect(agents.direct('p1')).toBeNull()
  agents.lancer('p1')
  r().emettre({
    type: 'stream_event',
    parent_tool_use_id: null,
    event: { type: 'message_start', message: { id: 'm1' } }
  })
  r().emettre({
    type: 'stream_event',
    parent_tool_use_id: null,
    event: { type: 'content_block_start', index: 0, content_block: { type: 'text' } }
  })
  r().emettre({
    type: 'stream_event',
    parent_tool_use_id: null,
    event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Oui' } }
  })
  await vi.waitFor(() => expect(recus).toEqual([{ panneau: 'p1', texte: 'Oui' }]))
  expect(agents.direct('p1')?.texte?.texte).toBe('Oui')
  expect(agents.direct('p2')).toBeNull()
  await agents.arreter('p1')
  expect(recus.at(-1)).toEqual({ panneau: 'p1', texte: null })
  expect(agents.direct('p1')).toBeNull()
})

test('Claude d’avance : un par compte des panneaux de ce Berger, une seule fois', () => {
  const prepares: string[] = []
  const reserve = {
    preparer: (c: string) => void prepares.push(c),
    prendre: () => null,
    fermer: async () => {}
  }
  const sdk = fauxSdk()
  const agents = creerAgentsPanneau({
    berger: 'Berger',
    maison: '/m',
    query: sdk.query as unknown as QueryFn,
    claude: () => '/m/.local/bin/claude',
    ecrireProps: async () => {},
    reserve
  })
  const d = doc([
    { id: 'p1', props: props() },
    { id: 'p2', props: props() },
    { id: 'p3', props: props({ compte: '/m/.claude', berger: 'Berger-dev' }) }
  ])
  agents.synchroniser(d)
  agents.synchroniser(d)
  expect(prepares).toEqual(['/m/.claude-antoine'])
  agents.synchroniser(
    doc([
      { id: 'p1', props: props() },
      { id: 'p4', props: props({ compte: '/m/.claude' }) }
    ])
  )
  expect(prepares).toEqual(['/m/.claude-antoine', '/m/.claude'])
})
