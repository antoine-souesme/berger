// L'hôte : lance Claude Code par l'Agent SDK, garde son état, répond aux ordres de Berger.
// Sans entrée ni sortie propres : le processus principal de Berger en garde un par
// panneau d'agent (`src/main/agents-panneau.ts`) et l'appelle directement.
import type {
  CanUseTool,
  ClaimOptions,
  HookCallback,
  OnUserDialog,
  Options,
  PermissionMode,
  PermissionResult,
  Query,
  SDKMessage,
  SDKUserMessage
} from '@anthropic-ai/claude-agent-sdk'
import { demandeDe, resultatDe } from '../shared/demandes'
import { carteRefus, thinkingDe, type Tour } from '../shared/ecrans-agent'
import { DIRECT_VIDE, appliquerDirect, type Direct } from '../shared/direct'
import { versionDuLien } from '../shared/maj-claude'
import { REFUS_COUPURE, estRefusCoupure } from '../shared/retour'
import { effortDesReglages, effortDuHook, modeleDeDepart } from '../shared/reglages-claude'
import {
  MODES_HOTE,
  REFLEXIONS,
  type Demande,
  type EtatHote,
  type ImageEnvoyee,
  type JaugeHote,
  type Nouvelle,
  type Ordre,
  type Reflexion,
  type Reponse
} from '../shared/hote'

export type QueryFn = typeof import('@anthropic-ai/claude-agent-sdk').query
export type OptionsHote = {
  compte: string
  maison: string
  dossier: string
  reprendre: string | null
  claude: string | (() => string) // chemin de l'exécutable, relu à chaque lancement (mise à jour)
  query: QueryFn // le vrai, ou un faux en test
  // Après `quitter`, ou quand Claude ne se lance pas (l'erreur est déjà dans l'état).
  fini?: () => void
  trace?: (ligne: string) => void // messages du SDK, pour comprendre un état inattendu
  // Les réglages de Claude Code, du plus fort au plus faible (local, projet, utilisateur) :
  // l'effort de départ, que le SDK ne donne pas.
  reglages?: () => Promise<unknown[]>
  // Un Claude d'avance (`src/main/reserve-claude.ts`), pris par un panneau neuf : null si
  // rien n'est prêt. Jamais pour une reprise (le SDK ne la permet pas).
  prendre?: Prendre
  // L'affichage de la réflexion au lancement (réglages de Berger), tant qu'Antoine n'en a
  // pas choisi un autre dans le panneau.
  reflexion?: Reflexion
}

// Ce vers quoi renvoient les fonctions qu'un Claude d'avance a reçues à son lancement
// (`prewarm()` les fige) : celles de l'hôte qui l'a pris.
export type Relais = {
  canUseTool: CanUseTool
  hook: HookCallback // l'effort appliqué au tour (PreToolUse et Stop)
  stderr: (d: string) => void
  dialogue: OnUserDialog // le dialogue « le modèle refuse »
}
export type Prise = { requete: Query; claimed: Promise<unknown> }
export type Prendre = (
  claim: { prompt: AsyncIterable<SDKUserMessage>; options: ClaimOptions },
  relais: Relais
) => Prise | null

// L'environnement de Claude pour ce compte, le même pour un lancement et un Claude d'avance.
export function envClaude(compte: string, maison: string): Record<string, string | undefined> {
  const e: Record<string, string | undefined> = { ...process.env }
  delete e.ELECTRON_RUN_AS_NODE // sinon les applications Electron lancées par Claude démarrent en Node
  // Lancé par le SDK, Claude Code n'allume pas ses outils d'artifacts (publication de
  // pages), qu'il a d'office dans un terminal (vérifié avec la 2.1.337).
  e.CLAUDE_CODE_ARTIFACT ??= '1'
  if (compte === `${maison}/.claude`) delete e.CLAUDE_CONFIG_DIR
  else e.CLAUDE_CONFIG_DIR = compte
  return e
}

