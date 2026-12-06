// Un faux Agent SDK : `query` lit la file d'entrée, rend les messages que le test programme,
// enregistre les ordres reçus, et appelle `canUseTool` quand le test le demande.
type Message = Record<string, unknown>
type Options = Record<string, unknown> & {
  canUseTool?: (
    outil: string,
    entree: Record<string, unknown>,
    o: { signal: AbortSignal; suggestions?: unknown[] }
  ) => Promise<unknown>
}

export type FausseRequete = {
  options: Options
  recus: Message[] // messages lus dans la file d'entrée
  appels: { quoi: string; args: unknown[] }[]
  fermee: boolean
  emettre(m: Message): void
  finir(): void
  echouer(e: Error): void // la lecture des messages lève
  demander(
    outil: string,
    entree: Record<string, unknown>,
    suggestions?: unknown[]
  ): Promise<unknown>
  // Un dialogue de Claude (`onUserDialog`) ; `annuler` : Claude le retire (signal `abort`).
  dialogue(
    genre: string,
    payload: Record<string, unknown>,
    dejaAnnule?: boolean
  ): {
    reponse: Promise<unknown>
    annuler(): void
  }
}

// Un Claude d'avance (`prewarm`) : le test décide de la réponse à la prise et de sa mort.
export type FausseReserve = {
  options: Options
  fermee: boolean
  prise: { options: Record<string, unknown> } | null
  requete: FausseRequete | null
  accepter(): void
  refuser(raison: string): void
  mourir(): void
}

