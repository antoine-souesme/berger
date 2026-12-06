import { expect, test, vi } from 'vitest'
import { creerHote, type QueryFn } from '../src/hote/hote'
import { rapport7501 } from '../src/shared/terminal-hote'
import type { EtatHote } from '../src/shared/hote'
import { fauxSdk } from './faux/sdk'

function monter(o: { compte?: string; reprendre?: string | null; lever?: Error } = {}) {
  const sdk = fauxSdk({ lever: o.lever })
  const ecrit: string[] = []
  const sorties: number[] = []
  const hote = creerHote({
    compte: o.compte ?? '/m/.claude-antoine',
    maison: '/m',
    dossier: '/m/dev/x',
    reprendre: o.reprendre ?? null,
    claude: '/m/.local/share/claude/versions/2.1.337',
    query: sdk.query as unknown as QueryFn,
    ecrire: (s) => ecrit.push(s),
    sortir: (code) => sorties.push(code),
    delaiSortie: 0
  })
  return { sdk, ecrit, sorties, hote, r: () => sdk.requetes[sdk.requetes.length - 1] }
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
  const { hote, r, ecrit } = monter()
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
  expect(ecrit.join('')).toContain(rapport7501('working'))
  expect(ecrit.join('')).toContain('Fini')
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
  const { hote, r, ecrit } = monter()
  const p = r().demander('Bash', { command: 'ls' })
  const d = hote.etat().demande
  expect(d?.genre).toBe('permission')
  expect(ecrit.join('')).toContain(rapport7501('blocked', 'permission'))
  expect(ecrit.join('')).toContain('Autorisation demandée : Bash')
  ecrit.length = 0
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
  expect(ecrit.join('')).toContain(rapport7501('idle'))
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

test('saisie gardée pendant une demande', async () => {
  const { hote, r } = monter()
  void r().demander('Bash', { command: 'ls' })
  hote.saisie({ type: 'texte', texte: '<hc from="t2">fini</hc>' })
  await new Promise((ok) => setTimeout(ok, 10))
  expect(r().recus).toHaveLength(0)
  const id = hote.etat().demande!.id
  await hote.ordre({ n: 1, type: 'repondre', id, reponse: { genre: 'permission', choix: 'oui' } })
  await vi.waitFor(() => expect(r().recus).toHaveLength(1))
  expect(texteDe(r().recus[0])).toBe('<hc from="t2">fini</hc>')
})

test('arrêt refuse la demande en attente', async () => {
  const { hote, r } = monter()
  const p = r().demander('Bash', { command: 'ls' })
  expect((await hote.ordre({ n: 1, type: 'arreter' })).ok).toBe(true)
  expect(await p).toEqual({ behavior: 'deny', message: 'Arrêté par Antoine.', interrupt: true })
  expect(r().appels.map((a) => a.quoi)).toContain('interrupt')
  expect(hote.etat().demande).toBeNull()
})

test('saisie arret interrompt', async () => {
  const { hote, r } = monter()
  hote.saisie({ type: 'arret' })
  await vi.waitFor(() => expect(r().appels.map((a) => a.quoi)).toContain('interrupt'))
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

test('quitter au repos ferme et sort', async () => {
  const { hote, r, sorties, ecrit } = monter()
  expect((await hote.ordre({ n: 1, type: 'quitter' })).ok).toBe(true)
  expect(r().fermee).toBe(true)
  await vi.waitFor(() => expect(sorties).toEqual([0]))
  expect(ecrit.join('')).toContain(rapport7501('clear'))
})

test('erreur de lancement', async () => {
  const { hote, ecrit, sorties } = monter({ lever: new Error('claude introuvable') })
  await vi.waitFor(() => expect(hote.etat().erreur).toBe('claude introuvable'))
  expect(ecrit.join('')).toContain('Erreur : claude introuvable')
  expect(ecrit.join('')).toContain(rapport7501('error', undefined, 'claude introuvable'))
  await vi.waitFor(() => expect(sorties).toEqual([1]))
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
    query: sdk.query as unknown as QueryFn,
    ecrire: () => {}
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