// Les options qui ne dépendent pas de la session : celles qu'un Claude d'avance fige.
export function optionsDeBase(o: {
  claude: string
  compte: string
  maison: string
  relais: Relais
}): Options {
  return {
    pathToClaudeCodeExecutable: o.claude,
    settingSources: ['user', 'project', 'local'],
    env: envClaude(o.compte, o.maison),
    canUseTool: o.relais.canUseTool,
    // Le seul dialogue que le SDK connaît : la vue le montre comme une carte.
    onUserDialog: o.relais.dialogue,
    supportedDialogKinds: ['refusal_fallback_prompt'],
    includePartialMessages: true,
    agentProgressSummaries: true,
    promptSuggestions: true,
    enableFileCheckpointing: true, // retour en arrière des fichiers (`rewindFiles`)
    hooks: {
      PreToolUse: [{ hooks: [o.relais.hook] }],
      Stop: [{ hooks: [o.relais.hook] }]
    },
    stderr: o.relais.stderr
  }
}

export type Hote = {
  etat(): EtatHote
  ordre(o: Ordre): Promise<Nouvelle>
  surEtat(f: (e: EtatHote) => void): () => void
  // Ce que Claude n'annonce qu'en direct (`src/shared/direct.ts`), à part de l'état :
  // envoyé au plus toutes les 100 ms, toujours le dernier, rien s'il n'a pas changé.
  direct(): Direct
  surDirect(f: (d: Direct) => void): () => void
  fermer(): Promise<void>
}

const DIRECT_TOUS_LES = 100

const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max']
const USAGE_TOUS_LES = 5 * 60_000

// Une demande en attente de réponse (autorisation, question, plan ou dialogue de refus).
type Attente = {
  demande: Demande
  repondre: (r: Reponse) => void // lève si la réponse ne va pas avec la demande
  annuler: (message: string, interrupt: boolean) => void
}

// La file d'entrée de Claude : on y pousse les messages, la requête les lit. Un nouveau
// lecteur prend la place du précédent, qui s'arrête (Claude d'avance refusé : le
// lancement habituel reprend la même file, avec les messages remis en tête).
function fileEntree(): AsyncIterable<SDKUserMessage> & {
  pousser(m: SDKUserMessage): void
  remettre(m: SDKUserMessage[]): void
  revoquer(): void
  fermer(): void
} {
  const tampon: SDKUserMessage[] = []
  let reveil: (() => void) | null = null
  let close = false
  let lecteur = 0
  const reveiller = (): void => {
    const r = reveil
    reveil = null
    r?.()
  }
  return {
    pousser(m) {
      tampon.push(m)
      reveiller()
    },
    remettre(m) {
      tampon.unshift(...m)
      reveiller()
    },
    // Le lecteur en cours s'arrête tout de suite : il ne prend plus rien, même réveillé
    // avant que le suivant ne commence à lire.
    revoquer() {
      lecteur++
      reveiller()
    },
    fermer() {
      close = true
      reveiller()
    },
    [Symbol.asyncIterator]() {
      const moi = ++lecteur
      reveiller()
      return {
        async next(): Promise<IteratorResult<SDKUserMessage>> {
          for (;;) {
            if (moi !== lecteur || (close && !tampon.length))
              return { value: undefined, done: true }
            if (tampon.length) return { value: tampon.shift()!, done: false }
            await new Promise<void>((ok) => (reveil = ok))
          }
        },
        async return(): Promise<IteratorResult<SDKUserMessage>> {
          return { value: undefined, done: true }
        }
      }
    }
  }
}

// Les messages lus par un Claude d'avance, gardés pour être remis s'il refuse la prise.
function lectureNotee(
  file: AsyncIterable<SDKUserMessage>,
  lus: SDKUserMessage[]
): AsyncIterable<SDKUserMessage> {
  return {
    [Symbol.asyncIterator]() {
      const it = file[Symbol.asyncIterator]()
      return {
        async next() {
          const r = await it.next()
          if (!r.done) lus.push(r.value)
          return r
        },
        async return() {
          return { value: undefined, done: true }
        }
      }
    }
  }
}

// Une limite d'usage : la part utilisée (0..1 ou 0..100) et la remise (secondes ou ms).
function jauge(utilisation: number | undefined, remise: number | undefined): JaugeHote | null {
  if (typeof utilisation !== 'number' || !Number.isFinite(utilisation)) return null
  const pct = Math.round(utilisation <= 1 ? utilisation * 100 : utilisation)
  const r =
    typeof remise === 'number' && remise > 0 ? (remise < 1e12 ? remise * 1000 : remise) : null
  return { pct, remise: r }
}