export function fauxSdk(
  o: {
    lever?: Error
    // Ce que rend `rewindFiles` (aperçu ou vrai retour).
    rewind?: (message: string, options?: { dryRun?: boolean }) => unknown
    prewarmLeve?: Error
    // Ce que rendent les méthodes des écrans (`mcpServerStatus`, `supportedAgents`…).
    rendus?: Record<string, unknown>
    // Les méthodes qui lèvent (rejet de la promesse).
    leve?: Record<string, Error>
  } = {}
): {
  query: (p: { prompt: AsyncIterable<Message>; options: Options }) => unknown
  requetes: FausseRequete[]
  prewarm: (p: { options: Options }) => Promise<unknown>
  reserves: FausseReserve[]
} {
  const requetes: FausseRequete[] = []
  const reserves: FausseReserve[] = []
  const query = (p: { prompt: AsyncIterable<Message>; options: Options }): unknown => {
    const { r, objet } = fabriquer(p)
    requetes.push(r)
    return objet
  }
  const prewarm = async ({ options }: { options: Options }): Promise<unknown> => {
    if (o.prewarmLeve) throw o.prewarmLeve
    let accepter: () => void = () => {}
    let refuser: (e: Error) => void = () => {}
    let mourir: () => void = () => {}
    const claimed = new Promise<{ sessionId: string }>((ok, ko) => {
      accepter = () => ok({ sessionId: 's-prise' })
      refuser = ko
    })
    claimed.catch(() => {})
    const exited = new Promise<void>((ok) => (mourir = ok))
    const f: FausseReserve = {
      options,
      fermee: false,
      prise: null,
      requete: null,
      accepter: () => accepter(),
      refuser: (raison) => refuser(new Error(raison)),
      mourir: () => mourir()
    }
    reserves.push(f)
    return {
      claimed,
      exited,
      claim(p: { prompt: AsyncIterable<Message>; options: Record<string, unknown> }) {
        if (f.prise || f.fermee) throw new Error('déjà prise')
        f.prise = { options: p.options }
        const { r, objet } = fabriquer({ prompt: p.prompt, options })
        f.requete = r
        return objet
      },
      close() {
        f.fermee = true
        if (f.requete) f.requete.fermee = true
        refuser(new Error('spare_closed'))
        mourir()
      }
    }
  }
  const fabriquer = ({
    prompt,
    options
  }: {
    prompt: AsyncIterable<Message>
    options: Options
  }): { r: FausseRequete; objet: unknown } => {
    const sortie: Message[] = []
    let attente: ((v: IteratorResult<Message>) => void) | null = null
    let echec: ((e: Error) => void) | null = null
    let fini = false
    let erreur: Error | null = null
    const r: FausseRequete = {
      options,
      recus: [],
      appels: [],
      fermee: false,
      emettre(m) {
        if (attente) {
          const a = attente
          attente = null
          a({ value: m, done: false })
        } else sortie.push(m)
      },
      finir() {
        fini = true
        if (attente) attente({ value: undefined, done: true })
      },
      echouer(e) {
        fini = true
        erreur = e
        if (echec) echec(e)
      },
      demander(outil, entree, suggestions) {
        return options.canUseTool!(outil, entree, {
          signal: new AbortController().signal,
          suggestions
        })
      },
      dialogue(genre, payload, dejaAnnule = false) {
        const c = new AbortController()
        if (dejaAnnule) c.abort()
        const f = options.onUserDialog as (
          r: { dialogKind: string; payload: Record<string, unknown> },
          o: { signal: AbortSignal; requestId: string }
        ) => Promise<unknown>
        return {
          reponse: f({ dialogKind: genre, payload }, { signal: c.signal, requestId: 'r1' }),
          annuler: () => c.abort()
        }
      }
    }
    // Comme le vrai SDK : la file n'est lue qu'une fois le processus lancé.
    void (async () => {
      await new Promise((ok) => setTimeout(ok, 0))
      for await (const m of prompt) r.recus.push(m)
    })()
    const noter =
      (quoi: string, rendu?: unknown) =>
      async (...args: unknown[]): Promise<unknown> => {
        r.appels.push({ quoi, args })
        if (o.leve?.[quoi]) throw o.leve[quoi]
        return rendu
      }
    const objet = {
      [Symbol.asyncIterator]() {
        return this
      },
      next(): Promise<IteratorResult<Message>> {
        if (o.lever) return Promise.reject(o.lever)
        if (erreur) return Promise.reject(erreur)
        if (sortie.length) return Promise.resolve({ value: sortie.shift()!, done: false })
        if (fini) return Promise.resolve({ value: undefined, done: true })
        return new Promise((ok, ko) => {
          attente = ok
          echec = ko
        })
      },
      async return() {
        fini = true
        return { value: undefined, done: true }
      },
      close() {
        r.fermee = true
        fini = true
        if (attente) attente({ value: undefined, done: true })
        void echec
      },
      interrupt: noter('interrupt'),
      setModel: noter('setModel'),
      setPermissionMode: async (mode: string) => {
        r.appels.push({ quoi: 'setPermissionMode', args: [mode] })
        return { mode }
      },
      applyFlagSettings: noter('applyFlagSettings'),
      stopTask: noter('stopTask'),
      backgroundTasks: noter('backgroundTasks', true),
      rewindFiles: async (message: string, options?: { dryRun?: boolean }) => {
        r.appels.push({ quoi: 'rewindFiles', args: options ? [message, options] : [message] })
        return o.rewind ? o.rewind(message, options) : { canRewind: true, filesChanged: [] }
      },
      // Pas noté : demandé à chaque lancement.
      initializationResult: async () => ({
        account: { subscriptionType: 'Claude Max' },
        models: [{ value: 'default', resolvedModel: 'claude-opus-5-5' }]
      }),
      supportedCommands: noter('supportedCommands', [
        { name: 'compact', description: 'Résume', argumentHint: '' }
      ]),
      getContextUsage: noter('getContextUsage', { percentage: 62, totalTokens: 1, maxTokens: 2 }),
      usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET: noter(
        'usage',
        o.rendus?.usage ?? { rate_limits_available: false, rate_limits: null }
      ),
      mcpServerStatus: noter('mcpServerStatus', o.rendus?.mcpServerStatus ?? []),
      toggleMcpServer: noter('toggleMcpServer'),
      reconnectMcpServer: noter('reconnectMcpServer'),
      supportedAgents: noter('supportedAgents', o.rendus?.supportedAgents ?? []),
      accountInfo: noter('accountInfo', o.rendus?.accountInfo ?? { email: 'a@b.fr' }),
      reloadSkills: noter('reloadSkills', o.rendus?.reloadSkills ?? { skills: [] }),
      reloadPlugins: noter(
        'reloadPlugins',
        o.rendus?.reloadPlugins ?? {
          commands: [],
          agents: [],
          plugins: [],
          mcpServers: [],
          error_count: 0
        }
      ),
      reloadOutputStyles: noter(
        'reloadOutputStyles',
        o.rendus?.reloadOutputStyles ?? { available_output_styles: [] }
      ),
      setMaxThinkingTokens: noter('setMaxThinkingTokens')
    }
    return { r, objet }
  }
  return { query, requetes, prewarm, reserves }
}
