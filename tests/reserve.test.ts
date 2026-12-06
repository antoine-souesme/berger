import { expect, test, vi } from 'vitest'
import { creerHote, type Prendre, type QueryFn, type Relais } from '../src/hote/hote'
import { creerReserve, type PrewarmFn } from '../src/main/reserve-claude'
import { fauxSdk } from './faux/sdk'

const COMPTE = '/m/.claude-antoine'

function monter(
  o: {
    claude?: () => string
    prewarmLeve?: Error
    maintenant?: () => number
    modifie?: (compte: string) => number
  } = {}
) {
  const sdk = fauxSdk({ prewarmLeve: o.prewarmLeve })
  const traces: string[] = []
  const reserve = creerReserve({
    prewarm: sdk.prewarm as unknown as PrewarmFn,
    claude: o.claude ?? (() => '/v/2.1.337'),
    maison: '/m',
    trace: (l) => traces.push(l),
    maintenant: o.maintenant,
    modifie: o.modifie ?? (() => 0)
  })
  const prete = async (n = 1): Promise<void> => {
    await vi.waitFor(() => expect(sdk.reserves).toHaveLength(n))
    await new Promise((ok) => setTimeout(ok, 0))
  }
  return { sdk, reserve, traces, prete }
}

const relaisVide = (): Relais => ({
  canUseTool: async () => ({ behavior: 'allow', updatedInput: {} }),
  hook: async () => ({ continue: true }),
  stderr: () => {},
  dialogue: async () => ({ behavior: 'cancelled' })
})
const claim = {
  prompt: (async function* () {
    yield* []
  })(),
  options: { cwd: '/m/x' }
}

test('prendre sans preparer : rien', () => {
  const { reserve, sdk } = monter()
  expect(reserve.prendre(COMPTE, claim, relaisVide())).toBeNull()
  // …mais la suivante est préparée.
  return vi.waitFor(() => expect(sdk.reserves).toHaveLength(1))
})

test('preparer : un Claude d’avance du compte, avec les options de l’hôte', async () => {
  const { reserve, sdk, prete } = monter()
  reserve.preparer(COMPTE)
  reserve.preparer(COMPTE) // un seul à la fois
  await prete()
  const o = sdk.reserves[0].options
  expect(o.pathToClaudeCodeExecutable).toBe('/v/2.1.337')
  expect((o.env as Record<string, string>).CLAUDE_CONFIG_DIR).toBe(COMPTE)
  expect(o.enableFileCheckpointing).toBe(true)
  expect(o.includePartialMessages).toBe(true)
  expect(o.cwd).toBeUndefined()
  expect(sdk.reserves).toHaveLength(1)
})

test('prendre : la prise, puis le suivant préparé', async () => {
  const { reserve, sdk, prete } = monter()
  expect(reserve.prete(COMPTE)).toBe(false)
  reserve.preparer(COMPTE)
  await prete()
  expect(reserve.prete(COMPTE)).toBe(true)
  const p = reserve.prendre(COMPTE, claim, relaisVide())
  expect(p).not.toBeNull()
  expect(sdk.reserves[0].prise?.options).toEqual({ cwd: '/m/x' })
  await prete(2)
  expect(reserve.prendre('/m/.claude', claim, relaisVide())).toBeNull()
})

test('les fonctions figées renvoient vers le relais de la prise', async () => {
  const { reserve, sdk, prete } = monter()
  reserve.preparer(COMPTE)
  await prete()
  const vus: string[] = []
  const relais: Relais = {
    canUseTool: async (outil) => {
      vus.push(`outil ${outil}`)
      return { behavior: 'allow', updatedInput: {} }
    },
    hook: async () => {
      vus.push('hook')
      return { continue: true }
    },
    stderr: (d) => void vus.push(`stderr ${d}`),
    dialogue: async (r) => {
      vus.push(`dialogue ${r.dialogKind}`)
      return { behavior: 'completed', result: 'retry_fallback' }
    }
  }
  // Avant la prise, un dialogue est annulé.
  const avant = sdk.reserves[0].options as { onUserDialog: Relais['dialogue'] }
  expect(
    await avant.onUserDialog(
      { dialogKind: 'x', payload: {} },
      {
        signal: new AbortController().signal,
        requestId: 'r'
      }
    )
  ).toEqual({ behavior: 'cancelled' })
  reserve.prendre(COMPTE, claim, relais)
  const o = sdk.reserves[0].options as {
    canUseTool: Relais['canUseTool']
    hooks: Record<string, { hooks: Relais['hook'][] }[]>
    stderr: (d: string) => void
    onUserDialog: Relais['dialogue']
    supportedDialogKinds: string[]
  }
  expect(o.supportedDialogKinds).toEqual(['refusal_fallback_prompt'])
  await o.canUseTool('Bash', {}, { signal: new AbortController().signal } as never)
  await o.hooks.PreToolUse[0].hooks[0]({} as never, undefined, {
    signal: new AbortController().signal
  })
  o.stderr('oups')
  await o.onUserDialog(
    { dialogKind: 'refusal_fallback_prompt', payload: {} },
    { signal: new AbortController().signal, requestId: 'r' }
  )
  expect(vus).toEqual(['outil Bash', 'hook', 'stderr oups', 'dialogue refusal_fallback_prompt'])
})

