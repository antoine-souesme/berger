import { expect, test, vi } from 'vitest'
import { creerHote, type QueryFn } from '../src/hote/hote'
import type { EtatHote } from '../src/shared/hote'
import { DIRECT_VIDE, type Direct } from '../src/shared/direct'
import { fauxSdk } from './faux/sdk'

function monter(
  o: {
    compte?: string
    reprendre?: string | null
    lever?: Error
    rewind?: (message: string, options?: { dryRun?: boolean }) => unknown
    rendus?: Record<string, unknown>
    leve?: Record<string, Error>
    reflexion?: 'resumee' | 'masquee' | 'coupee'
  } = {}
) {
  const sdk = fauxSdk({ lever: o.lever, rewind: o.rewind, rendus: o.rendus, leve: o.leve })
  const etats: EtatHote[] = []
  let finis = 0
  const hote = creerHote({
    compte: o.compte ?? '/m/.claude-antoine',
    maison: '/m',
    dossier: '/m/dev/x',
    reprendre: o.reprendre ?? null,
    claude: '/m/.local/share/claude/versions/2.1.337',
    query: sdk.query as unknown as QueryFn,
    fini: () => void finis++,
    ...(o.reflexion ? { reflexion: o.reflexion } : {})
  })
  hote.surEtat((e) => etats.push(e))
  return { sdk, etats, finis: () => finis, hote, r: () => sdk.requetes[sdk.requetes.length - 1] }
}

const texteDe = (m: Record<string, unknown>): unknown => (m.message as { content: unknown }).content

test('compte par défaut sans CLAUDE_CONFIG_DIR', () => {
  vi.stubEnv('CLAUDE_CONFIG_DIR', '/ailleurs')
  const { r } = monter({ compte: '/m/.claude' })
  const env = r().options.env as Record<string, string | undefined>
  expect('CLAUDE_CONFIG_DIR' in env).toBe(false)
  expect(env.PATH).toBe(process.env.PATH)
  expect(r().options.cwd).toBe('/m/dev/x')
  expect(r().options.pathToClaudeCodeExecutable).toBe('/m/.local/share/claude/versions/2.1.337')
  expect(r().options.settingSources).toEqual(['user', 'project', 'local'])
  expect(r().options.resume).toBeUndefined()
  vi.unstubAllEnvs()
})

test('outils d’artifacts allumés comme dans le terminal, sauf choix contraire', () => {
  vi.stubEnv('CLAUDE_CODE_ARTIFACT', undefined)
  expect((monter().r().options.env as Record<string, string>).CLAUDE_CODE_ARTIFACT).toBe('1')
  vi.stubEnv('CLAUDE_CODE_ARTIFACT', '0')
  expect((monter().r().options.env as Record<string, string>).CLAUDE_CODE_ARTIFACT).toBe('0')
  vi.unstubAllEnvs()
})

test('autre compte avec', () => {
  const { r } = monter({ reprendre: 'abc-1' })
  expect((r().options.env as Record<string, string>).CLAUDE_CONFIG_DIR).toBe('/m/.claude-antoine')
  expect(r().options.resume).toBe('abc-1')
})

test('envoi au repos puis pendant le travail', async () => {
  const { hote, r } = monter()
  expect(await hote.ordre({ n: 1, type: 'envoyer', texte: 'un' })).toEqual({
    type: 'resultat',
    n: 1,
    ok: true
  })
  expect(hote.etat().travaille).toBe(true)
  await hote.ordre({ n: 2, type: 'envoyer', texte: 'deux' })
  await vi.waitFor(() => expect(r().recus).toHaveLength(2))
  expect(texteDe(r().recus[0])).toBe('un')
  expect(r().recus[0].priority).toBeUndefined()
  expect(r().recus[1].priority).toBe('next')
})

test('init, résultat et fin du tour', async () => {
  const { hote, r, etats } = monter()
  await hote.ordre({ n: 1, type: 'envoyer', texte: 'un' })
  expect(hote.etat().debut).toBeGreaterThan(0)
  r().emettre({
    type: 'system',
    subtype: 'init',
    session_id: 's-1',
    model: 'claude-opus',
    permissionMode: 'default',
    claude_code_version: '2.1.337'
  })
  await vi.waitFor(() => expect(hote.etat().session).toBe('s-1'))
  expect(hote.etat().version).toBe('2.1.337')
  expect(hote.etat().modele).toBe('claude-opus')
  expect(hote.etat().mode).toBe('default')
  r().emettre({ type: 'result', subtype: 'success', is_error: false, result: 'ok' })
  await vi.waitFor(() => expect(hote.etat().travaille).toBe(false))
  await vi.waitFor(() => expect(hote.etat().contexte).toEqual({ pct: 62, remise: null }))
  expect(etats.some((e) => e.travaille)).toBe(true)
  expect(etats.at(-1)?.travaille).toBe(false)
})