const message = (e: unknown): string =>
  (e instanceof Error ? e.message : String(e)).trim() || 'Erreur inconnue.'

export function creerHote(o: OptionsHote): Hote {
  const etat: EtatHote = {
    session: o.reprendre,
    compte: o.compte,
    dossier: o.dossier,
    travaille: false,
    demande: null,
    mode: null,
    modele: null,
    effort: null,
    contexte: null,
    cinqHeures: null,
    semaine: null,
    suggestion: null,
    erreur: null,
    version: null,
    debut: null,
    abonnement: null,
    coupe: null,
    reflexion: o.reflexion ?? 'resumee'
  }
  const ecouteurs = new Set<(e: EtatHote) => void>()
  const ecouteursDirect = new Set<(d: Direct) => void>()
  let direct: Direct = DIRECT_VIDE
  let directEnvoye: Direct = DIRECT_VIDE
  let minuterieDirect: ReturnType<typeof setTimeout> | null = null
  const attentes: Attente[] = []
  const repondus = new Set<string>()
  let q: Query | null = null
  let file: ReturnType<typeof fileEntree> | null = null
  let generation = 0
  let lance = false // Claude a déjà répondu au moins une fois (init)
  let etatsVus = false // Claude annonce lui-même au travail / au repos
  let dernierUsage = 0
  let numero = 0
  let stderr = ''
  let ferme = false
  // Ce qu'Antoine a choisi pour la session : redonné à chaque Claude relancé
  // (`/restart`, `/clear`, `/resume`), sinon il reprendrait les réglages par défaut.
  const choisis: {
    modele?: string
    mode?: PermissionMode
    effort?: string
    reflexion?: Reflexion
  } = {}
  const reflexion = (): Reflexion => choisis.reflexion ?? o.reflexion ?? 'resumee'
  // Les messages `result` depuis le lancement de ce Claude (écran `/cost`).
  let tours: Tour[] = []
  let duTerminal = new Set<string>() // commandes qui n'ont de sens que dans l'interface de Claude Code
  // Une conversation coupée (retour en arrière) : si Claude refuse la coupure, on rouvre
  // celle-ci, entière (génération de la requête coupée, session d'avant).
  let coupure: { g: number; session: string } | null = null
  // La coupure tant que Claude n'a pas annoncé la copie : une relance la refait.
  let aCouper: { session: string; point: string } | null = null

  const copie = (): EtatHote => structuredClone(etat)
  function diffuser(): void {
    etat.demande = attentes[0]?.demande ?? null
    for (const f of ecouteurs) f(copie())
  }

  function envoyerDirect(): void {
    minuterieDirect = null
    if (direct === directEnvoye) return
    directEnvoye = direct
    for (const f of ecouteursDirect) f(direct)
  }
  function changerDirect(d: Direct): void {
    if (d === direct) return
    direct = d
    minuterieDirect ??= setTimeout(envoyerDirect, DIRECT_TOUS_LES)
  }

  // Claude retire sa demande (signal `abort`) : la carte disparaît, sans réponse de plus.
  // Déjà retirée à son arrivée : elle n'est jamais montrée. Vrai si elle est retirée.
  function suivreAbandon(a: Attente, signal: AbortSignal | undefined): boolean {
    if (signal?.aborted) {
      repondus.add(a.demande.id)
      a.annuler('Annulé.', false)
      return true
    }
    signal?.addEventListener('abort', () => {
      const i = attentes.indexOf(a)
      if (i < 0) return
      attentes.splice(i, 1)
      repondus.add(a.demande.id)
      a.annuler('Annulé.', false)
      apresReponse()
    })
    return false
  }

  const canUseTool: CanUseTool = (outil, entree, { signal, suggestions }) =>
    new Promise<PermissionResult>((resoudre) => {
      const demande = demandeDe(`d${++numero}`, outil, entree, suggestions)
      const a: Attente = {
        demande,
        repondre: (r) => resoudre(resultatDe(demande, r, entree, suggestions) as PermissionResult),
        annuler: (message, interrupt) =>
          resoudre({ behavior: 'deny', message, ...(interrupt ? { interrupt: true } : {}) })
      }
      if (suivreAbandon(a, signal)) return
      attentes.push(a)
      diffuser()
    })

  // Le modèle a refusé la demande : Claude propose de réessayer avec un autre. Un dialogue
  // d'un autre genre est annulé sans rien montrer (le SDK l'exige).
  const dialogue: OnUserDialog = (requete, { signal }) => {
    const carte =
      requete.dialogKind === 'refusal_fallback_prompt' ? carteRefus(requete.payload) : null
    if (!carte) return Promise.resolve({ behavior: 'cancelled' })
    // Les réponses en cours que Claude retire quittent le direct.
    const retires = requete.payload['retractedMessageUuids']
    if (Array.isArray(retires) && retires.length && direct.texte)
      changerDirect({ ...direct, texte: null })
    return new Promise((resoudre) => {
      let fait = false
      const finir = (
        r: { behavior: 'completed'; result: unknown } | { behavior: 'cancelled' }
      ): void => {
        if (fait) return
        fait = true
        resoudre(r)
      }
      const a: Attente = {
        demande: { id: `d${++numero}`, genre: 'refus', ...carte },
        repondre: (r) => {
          if (r.genre !== 'refus') throw new Error('Réponse qui ne correspond pas à la demande.')
          finir({ behavior: 'completed', result: r.choix })
        },
        annuler: () => finir({ behavior: 'cancelled' })
      }
      if (suivreAbandon(a, signal)) return
      attentes.push(a)
      diffuser()
    })
  }

  function apresReponse(): void {
    diffuser()
  }

  // `prise` : un Claude d'avance dont la prise n'est pas encore répondue ; s'il la refuse,
  // sa fin ne compte pas (le lancement habituel a pris le relais).
  async function lire(g: number, requete: Query, prise?: Promise<unknown>): Promise<void> {
    try {
      for await (const m of requete) {
        if (g !== generation) return
        await traiter(m, requete)
      }
      await prise
      if (g !== generation || ferme) return
      // Claude s'est arrêté seul : la conversation se reprendra au prochain message.
      q = null
      file = null
      changerDirect(DIRECT_VIDE)
      etat.travaille = false
      etat.erreur = 'Claude s’est arrêté.' + (stderr ? ` ${stderr}` : '')
      diffuser()
    } catch (e) {
      await prise
      if (g !== generation || ferme) return
      if (refusDeCoupure(g, message(e))) return
      q = null
      file = null
      changerDirect(DIRECT_VIDE)
      etat.travaille = false
      etat.erreur = message(e) + (stderr && !message(e).includes(stderr) ? ` (${stderr})` : '')
      diffuser()
      if (!lance) o.fini?.()
    }
  }

  // Claude refuse le point de coupure : la conversation d'avant est rouverte, entière,
  // sans nouvel essai de la même coupure.
  function refusDeCoupure(g: number, texte: string): boolean {
    if (!coupure || coupure.g !== g || !estRefusCoupure(texte)) return false
    const session = coupure.session
    coupure = null
    aCouper = null
    o.trace?.(`rewind refused, resuming ${session}`)
    fermerRequete()
    ouvrir(session)
    etat.erreur = REFUS_COUPURE
    diffuser()
    return true
  }

  async function traiter(m: SDKMessage, requete: Query): Promise<void> {
    changerDirect(appliquerDirect(direct, m, Date.now()))
    if (m.type === 'stream_event') return
    o.trace?.(
      `${m.type}${'subtype' in m ? ' ' + m.subtype : ''}${'state' in m ? ' ' + String(m.state) : ''}`
    )
    switch (m.type) {
      case 'system':
        if (m.subtype === 'init') {
          lance = true
          etat.session = m.session_id
          // La copie coupée existe : c'est elle que Claude continue.
          aCouper = null
          etat.coupe = null
          etat.modele = m.model
          etat.version = m.claude_code_version ?? etat.version
          duTerminal = new Set(m.terminal_slash_commands ?? [])
          if (MODES_HOTE.includes(m.permissionMode as never))
            etat.mode = m.permissionMode as EtatHote['mode']
          const effort = (m as { effort?: string | null }).effort
          if (effort) etat.effort = effort
          else if (!choisis.effort) void effortDeDepart(generation, m.model)
          etat.erreur = null
          diffuser()
        } else if (m.subtype === 'session_state_changed') {
          etatsVus = true
          if (m.state === 'running' && !etat.travaille) {
            etat.travaille = true
            diffuser()
          } else if (m.state === 'idle' && etat.travaille) {
            etat.travaille = false
            diffuser()
          }
        } else if (
          m.subtype === 'status' &&
          m.permissionMode &&
          MODES_HOTE.includes(m.permissionMode as never)
        ) {
          etat.mode = m.permissionMode as EtatHote['mode']
          if (choisis.mode) choisis.mode = m.permissionMode
          diffuser()
        }
        return
      case 'result': {
        // La réponse d'un Claude d'avance qui refuse la prise : le lancement habituel suit.
        if (
          m.is_error &&
          [m.subtype === 'success' ? m.result : '', ...(m.subtype !== 'success' ? m.errors : [])]
            .join(' ')
            .includes('not_claimed')
        )
          return
        if (
          m.is_error &&
          m.subtype !== 'success' &&
          refusDeCoupure(generation, (m.errors ?? []).join(' '))
        )
          return
        tours.push({
          total_cost_usd: m.total_cost_usd,
          usage: m.usage,
          modelUsage: m.modelUsage
        })
        if (!etatsVus) etat.travaille = false
        if (m.is_error && m.subtype === 'success' && m.result) etat.erreur = m.result
        diffuser()
        await releverContexte(requete)
        return
      }
      case 'rate_limit_event': {
        const i = m.rate_limit_info
        const j = jauge(i.utilization, i.resetsAt)
        if (!j) return
        if (i.rateLimitType === 'five_hour') etat.cinqHeures = j
        else if (i.rateLimitType === 'seven_day') etat.semaine = j
        else return
        diffuser()
        return
      }
      case 'prompt_suggestion':
        etat.suggestion = m.suggestion
        diffuser()
        return
    }
  }

  async function releverContexte(requete: Query): Promise<void> {
    try {
      const c = await requete.getContextUsage({ detail: 'summary' })
      if (typeof c?.percentage === 'number')
        etat.contexte = { pct: Math.round(c.percentage), remise: null }
    } catch {
      // le contexte reste tel quel
    }
    if (Date.now() - dernierUsage > USAGE_TOUS_LES) {
      dernierUsage = Date.now()
      try {
        const u = await requete.usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET({
          skipBehaviors: true
        })
        const l = u?.rate_limits
        const remise = (s: string | null | undefined): number | undefined =>
          s ? Date.parse(s) || undefined : undefined
        if (l?.five_hour)
          etat.cinqHeures =
            jauge(l.five_hour.utilization ?? undefined, remise(l.five_hour.resets_at)) ??
            etat.cinqHeures
        if (l?.seven_day)
          etat.semaine =
            jauge(l.seven_day.utilization ?? undefined, remise(l.seven_day.resets_at)) ??
            etat.semaine
      } catch {
        // pas de limites : les jauges restent absentes
      }
    }
    diffuser()
  }

  // Le relais de cet hôte : ce que reçoit Claude, lancé ici ou d'avance.
  const relais: Relais = {
    canUseTool: (...a) => canUseTool(...a),
    hook: (entree) => hookEffort(entree),
    dialogue: (...a) => dialogue(...a),
    stderr: (d) => {
      const l = d.trim().split('\n').pop()?.trim()
      if (l) stderr = l.slice(0, 300)
    }
  }

  // `coupe` : la conversation `reprendre` est copiée et coupée après cette entrée du journal.
  function ouvrir(reprendre: string | null, coupe?: string): void {
    if (reprendre && coupe) aCouper = { session: reprendre, point: coupe }
    else if (aCouper && aCouper.session === reprendre) coupe = aCouper.point
    else aCouper = null
    file = fileEntree()
    stderr = ''
    etat.session = reprendre
    etat.travaille = false
    etat.erreur = null
    etat.suggestion = null
    etat.contexte = null
    etatsVus = false
    changerDirect(DIRECT_VIDE)
    lancer(reprendre, coupe, !reprendre)
  }

  // Lance Claude sur la file courante : un Claude d'avance s'il y en a un (panneau neuf),
  // sinon par `query`.
  function lancer(reprendre: string | null, coupe: string | undefined, avance: boolean): void {
    const g = ++generation
    coupure = coupe && reprendre ? { g, session: reprendre } : null
    etat.coupe = coupure ? coupe! : null
    etat.debut = Date.now()
    etat.reflexion = reflexion()
    tours = []
    const claude = typeof o.claude === 'function' ? o.claude() : o.claude
    etat.version = versionDuLien(claude) ?? etat.version
    const entree = file!
    if (avance && o.prendre) {
      const lus: SDKUserMessage[] = []
      const options: ClaimOptions = { cwd: o.dossier }
      if (choisis.modele) options.model = choisis.modele
      if (choisis.mode) options.permissionMode = choisis.mode
      let prise: Prise | null = null
      try {
        prise = o.prendre({ prompt: lectureNotee(entree, lus), options }, relais)
      } catch (e) {
        o.trace?.(`spare not taken: ${message(e)}`)
      }
      if (prise) {
        const requete = prise.requete
        q = requete
        o.trace?.('spare taken')
        const repondue = prise.claimed.then(
          () => o.trace?.('spare claimed'),
          (e) => {
            const raison = message(e)
            // Claude tourne déjà, sans le modèle demandé : il est redonné.
            if (raison.startsWith('option_not_applied')) {
              o.trace?.(`spare claimed without an option: ${raison}`)
              void redonner(requete)
              return
            }
            o.trace?.(`spare refused, usual start: ${raison}`)
            if (g !== generation || ferme || file !== entree) return
            try {
              requete.close()
            } catch {
              // déjà fermée
            }
            entree.revoquer()
            entree.remettre(lus)
            lancer(null, undefined, false)
          }
        )
        // Le Claude d'avance a été lancé sans réflexion choisie : elle lui est donnée.
        void redonner(requete, true)
        void infosDeDepart(g, requete)
        void lire(g, requete, repondue)
        return
      }
    }
    const options: Options = {
      ...optionsDeBase({ claude, compte: o.compte, maison: o.maison, relais }),
      cwd: o.dossier,
      thinking: thinkingDe(reflexion())
    }
    if (reprendre) options.resume = reprendre
    if (coupure) {
      options.resumeSessionAt = coupe
      options.forkSession = true
    }
    try {
      q = o.query({ prompt: entree, options })
      void redonner(q)
      void infosDeDepart(g, q)
    } catch (e) {
      q = null
      etat.erreur = message(e)
      diffuser()
      if (!lance) o.fini?.()
      return
    }
    void lire(g, q)
  }

  const lireReglages = (): Promise<unknown[]> =>
    (o.reglages?.() ?? Promise.resolve([])).catch(() => [])

  // Dès le lancement, avant tout message (Claude ne dit le reste qu'au premier) :
  // l'abonnement, le modèle et l'effort de départ, pour l'en-tête et les sélecteurs.
  async function infosDeDepart(g: number, requete: Query): Promise<void> {
    try {
      const r = await requete.initializationResult()
      if (g !== generation) return
      etat.abonnement = r.account?.subscriptionType ?? null
      const modele = modeleDeDepart(
        process.env['ANTHROPIC_MODEL'],
        await lireReglages(),
        r.models ?? []
      )
      if (g !== generation) return
      etat.modele ??= modele // Claude a pu le dire entre-temps : le sien gagne
      diffuser()
      if (!etat.effort && !choisis.effort) await effortDeDepart(g, etat.modele)
    } catch {
      // Claude ne s'est pas lancé : l'erreur arrive par la lecture des messages
    }
  }

  // L'effort d'après les réglages, en attendant celui que Claude donne à chaque tour.
  async function effortDeDepart(g: number, modele: string | null): Promise<void> {
    const fichiers = await lireReglages()
    const e = effortDesReglages(process.env['CLAUDE_CODE_EFFORT_LEVEL'], fichiers, modele)
    if (g !== generation || !e || choisis.effort || e === etat.effort) return
    etat.effort = e
    diffuser()
  }

  // L'effort réellement appliqué au tour, donné par Claude aux hooks.
  const hookEffort = async (entree: unknown): Promise<{ continue: true }> => {
    const e = effortDuHook(entree)
    if (e && e !== etat.effort) {
      etat.effort = e
      diffuser()
    }
    return { continue: true }
  }

  async function redonner(requete: Query, avance = false): Promise<void> {
    try {
      if (choisis.modele) await requete.setModel(choisis.modele)
      if (choisis.mode) await requete.setPermissionMode(choisis.mode)
      if (choisis.effort) await requete.applyFlagSettings({ effortLevel: choisis.effort as never })
      if (choisis.reflexion || avance) await appliquerReflexion(requete, reflexion())
    } catch {
      // Claude ne s'est pas lancé : l'erreur arrive par la lecture des messages
    }
  }

  const appliquerReflexion = (requete: Query, r: Reflexion): Promise<void> =>
    r === 'coupee'
      ? requete.setMaxThinkingTokens(0)
      : requete.setMaxThinkingTokens(null, r === 'masquee' ? 'omitted' : 'summarized')

  function fermerRequete(): void {
    generation++
    for (const a of attentes.splice(0)) {
      repondus.add(a.demande.id)
      a.annuler('Arrêté par Antoine.', true)
    }
    file?.fermer()
    try {
      q?.close()
    } catch {
      // déjà fermée
    }
    q = null
    file = null
  }

  function pousser(texte: string, images: ImageEnvoyee[] = []): void {
    if (!q) ouvrir(etat.session)
    const content: SDKUserMessage['message']['content'] = images.length
      ? [
          { type: 'text', text: texte },
          ...images.map((i) => ({
            type: 'image' as const,
            source: { type: 'base64' as const, media_type: i.media as never, data: i.donnees }
          }))
        ]
      : texte
    const m: SDKUserMessage = {
      type: 'user',
      message: { role: 'user', content },
      parent_tool_use_id: null
    }
    if (etat.travaille) m.priority = 'next'
    file!.pousser(m)
    etat.travaille = true
    etat.erreur = null
    etat.suggestion = null
    diffuser()
  }

  async function arreter(): Promise<void> {
    for (const a of attentes.splice(0)) {
      repondus.add(a.demande.id)
      a.annuler('Arrêté par Antoine.', true)
    }
    diffuser()
    await q?.interrupt()
  }

  const ok = (n: number, valeur?: unknown): Nouvelle =>
    valeur === undefined
      ? { type: 'resultat', n, ok: true }
      : { type: 'resultat', n, ok: true, valeur }
  const ko = (n: number, erreur: string): Nouvelle => ({ type: 'resultat', n, ok: false, erreur })

  async function ordre(x: Ordre): Promise<Nouvelle> {
    try {
      switch (x.type) {
        case 'envoyer':
          pousser(x.texte, x.images)
          return ok(x.n)
        case 'arreter':
          await arreter()
          return ok(x.n)
        case 'repondre': {
          const i = attentes.findIndex((a) => a.demande.id === x.id)
          if (i < 0) return ko(x.n, repondus.has(x.id) ? 'Déjà répondu.' : 'Demande inconnue.')
          const a = attentes[i]
          a.repondre(x.reponse)
          attentes.splice(i, 1)
          repondus.add(x.id)
          apresReponse()
          return ok(x.n)
        }
        case 'regler': {
          if (!q) return ko(x.n, 'Claude n’est pas lancé.')
          if (x.quoi === 'modele') {
            await q.setModel(x.valeur)
            etat.modele = choisis.modele = x.valeur
            if (!choisis.effort) void effortDeDepart(generation, x.valeur)
          } else if (x.quoi === 'mode') {
            if (!MODES_HOTE.includes(x.valeur as never)) return ko(x.n, 'Mode inconnu.')
            const r = await q.setPermissionMode(x.valeur as PermissionMode)
            const mode = r?.mode ?? x.valeur
            choisis.mode = mode as PermissionMode
            etat.mode = MODES_HOTE.includes(mode as never) ? (mode as EtatHote['mode']) : etat.mode
          } else if (x.quoi === 'reflexion') {
            if (!REFLEXIONS.includes(x.valeur as Reflexion)) return ko(x.n, 'Réflexion inconnue.')
            await appliquerReflexion(q, x.valeur as Reflexion)
            etat.reflexion = choisis.reflexion = x.valeur as Reflexion
          } else {
            if (!EFFORTS.includes(x.valeur)) return ko(x.n, 'Effort inconnu.')
            await q.applyFlagSettings({ effortLevel: x.valeur as never })
            etat.effort = choisis.effort = x.valeur
          }
          diffuser()
          return ok(x.n)
        }
        case 'commandes':
          if (!q) return ok(x.n, [])
          return ok(
            x.n,
            (await q.supportedCommands()).filter((c) => !duTerminal.has(c.name))
          )
        case 'ecran': {
          if (!q) ouvrir(etat.session)
          const r = q!
          if (x.quoi === 'mcp') return ok(x.n, await r.mcpServerStatus())
          if (x.quoi === 'agents') return ok(x.n, await r.supportedAgents())
          if (x.quoi === 'contexte') return ok(x.n, await r.getContextUsage())
          if (x.quoi === 'cout') {
            // Ce que donne l'API d'usage, en plus des tours, quand elle le donne.
            const u = await r
              .usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET({ skipBehaviors: true })
              .catch(() => null)
            return ok(x.n, { tours: [...tours], debut: etat.debut, session: u?.session ?? null })
          }
          const [compte, mcp] = await Promise.all([
            r.accountInfo().catch(() => null),
            r.mcpServerStatus().catch(() => [])
          ])
          return ok(x.n, {
            compte,
            version: etat.version,
            modele: etat.modele,
            dossier: o.dossier,
            compteDossier: o.compte,
            session: etat.session,
            mcp
          })
        }
        case 'mcp': {
          if (!q) ouvrir(etat.session)
          if (x.action === 'reconnecter') await q!.reconnectMcpServer(x.serveur)
          else await q!.toggleMcpServer(x.serveur, x.action === 'rallumer')
          return ok(x.n)
        }
        case 'recharger': {
          if (etat.travaille || attentes.length) return ko(x.n, 'Claude travaille.')
          if (!q) ouvrir(etat.session)
          const r = q!
          // Les plugins d'abord : Claude les refuse s'il a du travail de fond, et rien
          // d'autre n'est alors rechargé.
          let plugins
          try {
            plugins = await r.reloadPlugins({ refuseIfBusy: true })
          } catch (e) {
            if ((e as { errorCode?: string }).errorCode === 'reload_plugins_busy')
              return ko(x.n, 'Claude travaille.')
            throw e
          }
          const skills = await r.reloadSkills()
          await r.reloadOutputStyles()
          return ok(x.n, {
            skills: skills?.skills?.length ?? 0,
            plugins: plugins?.plugins?.length ?? 0
          })
        }
        case 'apercu-retour':
        case 'retour-code': {
          if (etat.travaille || attentes.length) return ko(x.n, 'Claude travaille.')
          if (!q) ouvrir(etat.session)
          const r = await q!.rewindFiles(
            x.message,
            x.type === 'apercu-retour' ? { dryRun: true } : undefined
          )
          return ok(x.n, r)
        }
        case 'retour-conversation': {
          if (etat.travaille || attentes.length) return ko(x.n, 'Claude travaille.')
          const session = etat.session
          fermerRequete()
          if (x.point && session) ouvrir(session, x.point)
          else ouvrir(null)
          diffuser()
          return ok(x.n)
        }
        case 'nouvelle':
        case 'reprendre':
        case 'relancer': {
          if (etat.travaille || attentes.length) return ko(x.n, 'Claude travaille.')
          const session =
            x.type === 'nouvelle' ? null : x.type === 'reprendre' ? x.session : etat.session
          fermerRequete()
          ouvrir(session)
          diffuser()
          return ok(x.n)
        }
        case 'quitter':
          if (etat.travaille || attentes.length) return ko(x.n, 'Claude travaille.')
          await fermer()
          o.fini?.()
          return ok(x.n)
        case 'arreter-fond':
          if (!q) return ko(x.n, 'Claude n’est pas lancé.')
          await q.stopTask(x.tache)
          return ok(x.n)
        case 'arriere-plan':
          if (!q) return ko(x.n, 'Claude n’est pas lancé.')
          return ok(x.n, await (x.outil ? q.backgroundTasks(x.outil) : q.backgroundTasks()))
      }
    } catch (e) {
      return ko(x.n, message(e))
    }
  }

  async function fermer(): Promise<void> {
    if (ferme) return
    fermerRequete()
    ferme = true
    if (minuterieDirect) clearTimeout(minuterieDirect)
    minuterieDirect = null
  }

  diffuser()
  ouvrir(o.reprendre)

  return {
    etat: copie,
    ordre,
    surEtat(f) {
      ecouteurs.add(f)
      f(copie())
      return () => ecouteurs.delete(f)
    },
    direct: () => direct,
    surDirect(f) {
      ecouteursDirect.add(f)
      return () => ecouteursDirect.delete(f)
    },
    fermer
  }
}