test('ancienne version : refait', async () => {
  let v = '/v/2.1.337'
  const { reserve, sdk, prete } = monter({ claude: () => v })
  reserve.preparer(COMPTE)
  await prete()
  v = '/v/2.1.338'
  expect(reserve.prendre(COMPTE, claim, relaisVide())).toBeNull()
  expect(sdk.reserves[0].fermee).toBe(true)
  await prete(2)
  expect(sdk.reserves[1].options.pathToClaudeCodeExecutable).toBe('/v/2.1.338')
})

test('réserve morte avant la prise : rien de prêt, refaite au besoin', async () => {
  const { reserve, sdk, prete } = monter()
  reserve.preparer(COMPTE)
  await prete()
  sdk.reserves[0].mourir()
  await new Promise((ok) => setTimeout(ok, 0))
  expect(reserve.prendre(COMPTE, claim, relaisVide())).toBeNull()
  await prete(2)
})

test('prewarm qui lève : rien, et plus d’essai après trois échecs', async () => {
  const { reserve, sdk, traces } = monter({ prewarmLeve: new Error('trop vieux') })
  for (let i = 0; i < 5; i++) {
    reserve.preparer(COMPTE)
    await new Promise((ok) => setTimeout(ok, 0))
  }
  expect(reserve.prendre(COMPTE, claim, relaisVide())).toBeNull()
  expect(sdk.reserves).toHaveLength(0)
  expect(traces.filter((t) => t.includes('trop vieux'))).toHaveLength(3)
})

test('fermer : tous les Claude d’avance s’arrêtent', async () => {
  const { reserve, sdk, prete } = monter()
  reserve.preparer(COMPTE)
  reserve.preparer('/m/.claude')
  await prete(2)
  await reserve.fermer()
  expect(sdk.reserves.every((r) => r.fermee)).toBe(true)
  reserve.preparer(COMPTE)
  await new Promise((ok) => setTimeout(ok, 0))
  expect(sdk.reserves).toHaveLength(2)
})

// L'hôte avec la réserve.
function hoteAvecReserve(reprendre: string | null = null) {
  const sdk = fauxSdk()
  const reserve = creerReserve({
    prewarm: sdk.prewarm as unknown as PrewarmFn,
    claude: () => '/v/2.1.337',
    maison: '/m'
  })
  reserve.preparer(COMPTE)
  const prendre: Prendre = (c, r) => reserve.prendre(COMPTE, c, r)
  const lancer = () =>
    creerHote({
      compte: COMPTE,
      maison: '/m',
      dossier: '/m/dev/x',
      reprendre,
      claude: '/v/2.1.337',
      query: sdk.query as unknown as QueryFn,
      prendre
    })
  return { sdk, lancer }
}

test('panneau neuf : la prise, aucune requête par query', async () => {
  const { sdk, lancer } = hoteAvecReserve()
  await vi.waitFor(() => expect(sdk.reserves).toHaveLength(1))
  await new Promise((ok) => setTimeout(ok, 0))
  const hote = lancer()
  expect(sdk.requetes).toHaveLength(0)
  expect(sdk.reserves[0].prise?.options).toEqual({ cwd: '/m/dev/x' })
  sdk.reserves[0].accepter()
  await hote.ordre({ n: 1, type: 'envoyer', texte: 'un' })
  await vi.waitFor(() => expect(sdk.reserves[0].requete!.recus).toHaveLength(1))
  expect(sdk.requetes).toHaveLength(0)
})

test('reprise : toujours query', async () => {
  const { sdk, lancer } = hoteAvecReserve('s-1')
  await vi.waitFor(() => expect(sdk.reserves).toHaveLength(1))
  await new Promise((ok) => setTimeout(ok, 0))
  lancer()
  expect(sdk.requetes).toHaveLength(1)
  expect(sdk.requetes[0].options.resume).toBe('s-1')
  expect(sdk.reserves[0].prise).toBeNull()
})