test('limites d’usage', async () => {
  const { hote, r } = monter()
  r().emettre({
    type: 'rate_limit_event',
    rate_limit_info: {
      status: 'allowed',
      rateLimitType: 'five_hour',
      utilization: 0.42,
      resetsAt: 1_800_000_000
    }
  })
  await vi.waitFor(() =>
    expect(hote.etat().cinqHeures).toEqual({ pct: 42, remise: 1_800_000_000_000 })
  )
  r().emettre({
    type: 'rate_limit_event',
    rate_limit_info: { status: 'allowed', rateLimitType: 'seven_day', utilization: 7 }
  })
  await vi.waitFor(() => expect(hote.etat().semaine).toEqual({ pct: 7, remise: null }))
})

test('autorisation : état bloqué puis réponse', async () => {
  const { hote, r, etats } = monter()
  const p = r().demander('Bash', { command: 'ls' })
  const d = hote.etat().demande
  expect(d?.genre).toBe('permission')
  expect(etats.at(-1)?.demande?.id).toBe(d!.id)
  expect(
    await hote.ordre({
      n: 1,
      type: 'repondre',
      id: d!.id,
      reponse: { genre: 'permission', choix: 'oui' }
    })
  ).toEqual({
    type: 'resultat',
    n: 1,
    ok: true
  })
  expect(await p).toEqual({ behavior: 'allow', updatedInput: { command: 'ls' } })
  expect(hote.etat().demande).toBeNull()
  expect(etats.at(-1)?.demande).toBeNull()
})

test('rebranchement renvoie la demande en attente', async () => {
  const { hote, r } = monter()
  void r().demander('AskUserQuestion', {
    questions: [
      {
        question: 'Q ?',
        header: 'Q',
        options: [{ label: 'A', description: '' }],
        multiSelect: true
      }
    ]
  })
  const vus: EtatHote[] = []
  const fin = hote.surEtat((e) => vus.push(e))
  expect(vus[0].demande?.genre).toBe('question')
  fin()
  const vus2: EtatHote[] = []
  hote.surEtat((e) => vus2.push(e))
  expect(vus2[0].demande?.genre).toBe('question')
})

test('seconde réponse refusée', async () => {
  const { hote, r } = monter()
  const p = r().demander('Bash', { command: 'ls' })
  const id = hote.etat().demande!.id
  const rep = { genre: 'permission' as const, choix: 'non' as const }
  expect((await hote.ordre({ n: 1, type: 'repondre', id, reponse: rep })).ok).toBe(true)
  expect(await hote.ordre({ n: 2, type: 'repondre', id, reponse: rep })).toEqual({
    type: 'resultat',
    n: 2,
    ok: false,
    erreur: 'Déjà répondu.'
  })
  expect(await p).toEqual({ behavior: 'deny', message: 'Refusé par Antoine.' })
})

test('arrêt refuse la demande en attente', async () => {
  const { hote, r } = monter()
  const p = r().demander('Bash', { command: 'ls' })
  expect((await hote.ordre({ n: 1, type: 'arreter' })).ok).toBe(true)
  expect(await p).toEqual({ behavior: 'deny', message: 'Arrêté par Antoine.', interrupt: true })
  expect(r().appels.map((a) => a.quoi)).toContain('interrupt')
  expect(hote.etat().demande).toBeNull()
})

test('réglages à chaud', async () => {
  const { hote, r } = monter()
  await hote.ordre({ n: 1, type: 'regler', quoi: 'modele', valeur: 'sonnet' })
  await hote.ordre({ n: 2, type: 'regler', quoi: 'mode', valeur: 'plan' })
  await hote.ordre({ n: 3, type: 'regler', quoi: 'effort', valeur: 'high' })
  expect(r().appels).toEqual([
    { quoi: 'setModel', args: ['sonnet'] },
    { quoi: 'setPermissionMode', args: ['plan'] },
    { quoi: 'applyFlagSettings', args: [{ effortLevel: 'high' }] }
  ])
  expect(hote.etat()).toMatchObject({ modele: 'sonnet', mode: 'plan', effort: 'high' })
  expect((await hote.ordre({ n: 4, type: 'regler', quoi: 'mode', valeur: 'nimporte' })).ok).toBe(
    false
  )
})

test('commandes et arrêt d’une commande de fond', async () => {
  const { hote, r } = monter()
  expect(await hote.ordre({ n: 1, type: 'commandes' })).toEqual({
    type: 'resultat',
    n: 1,
    ok: true,
    valeur: [{ name: 'compact', description: 'Résume', argumentHint: '' }]
  })
  await hote.ordre({ n: 2, type: 'arreter-fond', tache: 'b7' })
  expect(r().appels.at(-1)).toEqual({ quoi: 'stopTask', args: ['b7'] })
})

test('nouvelle conversation refusée au travail', async () => {
  const { hote, sdk } = monter()
  await hote.ordre({ n: 1, type: 'envoyer', texte: 'un' })
  expect(await hote.ordre({ n: 2, type: 'nouvelle' })).toEqual({
    type: 'resultat',
    n: 2,
    ok: false,
    erreur: 'Claude travaille.'
  })
  expect(sdk.requetes).toHaveLength(1)
})

test('reprendre ouvre une requête avec resume', async () => {
  const { hote, sdk } = monter()
  expect((await hote.ordre({ n: 1, type: 'reprendre', session: 'old-1' })).ok).toBe(true)
  expect(sdk.requetes).toHaveLength(2)
  expect(sdk.requetes[0].fermee).toBe(true)
  expect(sdk.requetes[1].options.resume).toBe('old-1')
  expect(hote.etat().session).toBe('old-1')
  expect((await hote.ordre({ n: 2, type: 'nouvelle' })).ok).toBe(true)
  expect(sdk.requetes[2].options.resume).toBeUndefined()
  expect(hote.etat().session).toBeNull()
})

test('relancer reprend la session courante', async () => {
  const { hote, sdk, r } = monter()
  r().emettre({
    type: 'system',
    subtype: 'init',
    session_id: 's-9',
    model: 'm',
    permissionMode: 'default'
  })
  await vi.waitFor(() => expect(hote.etat().session).toBe('s-9'))
  expect((await hote.ordre({ n: 1, type: 'relancer' })).ok).toBe(true)
  expect(sdk.requetes[1].options.resume).toBe('s-9')
})

test('quitter au repos ferme et prévient', async () => {
  const { hote, r, finis } = monter()
  expect((await hote.ordre({ n: 1, type: 'quitter' })).ok).toBe(true)
  expect(r().fermee).toBe(true)
  expect(finis()).toBe(1)
})

test('erreur de lancement', async () => {
  const { hote, finis } = monter({ lever: new Error('claude introuvable') })
  await vi.waitFor(() => expect(hote.etat().erreur).toBe('claude introuvable'))
  await vi.waitFor(() => expect(finis()).toBe(1))
})

test('chemin de claude relu à chaque requête', async () => {
  const sdk = fauxSdk()
  let n = 0
  const hote = creerHote({
    compte: '/m/.claude',
    maison: '/m',
    dossier: '/m/x',
    reprendre: 's-1',
    claude: () => `/v/${++n}`,
    query: sdk.query as unknown as QueryFn
  })
  await hote.ordre({ n: 1, type: 'relancer' })
  expect(sdk.requetes.map((r) => r.options.pathToClaudeCodeExecutable)).toEqual(['/v/1', '/v/2'])
})

test('commandes : sans celles du terminal seul', async () => {
  const { hote, r } = monter()
  r().emettre({
    type: 'system',
    subtype: 'init',
    session_id: 's',
    model: 'm',
    permissionMode: 'default',
    terminal_slash_commands: ['compact']
  })
  await vi.waitFor(() => expect(hote.etat().session).toBe('s'))
  expect(await hote.ordre({ n: 1, type: 'commandes' })).toEqual({
    type: 'resultat',
    n: 1,
    ok: true,
    valeur: []
  })
})

test('relancer garde le modèle, l’effort et le mode choisis', async () => {
  const { hote, sdk } = monter()
  await hote.ordre({ n: 1, type: 'regler', quoi: 'modele', valeur: 'haiku' })
  await hote.ordre({ n: 2, type: 'regler', quoi: 'mode', valeur: 'default' })
  await hote.ordre({ n: 3, type: 'regler', quoi: 'effort', valeur: 'low' })
  expect((await hote.ordre({ n: 4, type: 'relancer' })).ok).toBe(true)
  await vi.waitFor(() =>
    expect(sdk.requetes[1].appels).toEqual([
      { quoi: 'setModel', args: ['haiku'] },
      { quoi: 'setPermissionMode', args: ['default'] },
      { quoi: 'applyFlagSettings', args: [{ effortLevel: 'low' }] }
    ])
  )
  expect(hote.etat()).toMatchObject({ modele: 'haiku', mode: 'default', effort: 'low' })
})

test('le mode changé par Claude (fin de plan) remplace le mode choisi', async () => {
  const { hote, sdk, r } = monter()
  await hote.ordre({ n: 1, type: 'regler', quoi: 'mode', valeur: 'plan' })
  r().emettre({ type: 'system', subtype: 'status', status: null, permissionMode: 'acceptEdits' })
  await vi.waitFor(() => expect(hote.etat().mode).toBe('acceptEdits'))
  await hote.ordre({ n: 2, type: 'relancer' })
  await vi.waitFor(() =>
    expect(sdk.requetes[1].appels).toEqual([{ quoi: 'setPermissionMode', args: ['acceptEdits'] }])
  )
})

test('en-tête dès le lancement, avant tout message', async () => {
  const { hote } = monter()
  await vi.waitFor(() => expect(hote.etat().abonnement).toBe('Claude Max'))
  expect(hote.etat().modele).toBe('claude-opus-5-5')
  expect(hote.etat().version).toBe('2.1.337')
  expect(hote.etat().session).toBe(null)
})

const flux = (event: Record<string, unknown>): Record<string, unknown> => ({
  type: 'stream_event',
  event,
  parent_tool_use_id: null
})