test('réserve morte : lancement habituel, sans message perdu', async () => {
  const { sdk, lancer } = hoteAvecReserve()
  await vi.waitFor(() => expect(sdk.reserves).toHaveLength(1))
  await new Promise((ok) => setTimeout(ok, 0))
  const hote = lancer()
  await hote.ordre({ n: 1, type: 'envoyer', texte: 'un' })
  await vi.waitFor(() => expect(sdk.reserves[0].requete!.recus).toHaveLength(1))
  sdk.reserves[0].requete!.emettre({
    type: 'result',
    subtype: 'error_during_execution',
    is_error: true,
    errors: ['not_claimed: spare_exited']
  })
  sdk.reserves[0].refuser('spare_exited')
  sdk.reserves[0].requete!.finir()
  await vi.waitFor(() => expect(sdk.requetes).toHaveLength(1))
  expect(sdk.requetes[0].options.cwd).toBe('/m/dev/x')
  await vi.waitFor(() => expect(sdk.requetes[0].recus).toHaveLength(1))
  expect((sdk.requetes[0].recus[0].message as { content: string }).content).toBe('un')
  await hote.ordre({ n: 2, type: 'envoyer', texte: 'deux' })
  await vi.waitFor(() => expect(sdk.requetes[0].recus).toHaveLength(2))
  expect(hote.etat().erreur).toBeNull()
  expect(hote.etat().travaille).toBe(true)
})

test('option_not_applied : pas de relance, le modèle redonné', async () => {
  const { sdk, lancer } = hoteAvecReserve()
  await vi.waitFor(() => expect(sdk.reserves).toHaveLength(1))
  await new Promise((ok) => setTimeout(ok, 0))
  const hote = lancer()
  await hote.ordre({ n: 1, type: 'regler', quoi: 'modele', valeur: 'haiku' })
  sdk.reserves[0].refuser('option_not_applied: model')
  await new Promise((ok) => setTimeout(ok, 10))
  expect(sdk.requetes).toHaveLength(0)
  expect(sdk.reserves[0].requete!.appels.filter((a) => a.quoi === 'setModel')).toEqual([
    { quoi: 'setModel', args: ['haiku'] },
    { quoi: 'setModel', args: ['haiku'] }
  ])
})

test('prise refusée pendant que Claude attend la file : aucun message volé', async () => {
  const { sdk, lancer } = hoteAvecReserve()
  await vi.waitFor(() => expect(sdk.reserves).toHaveLength(1))
  await new Promise((ok) => setTimeout(ok, 0))
  const hote = lancer()
  await hote.ordre({ n: 1, type: 'envoyer', texte: 'un' })
  await vi.waitFor(() => expect(sdk.reserves[0].requete!.recus).toHaveLength(1))
  // La lecture du Claude d'avance attend le message suivant quand la prise est refusée.
  sdk.reserves[0].refuser('project_settings_not_claimable')
  await vi.waitFor(() => expect(sdk.requetes).toHaveLength(1))
  await hote.ordre({ n: 2, type: 'envoyer', texte: 'deux' })
  await vi.waitFor(() => expect(sdk.requetes[0].recus).toHaveLength(2))
  expect(sdk.requetes[0].recus.map((m) => (m.message as { content: string }).content)).toEqual([
    'un',
    'deux'
  ])
  expect(sdk.reserves[0].requete!.recus).toHaveLength(1)
})

test('réglages du compte changés depuis : refait', async () => {
  let modifie = 0
  const { reserve, sdk, prete } = monter({ maintenant: () => 1000, modifie: () => modifie })
  reserve.preparer(COMPTE)
  await prete()
  modifie = 2000
  expect(reserve.prendre(COMPTE, claim, relaisVide())).toBeNull()
  expect(sdk.reserves[0].fermee).toBe(true)
  await prete(2)
})

test('trop vieux : refait', async () => {
  let t = 0
  const { reserve, sdk, prete } = monter({ maintenant: () => t })
  reserve.preparer(COMPTE)
  await prete()
  t = 16 * 60_000
  expect(reserve.prendre(COMPTE, claim, relaisVide())).toBeNull()
  expect(sdk.reserves[0].fermee).toBe(true)
  await prete(2)
})

test('vieillit sans être pris : remplacé de lui-même', async () => {
  vi.useFakeTimers()
  try {
    const { reserve, sdk } = monter()
    reserve.preparer(COMPTE)
    await vi.advanceTimersByTimeAsync(10)
    expect(sdk.reserves).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(15 * 60_000)
    expect(sdk.reserves[0].fermee).toBe(true)
    expect(sdk.reserves).toHaveLength(2)
  } finally {
    vi.useRealTimers()
  }
})