test('options du direct', () => {
  const { r } = monter()
  expect(r().options.includePartialMessages).toBe(true)
  expect(r().options.agentProgressSummaries).toBe(true)
})

test('le direct suit les messages', async () => {
  vi.useFakeTimers()
  try {
    const { hote, r } = monter()
    const recus: Direct[] = []
    hote.surDirect((d) => recus.push(d))
    r().emettre(flux({ type: 'message_start', message: { id: 'msg_1' } }))
    r().emettre(flux({ type: 'content_block_start', index: 0, content_block: { type: 'text' } }))
    r().emettre(
      flux({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Bon' } })
    )
    r().emettre(
      flux({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'jour' } })
    )
    await vi.advanceTimersByTimeAsync(0)
    expect(hote.direct().texte?.texte).toBe('Bonjour')
    expect(recus).toHaveLength(0)
    await vi.advanceTimersByTimeAsync(100)
    expect(recus).toHaveLength(1)
    expect(recus[0].texte?.texte).toBe('Bonjour')
    // Rien de neuf : rien d'envoyé.
    await vi.advanceTimersByTimeAsync(500)
    expect(recus).toHaveLength(1)
  } finally {
    vi.useRealTimers()
  }
})

test('une nouvelle requête remet le direct à zéro', async () => {
  const { hote, r } = monter()
  r().emettre(flux({ type: 'message_start', message: { id: 'msg_1' } }))
  r().emettre(flux({ type: 'content_block_start', index: 0, content_block: { type: 'text' } }))
  r().emettre(
    flux({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Bon' } })
  )
  r().emettre({ type: 'system', subtype: 'permission_denied', tool_use_id: 't', message: 'Non' })
  await vi.waitFor(() => expect(hote.direct().texte?.texte).toBe('Bon'))
  expect((await hote.ordre({ n: 1, type: 'nouvelle' })).ok).toBe(true)
  expect(hote.direct()).toEqual(DIRECT_VIDE)
})

test('mise en arrière-plan', async () => {
  const { hote, r } = monter()
  expect(await hote.ordre({ n: 1, type: 'arriere-plan', outil: 't1' })).toEqual({
    type: 'resultat',
    n: 1,
    ok: true,
    valeur: true
  })
  expect(r().appels.at(-1)).toEqual({ quoi: 'backgroundTasks', args: ['t1'] })
  await hote.ordre({ n: 2, type: 'arriere-plan' })
  expect(r().appels.at(-1)).toEqual({ quoi: 'backgroundTasks', args: [] })
})

test('mise en arrière-plan sans Claude lancé', async () => {
  const { hote } = monter({ lever: new Error('claude introuvable') })
  await vi.waitFor(() => expect(hote.etat().erreur).toBe('claude introuvable'))
  expect(await hote.ordre({ n: 1, type: 'arriere-plan', outil: 't1' })).toEqual({
    type: 'resultat',
    n: 1,
    ok: false,
    erreur: 'Claude n’est pas lancé.'
  })
})

test('images dans le message', async () => {
  const { hote, r } = monter()
  await hote.ordre({
    n: 1,
    type: 'envoyer',
    texte: 'Quelle couleur ? /tmp/a.png',
    images: [{ media: 'image/png', donnees: 'QUJD' }]
  })
  await vi.waitFor(() => expect(r().recus).toHaveLength(1))
  expect(texteDe(r().recus[0])).toEqual([
    { type: 'text', text: 'Quelle couleur ? /tmp/a.png' },
    { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'QUJD' } }
  ])
  await hote.ordre({ n: 2, type: 'envoyer', texte: 'sans', images: [] })
  await vi.waitFor(() => expect(r().recus).toHaveLength(2))
  expect(texteDe(r().recus[1])).toBe('sans')
})

test('Claude arrêté seul : le direct repart de zéro', async () => {
  const { hote, r } = monter()
  r().emettre(flux({ type: 'message_start', message: { id: 'msg_1' } }))
  r().emettre(flux({ type: 'content_block_start', index: 0, content_block: { type: 'text' } }))
  r().emettre(
    flux({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Bon' } })
  )
  await vi.waitFor(() => expect(hote.direct().texte?.texte).toBe('Bon'))
  r().finir()
  await vi.waitFor(() => expect(hote.etat().erreur).toMatch(/arrêté/))
  expect(hote.direct()).toEqual(DIRECT_VIDE)
})

const init = (session: string): Record<string, unknown> => ({
  type: 'system',
  subtype: 'init',
  session_id: session,
  model: 'm',
  permissionMode: 'default'
})

test('suivi des fichiers allumé', () => {
  expect(monter().r().options.enableFileCheckpointing).toBe(true)
})

test('aperçu du retour : rewindFiles à blanc', async () => {
  const apercu = { canRewind: true, filesChanged: ['a.ts'], insertions: 2, deletions: 1 }
  const { hote, r } = monter({ rewind: () => apercu })
  expect(await hote.ordre({ n: 1, type: 'apercu-retour', message: 'u3' })).toEqual({
    type: 'resultat',
    n: 1,
    ok: true,
    valeur: apercu
  })
  expect(r().appels).toContainEqual({ quoi: 'rewindFiles', args: ['u3', { dryRun: true }] })
  expect((await hote.ordre({ n: 2, type: 'retour-code', message: 'u3' })).ok).toBe(true)
  expect(r().appels.at(-1)).toEqual({ quoi: 'rewindFiles', args: ['u3'] })
})

test('aperçu du retour : Claude lancé d’abord s’il ne l’est pas', async () => {
  const { hote, sdk } = monter({ reprendre: 's-1' })
  await hote.ordre({ n: 1, type: 'quitter' })
  const avant = sdk.requetes.length
  expect((await hote.ordre({ n: 2, type: 'apercu-retour', message: 'u3' })).ok).toBe(true)
  expect(sdk.requetes).toHaveLength(avant + 1)
  expect(sdk.requetes.at(-1)!.options.resume).toBe('s-1')
})

test('retour refusé pendant le travail', async () => {
  const { hote, sdk, r } = monter()
  await hote.ordre({ n: 1, type: 'envoyer', texte: 'un' })
  for (const x of [
    { n: 2, type: 'apercu-retour' as const, message: 'u1' },
    { n: 3, type: 'retour-code' as const, message: 'u1' },
    { n: 4, type: 'retour-conversation' as const, point: 'u0' }
  ])
    expect(await hote.ordre(x)).toEqual({
      type: 'resultat',
      n: x.n,
      ok: false,
      erreur: 'Claude travaille.'
    })
  expect(sdk.requetes).toHaveLength(1)
  expect(r().appels.filter((a) => a.quoi === 'rewindFiles')).toEqual([])
})

test('retour de la conversation : coupée au point, sur une copie', async () => {
  const { hote, sdk, r } = monter()
  r().emettre(init('s-1'))
  await vi.waitFor(() => expect(hote.etat().session).toBe('s-1'))
  await hote.ordre({ n: 1, type: 'regler', quoi: 'modele', valeur: 'haiku' })
  await hote.ordre({ n: 2, type: 'regler', quoi: 'mode', valeur: 'acceptEdits' })
  await hote.ordre({ n: 3, type: 'regler', quoi: 'effort', valeur: 'low' })
  expect((await hote.ordre({ n: 4, type: 'retour-conversation', point: 'u2' })).ok).toBe(true)
  expect(sdk.requetes[0].fermee).toBe(true)
  expect(sdk.requetes[1].options).toMatchObject({
    resume: 's-1',
    resumeSessionAt: 'u2',
    forkSession: true
  })
  await vi.waitFor(() =>
    expect(sdk.requetes[1].appels).toEqual([
      { quoi: 'setModel', args: ['haiku'] },
      { quoi: 'setPermissionMode', args: ['acceptEdits'] },
      { quoi: 'applyFlagSettings', args: [{ effortLevel: 'low' }] }
    ])
  )
  r().emettre(init('s-2'))
  await vi.waitFor(() => expect(hote.etat().session).toBe('s-2'))
})

test('retour au premier message : conversation neuve', async () => {
  const { hote, sdk, r } = monter()
  r().emettre(init('s-1'))
  await vi.waitFor(() => expect(hote.etat().session).toBe('s-1'))
  expect((await hote.ordre({ n: 1, type: 'retour-conversation', point: null })).ok).toBe(true)
  expect(sdk.requetes[1].options.resume).toBeUndefined()
  expect(sdk.requetes[1].options.resumeSessionAt).toBeUndefined()
  expect(hote.etat().session).toBeNull()
})

test('refus de coupure (résultat) : rouvert sans coupure, erreur dite', async () => {
  const { hote, sdk, r } = monter()
  r().emettre(init('s-1'))
  await vi.waitFor(() => expect(hote.etat().session).toBe('s-1'))
  await hote.ordre({ n: 1, type: 'retour-conversation', point: 'u2' })
  r().emettre({
    type: 'result',
    subtype: 'error_during_execution',
    is_error: true,
    errors: ['Resume rejected by --resume-drops-turn: queued message']
  })
  await vi.waitFor(() => expect(sdk.requetes).toHaveLength(3))
  expect(sdk.requetes[1].fermee).toBe(true)
  expect(sdk.requetes[2].options.resume).toBe('s-1')
  expect(sdk.requetes[2].options.resumeSessionAt).toBeUndefined()
  expect(sdk.requetes[2].options.forkSession).toBeUndefined()
  expect(hote.etat().session).toBe('s-1')
  expect(hote.etat().coupe).toBeNull()
  expect(hote.etat().erreur).toBe('Claude a refusé de revenir à ce message.')
  await new Promise((ok) => setTimeout(ok, 20))
  expect(sdk.requetes).toHaveLength(3) // jamais de nouvel essai
})

test('refus de coupure (exception) : rouvert sans coupure', async () => {
  const { hote, sdk, r } = monter()
  r().emettre(init('s-1'))
  await vi.waitFor(() => expect(hote.etat().session).toBe('s-1'))
  await hote.ordre({ n: 1, type: 'retour-conversation', point: 'u2' })
  r().echouer(
    new Error('Claude Code returned an error result: Resume rejected by --resume-drops-turn: x')
  )
  await vi.waitFor(() => expect(sdk.requetes).toHaveLength(3))
  expect(sdk.requetes[2].options.resume).toBe('s-1')
  expect(sdk.requetes[2].options.resumeSessionAt).toBeUndefined()
  expect(hote.etat().erreur).toBe('Claude a refusé de revenir à ce message.')
})

test('retour de la conversation : la coupure est dans l’état jusqu’à la copie', async () => {
  const { hote, sdk, r } = monter()
  r().emettre(init('s-1'))
  await vi.waitFor(() => expect(hote.etat().session).toBe('s-1'))
  expect(hote.etat().coupe).toBeNull()
  await hote.ordre({ n: 1, type: 'retour-conversation', point: 'u2' })
  expect(hote.etat()).toMatchObject({ session: 's-1', coupe: 'u2' })
  // Relancé avant tout message : la même coupure.
  await hote.ordre({ n: 2, type: 'relancer' })
  expect(sdk.requetes[2].options).toMatchObject({ resume: 's-1', resumeSessionAt: 'u2' })
  expect(hote.etat().coupe).toBe('u2')
  r().emettre(init('s-2'))
  await vi.waitFor(() => expect(hote.etat().session).toBe('s-2'))
  expect(hote.etat().coupe).toBeNull()
  await hote.ordre({ n: 3, type: 'relancer' })
  expect(sdk.requetes[3].options.resume).toBe('s-2')
  expect(sdk.requetes[3].options.resumeSessionAt).toBeUndefined()
})

test('retour puis /resume ailleurs : plus de coupure', async () => {
  const { hote, sdk, r } = monter()
  r().emettre(init('s-1'))
  await vi.waitFor(() => expect(hote.etat().session).toBe('s-1'))
  await hote.ordre({ n: 1, type: 'retour-conversation', point: 'u2' })
  await hote.ordre({ n: 2, type: 'reprendre', session: 's-9' })
  expect(hote.etat().coupe).toBeNull()
  await hote.ordre({ n: 3, type: 'reprendre', session: 's-1' })
  expect(sdk.requetes[3].options.resumeSessionAt).toBeUndefined()
})

// --- Écrans, rechargement, réflexion, dialogue de refus -------------------------------

const REFUS = {
  originalModel: 'claude-opus-5-5',
  fallbackModel: 'claude-sonnet-4-6',
  guidanceText: 'Essaie un autre modèle.'
}

test('options du dialogue de refus', () => {
  const { r } = monter()
  expect(r().options.supportedDialogKinds).toEqual(['refusal_fallback_prompt'])
  expect(typeof r().options.onUserDialog).toBe('function')
})

test('dialogue de refus répondu dans la carte', async () => {
  const { hote, r } = monter()
  const d = r().dialogue('refusal_fallback_prompt', REFUS)
  const demande = hote.etat().demande
  expect(demande).toMatchObject({
    genre: 'refus',
    titre: 'Opus 5.5 a refusé cette demande.',
    texte: 'Essaie un autre modèle.',
    lien: null,
    modele: 'Sonnet 4.6'
  })
  // Une réponse d'un autre genre est refusée sans fermer la carte.
  expect(
    await hote.ordre({
      n: 1,
      type: 'repondre',
      id: demande!.id,
      reponse: { genre: 'permission', choix: 'oui' }
    })
  ).toMatchObject({ ok: false })
  expect(hote.etat().demande).not.toBeNull()
  expect(
    (
      await hote.ordre({
        n: 2,
        type: 'repondre',
        id: demande!.id,
        reponse: { genre: 'refus', choix: 'retry_fallback' }
      })
    ).ok
  ).toBe(true)
  expect(await d.reponse).toEqual({ behavior: 'completed', result: 'retry_fallback' })
  expect(hote.etat().demande).toBeNull()
})

test('dialogue d’un autre genre : annulé sans rien montrer', async () => {
  const { hote, r } = monter()
  const d = r().dialogue('autre_chose', { x: 1 })
  expect(hote.etat().demande).toBeNull()
  expect(await d.reponse).toEqual({ behavior: 'cancelled' })
})

test('dialogue annulé', async () => {
  const { hote, r } = monter()
  const d = r().dialogue('refusal_fallback_prompt', REFUS)
  const id = hote.etat().demande!.id
  d.annuler()
  expect(hote.etat().demande).toBeNull()
  expect(await d.reponse).toEqual({ behavior: 'cancelled' })
  expect(
    await hote.ordre({
      n: 1,
      type: 'repondre',
      id,
      reponse: { genre: 'refus', choix: 'cancelled' }
    })
  ).toMatchObject({ ok: false, erreur: 'Déjà répondu.' })
})

test('dialogue de refus arrêté par Antoine : annulé une seule fois', async () => {
  const { hote, r } = monter()
  const d = r().dialogue('refusal_fallback_prompt', REFUS)
  await hote.ordre({ n: 1, type: 'arreter' })
  expect(await d.reponse).toEqual({ behavior: 'cancelled' })
  d.annuler()
  expect(hote.etat().demande).toBeNull()
})

test('dialogue de refus : le texte retiré quitte le direct', async () => {
  const { hote, r } = monter()
  r().emettre(flux({ type: 'message_start', message: { id: 'msg_1' } }))
  r().emettre(flux({ type: 'content_block_start', index: 0, content_block: { type: 'text' } }))
  r().emettre(
    flux({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Bon' } })
  )
  await vi.waitFor(() => expect(hote.direct().texte?.texte).toBe('Bon'))
  r().dialogue('refusal_fallback_prompt', { ...REFUS, retractedMessageUuids: ['u1'] })
  expect(hote.direct().texte).toBeNull()
})

test('écrans : les méthodes du SDK', async () => {
  const mcp = [{ name: 'x', status: 'connected' }]
  const { hote, r } = monter({
    rendus: {
      mcpServerStatus: mcp,
      supportedAgents: [{ name: 'Explore', description: 'Cherche' }],
      accountInfo: { email: 'a@b.fr', subscriptionType: 'max' }
    }
  })
  expect(await hote.ordre({ n: 1, type: 'ecran', quoi: 'mcp' })).toEqual({
    type: 'resultat',
    n: 1,
    ok: true,
    valeur: mcp
  })
  expect((await hote.ordre({ n: 2, type: 'ecran', quoi: 'agents' })).valeur).toEqual([
    { name: 'Explore', description: 'Cherche' }
  ])
  await hote.ordre({ n: 3, type: 'ecran', quoi: 'contexte' })
  // Le détail complet (pas le résumé de la jauge).
  expect(r().appels.find((a) => a.quoi === 'getContextUsage')?.args).toEqual([])
  const statut = (await hote.ordre({ n: 4, type: 'ecran', quoi: 'statut' })) as {
    valeur: Record<string, unknown>
  }
  expect(statut.valeur).toMatchObject({
    compte: { email: 'a@b.fr', subscriptionType: 'max' },
    version: '2.1.337',
    dossier: '/m/dev/x',
    compteDossier: '/m/.claude-antoine',
    mcp
  })
})

test('écran du coût : les tours depuis le lancement', async () => {
  const { hote, r } = monter({
    rendus: { usage: { session: { total_cost_usd: 0.5 }, rate_limits: null } }
  })
  r().emettre({
    type: 'result',
    subtype: 'success',
    is_error: false,
    result: 'ok',
    total_cost_usd: 0.25,
    duration_ms: 1000,
    usage: { input_tokens: 3, output_tokens: 4 },
    modelUsage: {}
  })
  await vi.waitFor(async () =>
    expect(
      (
        (await hote.ordre({ n: 1, type: 'ecran', quoi: 'cout' })) as {
          valeur: { tours: unknown[] }
        }
      ).valeur.tours
    ).toHaveLength(1)
  )
  const c = (await hote.ordre({ n: 2, type: 'ecran', quoi: 'cout' })) as {
    valeur: { tours: { total_cost_usd: number }[]; debut: number; session: unknown }
  }
  expect(c.valeur.tours[0].total_cost_usd).toBe(0.25)
  expect(c.valeur.debut).toBeGreaterThan(0)
  expect(c.valeur.session).toEqual({ total_cost_usd: 0.5 })
  // Un nouveau Claude repart de zéro.
  await hote.ordre({ n: 3, type: 'nouvelle' })
  const d = (await hote.ordre({ n: 4, type: 'ecran', quoi: 'cout' })) as {
    valeur: { tours: unknown[] }
  }
  expect(d.valeur.tours).toEqual([])
})

test('écran sans Claude lancé', async () => {
  const mcp = [{ name: 'x', status: 'pending' }]
  const { hote, sdk, r } = monter({ rendus: { mcpServerStatus: mcp } })
  r().finir()
  await vi.waitFor(() => expect(hote.etat().erreur).toMatch(/arrêté/))
  const avant = sdk.requetes.length
  expect(await hote.ordre({ n: 1, type: 'ecran', quoi: 'mcp' })).toEqual({
    type: 'resultat',
    n: 1,
    ok: true,
    valeur: mcp
  })
  expect(sdk.requetes).toHaveLength(avant + 1)
})

test('ordre mcp : couper, rallumer, reconnecter', async () => {
  const { hote, r } = monter()
  expect((await hote.ordre({ n: 1, type: 'mcp', action: 'couper', serveur: 'x' })).ok).toBe(true)
  await hote.ordre({ n: 2, type: 'mcp', action: 'rallumer', serveur: 'x' })
  await hote.ordre({ n: 3, type: 'mcp', action: 'reconnecter', serveur: 'y' })
  expect(r().appels.filter((a) => a.quoi.endsWith('McpServer'))).toEqual([
    { quoi: 'toggleMcpServer', args: ['x', false] },
    { quoi: 'toggleMcpServer', args: ['x', true] },
    { quoi: 'reconnectMcpServer', args: ['y'] }
  ])
})

test('recharger : skills, plugins et styles', async () => {
  const { hote, r } = monter({
    rendus: {
      reloadSkills: { skills: [{ name: 'a' }, { name: 'b' }] },
      reloadPlugins: { plugins: [{ name: 'p' }], commands: [], agents: [], error_count: 0 }
    }
  })
  expect(await hote.ordre({ n: 1, type: 'recharger' })).toEqual({
    type: 'resultat',
    n: 1,
    ok: true,
    valeur: { skills: 2, plugins: 1 }
  })
  expect(r().appels.find((a) => a.quoi === 'reloadPlugins')?.args).toEqual([{ refuseIfBusy: true }])
  expect(r().appels.some((a) => a.quoi === 'reloadOutputStyles')).toBe(true)
})

test('recharger refusé pendant le travail', async () => {
  const { hote, r } = monter()
  await hote.ordre({ n: 1, type: 'envoyer', texte: 'un' })
  expect(await hote.ordre({ n: 2, type: 'recharger' })).toEqual({
    type: 'resultat',
    n: 2,
    ok: false,
    erreur: 'Claude travaille.'
  })
  expect(r().appels.some((a) => a.quoi.startsWith('reload'))).toBe(false)
})

test('réflexion : le défaut au lancement', () => {
  expect(monter().r().options.thinking).toEqual({ type: 'adaptive', display: 'summarized' })
  expect(monter().hote.etat().reflexion).toBe('resumee')
  const { r, hote } = monter({ reflexion: 'coupee' })
  expect(r().options.thinking).toEqual({ type: 'disabled' })
  expect(hote.etat().reflexion).toBe('coupee')
})

test('réflexion réglée pendant la session', async () => {
  const { hote, r } = monter()
  expect(
    (await hote.ordre({ n: 1, type: 'regler', quoi: 'reflexion', valeur: 'masquee' })).ok
  ).toBe(true)
  expect(hote.etat().reflexion).toBe('masquee')
  await hote.ordre({ n: 2, type: 'regler', quoi: 'reflexion', valeur: 'coupee' })
  expect(hote.etat().reflexion).toBe('coupee')
  expect(r().appels.filter((a) => a.quoi === 'setMaxThinkingTokens')).toEqual([
    { quoi: 'setMaxThinkingTokens', args: [null, 'omitted'] },
    { quoi: 'setMaxThinkingTokens', args: [0] }
  ])
  expect(
    await hote.ordre({ n: 3, type: 'regler', quoi: 'reflexion', valeur: 'beaucoup' })
  ).toMatchObject({ ok: false })
})

test('réflexion redonnée à la relance', async () => {
  const { hote, r } = monter()
  await hote.ordre({ n: 1, type: 'regler', quoi: 'reflexion', valeur: 'masquee' })
  await hote.ordre({ n: 2, type: 'nouvelle' })
  expect(r().options.thinking).toEqual({ type: 'adaptive', display: 'omitted' })
  await vi.waitFor(() =>
    expect(r().appels.filter((a) => a.quoi === 'setMaxThinkingTokens')).toEqual([
      { quoi: 'setMaxThinkingTokens', args: [null, 'omitted'] }
    ])
  )
  expect(hote.etat().reflexion).toBe('masquee')
  await hote.ordre({ n: 3, type: 'reprendre', session: 's-autre' })
  expect(r().options.thinking).toEqual({ type: 'adaptive', display: 'omitted' })
})

test('recharger refusé quand Claude a du travail de fond : rien de rechargé', async () => {
  const occupe = Object.assign(new Error('Session busy'), { errorCode: 'reload_plugins_busy' })
  const { hote, r } = monter({ leve: { reloadPlugins: occupe } })
  expect(await hote.ordre({ n: 1, type: 'recharger' })).toEqual({
    type: 'resultat',
    n: 1,
    ok: false,
    erreur: 'Claude travaille.'
  })
  expect(r().appels.some((a) => a.quoi === 'reloadSkills' || a.quoi === 'reloadOutputStyles')).toBe(
    false
  )
})

test('dialogue déjà annulé à son arrivée : aucune carte', async () => {
  const { hote, r } = monter()
  const d = r().dialogue('refusal_fallback_prompt', REFUS, true)
  expect(hote.etat().demande).toBeNull()
  expect(await d.reponse).toEqual({ behavior: 'cancelled' })
})

test('autorisation déjà annulée à son arrivée : aucune carte', async () => {
  const { hote, r } = monter()
  const c = new AbortController()
  c.abort()
  const p = (r().options.canUseTool as (o: string, e: object, x: object) => Promise<unknown>)(
    'Bash',
    { command: 'ls' },
    { signal: c.signal }
  )
  expect(hote.etat().demande).toBeNull()
  expect(await p).toMatchObject({ behavior: 'deny' })
})
