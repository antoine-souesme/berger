// La vue agent : suit le journal de la session de Claude Code qui tourne dans
// un terminal, et lui parle par herdr-core (le terminal reste la seule session).
import { ipcMain } from 'electron'
import { execFile } from 'child_process'
import { promisify } from 'util'
import { open, readFile, readdir, readlink, stat } from 'fs/promises'
import { homedir } from 'os'
import { join } from 'path'
import type { Coeur } from './coeur'
import { Hc } from './hc'
import {
  arreterTour,
  lancerClaude,
  relancerClaude,
  shellPret,
  envoyerMessage,
  reprendreFile,
  forcerFile,
  repondreChoix,
  changerConversation,
  releverUsage,
  type OuvrirEnvoi,
  type Session
} from './agent-envoi'
import { reglerAgent } from './agent-reglage'
import {
  changerRegle,
  conversationsDe,
  dossierJournaux,
  fichiersReglages,
  reglesDe
} from './agent-reprise'
import { GENRES, PORTEES, type Genre, type Portee } from '../shared/permissions'
import { lireMode, type Mode } from '../shared/ecran-agent'
import { listerCommandes } from './commandes'
import { INTEGREES } from '../shared/commandes'
import { commandeLancement, commandeReprise, comptesDe, type Compte } from '../shared/comptes'
import { enAttente, lireSousAgent, type SousAgent } from '../shared/sous-agents'
import { commandesEnCours, lirePs, shellAArreter, type CommandeFond } from '../shared/arriere-plan'
import { avecUsage, lireJauges, usageDe, type Jauges, type Usage } from '../shared/jauges'
import { dossierAffiche } from '../shared/libelles'
import { miseAJourDispo, versionDuLien } from '../shared/maj-claude'
import {
  artefactLie,
  jetonsDuTour,
  lireChoix,
  lireEntrees,
  memeChoix,
  type Artefact,
  type Choix,
  type Element,
  type SuiviJournal
} from '../shared/conversation'

type Suivi = {
  sousAgents: string // la dernière liste envoyée
  fonds: string // les dernières commandes en arrière-plan envoyées
  etat: string // date du fichier d'état et minute de lecture
  session: string | null
  fichier: string | null
  position: number
  reste: Buffer
  elements: Map<string, Element>
  journal: SuiviJournal
  choix: Choix | null
  bloque: boolean
  mode: Mode | null
  premier: boolean
  jetons: number // les derniers envoyés
  artefact: string // le dernier envoyé (JSON)
  miseAJour: string | null // la dernière envoyée
  attente: boolean // le dernier envoyé
}
type Envoi = {
  jetons: number // écrits par Claude depuis le dernier message tapé
  artefact: Artefact | null // lié à la conversation
  miseAJour: string | null // version de Claude Code à laquelle passer en relançant
  // Claude ne travaille pas : il attend seulement ses commandes en arrière-plan
  // (herdr-core le dit pourtant au travail, « 1 shell still running »).
  attente: boolean
  sousAgents: SousAgent[]
  fonds: CommandeFond[]
  jauges: Jauges | null
  mode: Mode | null
  adresse: string
  session: boolean
  remise?: boolean
  elements: Element[]
  bloque: boolean
  choix: Choix | null
}

// `debut` : démarrage du processus de Claude ; `statut` : `busy`, `idle`, `shell`…
type SessionLue = Session & {
  travail: string | null
  version: string | null
  debut: number | null
  statut: string | null
}

const RYTHME = 600
const ELEMENTS_MAX = 400
const SORTIE_MAX = 64 * 1024
const executer = promisify(execFile)

// Les dossiers de comptes de Claude Code (`~/.claude`, `~/.claude-…`).
async function comptes(): Promise<Compte[]> {
  return comptesDe(await readdir(homedir()).catch(() => [] as string[]), homedir())
}

// Ceux qu'on propose de lancer : ils ont un `settings.json`.
async function comptesProposes(): Promise<Compte[]> {
  const l = await comptes()
  const ok = await Promise.all(
    l.map((c) =>
      stat(join(c.dossier, 'settings.json')).then(
        () => true,
        () => false
      )
    )
  )
  return l.filter((_c, i) => ok[i])
}

// Claude Code écrit `sessions/<pid>.json` dans le dossier de son compte.
async function sessionDe(pid: number): Promise<SessionLue | null> {
  const trouvees: (SessionLue & { date: number })[] = []
  for (const { dossier } of await comptes()) {
    const chemin = join(dossier, 'sessions', `${pid}.json`)
    try {
      const { mtimeMs } = await stat(chemin)
      const s = JSON.parse(await readFile(chemin, 'utf8'))
      if (s.pid === pid && /^[\w-]+$/.test(s.sessionId))
        trouvees.push({
          dossier,
          id: s.sessionId,
          travail: typeof s.cwd === 'string' ? s.cwd : null,
          version: typeof s.version === 'string' ? s.version : null,
          debut: typeof s.startedAt === 'number' ? s.startedAt : null,
          statut: typeof s.status === 'string' ? s.status : null,
          date: mtimeMs
        })
    } catch {
      // Pas ce compte.
    }
  }
  return trouvees.sort((a, b) => b.date - a.date)[0] ?? null
}

// La dernière version installée : cible du lien `~/.local/bin/claude`. Rien n'est
// demandé au réseau. `BERGER_VERSION_CLAUDE` la remplace, pour vérifier.
async function versionInstallee(): Promise<string | null> {
  const forcee = process.env['BERGER_VERSION_CLAUDE']
  if (forcee) return forcee
  try {
    return versionDuLien(await readlink(join(homedir(), '.local', 'bin', 'claude')))
  } catch {
    return null
  }
}

// Le journal est rangé par dossier de départ : on le cherche par son nom.
async function journalDe(s: Session): Promise<string | null> {
  const racine = join(s.dossier, 'projects')
  for (const projet of await readdir(racine).catch(() => [] as string[])) {
    const chemin = join(racine, projet, `${s.id}.jsonl`)
    if (await stat(chemin).catch(() => null)) return chemin
  }
  return null
}

// Les lignes entières ajoutées au journal depuis la dernière lecture.
async function nouvellesLignes(s: Suivi): Promise<string[]> {
  const { size } = await stat(s.fichier!)
  if (size < s.position) throw new Error('journal raccourci')
  if (size === s.position) return []
  const f = await open(s.fichier!, 'r')
  try {
    const tampon = Buffer.alloc(size - s.position)
    const { bytesRead } = await f.read(tampon, 0, tampon.length, s.position)
    s.position += bytesRead
    const tout = Buffer.concat([s.reste, tampon.subarray(0, bytesRead)])
    const fin = tout.lastIndexOf(0x0a)
    s.reste = Buffer.from(tout.subarray(fin + 1))
    return fin < 0 ? [] : tout.subarray(0, fin).toString('utf8').split('\n').filter(Boolean)
  } finally {
    await f.close()
  }
}

const ouvrirEnvoi: OuvrirEnvoi = async () => {
  const hc = await Hc.ouvrir()
  return { requete: (m, p) => hc.requete(m, p), fermer: () => hc.fermer() }
}

// Les limites lues dans le panneau de `/usage`, par compte : elles valent pour
// toutes ses sessions.
const usages = new Map<string, { usage: Usage; date: number }>()

// Contexte et limites de la session, écrits par la ligne d'état de Claude Code
// (`scripts/ligne-etat.sh`). La clé change avec le fichier, et chaque minute (l'âge).
// Les réglages du compte puis du projet donnent le seuil du résumé automatique.
async function etatDe(s: SessionLue): Promise<{ cle: string; jauges: Jauges | null }> {
  const chemin = join(homedir(), '.cache', 'berger', 'etat', `${s.id}.json`)
  try {
    const { mtimeMs } = await stat(chemin)
    const fichiers = [join(s.dossier, 'settings.json')]
    if (s.travail)
      fichiers.push(
        join(s.travail, '.claude', 'settings.json'),
        join(s.travail, '.claude', 'settings.local.json')
      )
    const reglages = await Promise.all(fichiers.map((f) => readFile(f, 'utf8').catch(() => '')))
    let jauges = lireJauges(await readFile(chemin, 'utf8'), mtimeMs, Date.now(), reglages)
    if (jauges.dossier) jauges.dossier = dossierAffiche(jauges.dossier, homedir())
    const releve = usages.get(s.dossier)
    if (releve && releve.date > mtimeMs)
      jauges = avecUsage(jauges, releve.usage, releve.date, Date.now())
    return {
      cle: `${s.id}/${mtimeMs}/${releve?.date ?? 0}/${Math.floor(Date.now() / 60_000)}`,
      jauges
    }
  } catch {
    return { cle: '', jauges: null }
  }
}

// Les sous-agents sont rangés à côté du journal, dans le dossier de la session.
const dossierSousAgents = (journal: string): string =>
  join(journal.replace(/\.jsonl$/, ''), 'subagents')

// Les commandes en arrière-plan pas encore notifiées d'un sous-agent, relues
// quand son journal change.
const fondsDesSous = new Map<string, { cle: string; sorties: string[] }>()
async function sortiesNonFinies(chemin: string, cle: string): Promise<string[]> {
  const deja = fondsDesSous.get(chemin)
  if (deja?.cle === cle) return deja.sorties
  const suivi: SuiviJournal = { dernier: 0 }
  const lignes = (await readFile(chemin, 'utf8').catch(() => '')).split('\n')
  lireEntrees(new Map(), lignes, { sousAgent: true, suivi })
  const sorties = Object.values(suivi.fonds ?? {})
    .map((c) => c.sortie)
    .filter((f) => /\/tasks\/[\w-]+\.output$/.test(f))
  fondsDesSous.set(chemin, { cle, sorties })
  return sorties
}

// Les fichiers de sortie qu'un processus garde ouverts : leur commande tourne encore.
async function sortiesOuvertes(fichiers: string[]): Promise<Set<string>> {
  if (!fichiers.length) return new Set()
  const { stdout } = await executer('/usr/sbin/lsof', ['-Fn', '--', ...fichiers]).catch(
    (e: { stdout?: string }) => ({ stdout: e.stdout ?? '' })
  )
  return new Set(
    stdout
      .split('\n')
      .filter((l) => l.startsWith('n'))
      .map((l) => l.slice(1))
  )
}

// `depuis` : démarrage du processus de Claude ; un sous-agent fini avant n'attend rien.
async function sousAgentsDe(journal: string, depuis: number | null): Promise<SousAgent[]> {
  const dossier = dossierSousAgents(journal)
  const noms = await readdir(dossier).catch(() => [] as string[])
  const liste = await Promise.all(
    noms.map(async (nom) => {
      const id = /^agent-([\w-]+)\.meta\.json$/.exec(nom)?.[1]
      if (!id) return null
      const meta = join(dossier, nom)
      try {
        const { birthtimeMs, mtimeMs } = await stat(meta)
        // Le .meta.json est réécrit : le journal, lui, garde sa naissance.
        const chemin = join(dossier, `agent-${id}.jsonl`)
        const fil = await stat(chemin).catch(() => null)
        const s = lireSousAgent(
          id,
          await readFile(meta, 'utf8'),
          Math.min(birthtimeMs, fil?.birthtimeMs ?? birthtimeMs),
          fil?.mtimeMs ?? mtimeMs
        )
        const recent = !!fil && depuis !== null && fil.mtimeMs >= depuis
        const sorties =
          s?.etat === 'fini' && recent
            ? await sortiesNonFinies(chemin, `${fil.mtimeMs}/${fil.size}`)
            : []
        return s ? { s, sorties } : null
      } catch {
        return null
      }
    })
  )
  const lus = liste.filter((x) => x !== null)
  const ouvertes = await sortiesOuvertes(lus.flatMap((x) => x.sorties))
  return lus
    .map(({ s, sorties }) => enAttente(s, sorties.filter((f) => ouvertes.has(f)).length))
    .sort((a, b) => a.debut - b.debut)
}

export function brancherAgent(coeur: Coeur, envoyer: (e: Envoi) => void): void {
  const suivis = new Map<string, Suivi>()
  const requete = <T>(methode: string, params: object): Promise<T> => {
    if (!coeur.requetes) return Promise.reject(new Error('Déconnecté de herdr-core.'))
    return coeur.requetes.requete<T>(methode, params)
  }
  // L'écran seul : lire l'historique ferait défiler le programme.
  const lireEcran = async (adresse: string): Promise<string> =>
    (await requete<{ text: string }>('terminal.read', { terminal: adresse, lines: 0 })).text

  const relever = async (adresse: string, s: Suivi): Promise<void> => {
    const t = await requete<{
      foreground?: { pid: number } | null
      status?: { state?: string } | null
    }>('terminal.get', { terminal: adresse })
    const session = t.foreground ? await sessionDe(t.foreground.pid) : null
    let remise = s.premier
    const cle = session ? `${session.dossier}/${session.id}` : null
    // Autre session (`/clear`, Claude relancé) : on repart de zéro.
    if (cle !== s.session || s.premier) {
      Object.assign(s, {
        session: cle,
        fichier: null,
        position: 0,
        reste: Buffer.alloc(0),
        journal: { dernier: 0 }
      })
      s.elements.clear()
      remise = true
    }
    if (session && !s.fichier) s.fichier = await journalDe(session)
    let elements = s.fichier
      ? lireEntrees(s.elements, await nouvellesLignes(s), { suivi: s.journal })
      : []
    if (remise) elements = [...s.elements.values()].slice(-ELEMENTS_MAX)
    const jetons = jetonsDuTour(s.journal)
    const artefact = artefactLie(s.journal)
    const cleArtefact = JSON.stringify(artefact)
    // L'état « bloqué » du core peut lâcher un instant alors que la question
    // est toujours à l'écran : tant qu'on y lit la même question, on reste
    // bloqué, sinon la carte disparaît et se relève en boucle.
    const bloqueCore = t.status?.state === 'blocked'
    const ecran = session || bloqueCore || s.bloque ? await lireEcran(adresse) : ''
    const lu = bloqueCore || s.choix ? lireChoix(ecran) : null
    const bloque = bloqueCore || (s.bloque && !!lu && memeChoix(lu, s.choix))
    const choix = bloque ? lu : null
    // Caché par une question ou une liste : le dernier vu reste.
    const mode = session ? (lireMode(ecran) ?? (remise ? null : s.mode)) : null
    const { cle: etat, jauges } = session ? await etatDe(session) : { cle: '', jauges: null }
    const sousAgents = s.fichier ? await sousAgentsDe(s.fichier, session?.debut ?? null) : []
    const cleSous = JSON.stringify(sousAgents)
    const fonds = session ? commandesEnCours(s.journal.fonds, session.debut) : []
    const cleFonds = JSON.stringify(fonds)
    const attente = session?.statut === 'shell'
    const miseAJour = session ? miseAJourDispo(session.version, await versionInstallee()) : null
    if (suivis.get(adresse) !== s) return
    if (
      !remise &&
      cleSous === s.sousAgents &&
      cleFonds === s.fonds &&
      attente === s.attente &&
      jetons === s.jetons &&
      cleArtefact === s.artefact &&
      miseAJour === s.miseAJour &&
      etat === s.etat &&
      !elements.length &&
      bloque === s.bloque &&
      mode === s.mode &&
      memeChoix(choix, s.choix)
    )
      return
    Object.assign(s, {
      choix,
      bloque,
      mode,
      etat,
      sousAgents: cleSous,
      fonds: cleFonds,
      attente,
      premier: false,
      jetons,
      artefact: cleArtefact,
      miseAJour
    })
    envoyer({
      adresse,
      jetons,
      artefact,
      miseAJour,
      jauges,
      mode,
      sousAgents,
      fonds,
      attente,
      session: !!session,
      remise,
      elements,
      bloque,
      choix
    })
  }

  // Une boucle par terminal suivi ; elle s'arrête quand il n'est plus suivi.
  const boucle = async (adresse: string, s: Suivi): Promise<void> => {
    while (suivis.get(adresse) === s) {
      try {
        await relever(adresse, s)
      } catch (e) {
        // Des lignes lues n'ont peut-être pas été envoyées, ou le journal a disparu :
        // tout est relu et renvoyé au prochain relevé.
        Object.assign(s, { session: null, fichier: null, premier: true })
        if (process.env['BERGER_TRACE'])
          console.error(`[berger] agent view ${adresse}:`, (e as Error).message)
      }
      await new Promise((ok) => setTimeout(ok, RYTHME))
    }
  }

  ipcMain.on('berger:agent-suivre', (_e, { adresse }: { adresse: string }) => {
    const s: Suivi = {
      session: null,
      fichier: null,
      position: 0,
      reste: Buffer.alloc(0),
      elements: new Map(),
      journal: { dernier: 0 },
      choix: null,
      bloque: false,
      mode: null,
      etat: '',
      sousAgents: '[]',
      fonds: '[]',
      attente: false,
      premier: true,
      jetons: 0,
      artefact: 'null',
      miseAJour: null
    }
    suivis.set(adresse, s)
    void boucle(adresse, s)
  })
  ipcMain.on('berger:agent-oublier', (_e, { adresse }: { adresse: string }) =>
    suivis.delete(adresse)
  )

  const repondre = async (
    f: () => Promise<unknown>
  ): Promise<{ ok: true } | { erreur: string }> => {
    try {
      await f()
      return { ok: true }
    } catch (e) {
      if (process.env['BERGER_TRACE']) console.error('[berger] agent view:', (e as Error).message)
      return { erreur: (e as Error).message }
    }
  }
  ipcMain.handle('berger:agent-envoyer', (_e, { adresse, texte }) =>
    repondre(() => envoyerMessage(requete, sessionDe, adresse, texte, ouvrirEnvoi))
  )
  // La conversation d'un sous-agent, relue tant qu'elle est ouverte : le journal
  // n'est relu que s'il a grandi.
  const lus = new Map<string, { taille: number; elements: Element[] }>()
  ipcMain.handle('berger:agent-sous-agent', async (_e, { adresse, id }) => {
    const journal = suivis.get(adresse)?.fichier
    if (!journal || typeof id !== 'string' || !/^[\w-]+$/.test(id)) return []
    const chemin = join(dossierSousAgents(journal), `agent-${id}.jsonl`)
    try {
      const { size } = await stat(chemin)
      const deja = lus.get(chemin)
      if (deja?.taille === size) return deja.elements
      const tous = new Map<string, Element>()
      lireEntrees(tous, (await readFile(chemin, 'utf8')).split('\n'), { sousAgent: true })
      const elements = [...tous.values()].slice(-ELEMENTS_MAX)
      // Un seul gardé : celui qui est ouvert.
      lus.clear()
      lus.set(chemin, { taille: size, elements })
      return elements
    } catch {
      return []
    }
  })
  // La fin de la sortie d'une commande en arrière-plan, relue tant qu'elle est
  // ouverte. Seul le fichier noté dans le journal est lu.
  ipcMain.handle('berger:agent-fond', async (_e, { adresse, id }) => {
    const chemin = typeof id === 'string' ? suivis.get(adresse)?.journal.fonds?.[id]?.sortie : null
    if (!chemin || !/\/tasks\/[\w-]+\.output$/.test(chemin)) return null
    try {
      const { size } = await stat(chemin)
      const debut = Math.max(0, size - SORTIE_MAX)
      const f = await open(chemin, 'r')
      try {
        const tampon = Buffer.alloc(size - debut)
        const { bytesRead } = await f.read(tampon, 0, tampon.length, debut)
        return { texte: tampon.subarray(0, bytesRead).toString('utf8'), coupe: debut > 0 }
      } finally {
        await f.close()
      }
    } catch {
      return { texte: '', coupe: false }
    }
  })
  // Arrête une commande en arrière-plan : son shell est celui qui a son fichier de
  // sortie ouvert, enfant direct du Claude de ce terminal ; tout son groupe s'arrête.
  // Claude Code note alors sa fin, et sa ligne s'en va.
  ipcMain.handle('berger:agent-fond-arreter', (_e, { adresse, id }) =>
    repondre(async () => {
      const chemin =
        typeof id === 'string' ? suivis.get(adresse)?.journal.fonds?.[id]?.sortie : null
      if (!chemin || !/\/tasks\/[\w-]+\.output$/.test(chemin)) throw new Error('Commande inconnue.')
      const t = await requete<{ foreground?: { pid: number } | null }>('terminal.get', {
        terminal: adresse
      })
      if (!t.foreground) throw new Error('Claude ne tourne plus dans ce terminal.')
      const ouverts = await executer('/usr/sbin/lsof', ['-t', chemin]).then(
        (r) => r.stdout.split('\n').filter((l) => /^\d+$/.test(l.trim())),
        () => [] as string[]
      )
      if (!ouverts.length) throw new Error('La commande est déjà finie.')
      const { stdout } = await executer('/bin/ps', [
        '-o',
        'pid=,ppid=,pgid=',
        '-p',
        ouverts.map((l) => l.trim()).join(',')
      ]).catch((e: { stdout?: string }) => ({ stdout: e.stdout ?? '' }))
      const pid = shellAArreter(lirePs(stdout), t.foreground.pid)
      if (!pid) throw new Error('Processus de la commande introuvable.')
      process.kill(-pid, 'SIGTERM')
    })
  )
  // Les commandes de la session (`/clear`, skills, plugins).
  ipcMain.handle('berger:agent-commandes', async (_e, { adresse }) => {
    try {
      const t = await requete<{ foreground?: { pid: number } | null }>('terminal.get', {
        terminal: adresse
      })
      const s = t.foreground ? await sessionDe(t.foreground.pid) : null
      if (!s?.travail) return INTEGREES
      return await listerCommandes(s.dossier, s.travail, await journalDe(s))
    } catch {
      return INTEGREES
    }
  })
  // L'écran de départ : les comptes, et si le shell peut recevoir la commande.
  ipcMain.handle('berger:agent-comptes', async (_e, { adresse }) => ({
    comptes: await comptesProposes(),
    libre: await shellPret(requete, adresse).catch(() => false)
  }))
  // La commande est refaite ici : la fenêtre ne donne que le nom du compte.
  ipcMain.handle('berger:agent-lancer', (_e, { adresse, compte }) =>
    repondre(async () => {
      const c = (await comptesProposes()).find((x) => x.nom === compte)
      if (!c) throw new Error('Compte inconnu.')
      await lancerClaude(requete, adresse, commandeLancement(c, homedir()), ouvrirEnvoi)
    })
  )
  // La commande est refaite ici, à partir de la session : la fenêtre ne donne que l'adresse.
  ipcMain.handle('berger:agent-relancer', (_e, { adresse, suggestion }) =>
    repondre(() =>
      relancerClaude(
        requete,
        sessionDe,
        adresse,
        (s) => commandeReprise({ nom: '', dossier: s.dossier }, homedir(), s.id),
        ouvrirEnvoi,
        typeof suggestion === 'string' ? suggestion : null
      )
    )
  )
  // La session qui tourne dans ce terminal ; échoue si Claude n'y est plus.
  const sessionIci = async (adresse: string): Promise<SessionLue> => {
    const t = await requete<{ foreground?: { pid: number } | null }>('terminal.get', {
      terminal: adresse
    })
    const s = t.foreground ? await sessionDe(t.foreground.pid) : null
    if (!s) throw new Error('Claude Code ne tourne plus dans ce terminal.')
    return s
  }
  // `/resume` : les conversations du même compte et du même dossier.
  const dossierConversations = async (s: SessionLue): Promise<string> => {
    const d = dossierJournaux(s.dossier, await journalDe(s), s.travail)
    if (!d) throw new Error('Dossier de la session introuvable.')
    return d
  }
  ipcMain.handle('berger:agent-conversations', async (_e, { adresse }) => {
    try {
      const s = await sessionIci(adresse)
      return { conversations: await conversationsDe(await dossierConversations(s), s.id) }
    } catch (e) {
      return { erreur: (e as Error).message }
    }
  })
  // L'identifiant doit être dans la liste du dossier : rien d'autre n'est tapé.
  ipcMain.handle('berger:agent-changer-conversation', (_e, { adresse, id, suggestion }) =>
    repondre(async () => {
      const s = await sessionIci(adresse)
      const liste = await conversationsDe(await dossierConversations(s), s.id)
      if (typeof id !== 'string' || !liste.some((c) => c.id === id))
        throw new Error('Cette conversation n’est plus là.')
      await changerConversation(
        requete,
        sessionDe,
        adresse,
        id,
        ouvrirEnvoi,
        typeof suggestion === 'string' ? suggestion : null
      )
    })
  )
  // `/usage` : le panneau de Claude, lu pour l'écran de la vue ; ses limites
  // vont aussi dans les jauges.
  ipcMain.handle('berger:agent-usage', async (_e, { adresse, suggestion }) => {
    try {
      const s = await sessionIci(adresse)
      const panneau = await releverUsage(
        requete,
        sessionDe,
        adresse,
        ouvrirEnvoi,
        typeof suggestion === 'string' ? suggestion : null
      )
      usages.set(s.dossier, { usage: usageDe(panneau), date: Date.now() })
      return { panneau }
    } catch (e) {
      return { erreur: (e as Error).message }
    }
  })
  // `/permissions` : les règles des trois fichiers de réglages de la session.
  const travailDe = (s: SessionLue): string => {
    if (!s.travail) throw new Error('Dossier de la session introuvable.')
    return s.travail
  }
  ipcMain.handle('berger:agent-permissions', async (_e, { adresse }) => {
    try {
      const s = await sessionIci(adresse)
      const travail = travailDe(s)
      const f = fichiersReglages(s.dossier, travail)
      const fichiers = Object.fromEntries(
        PORTEES.map((p) => [p, dossierAffiche(f[p], homedir())])
      ) as Record<Portee, string>
      return { ...(await reglesDe(s.dossier, travail)), fichiers }
    } catch (e) {
      return { erreur: (e as Error).message }
    }
  })
  ipcMain.handle('berger:agent-permission', (_e, { adresse, action, genre, regle, portee }) =>
    repondre(async () => {
      if (
        (action !== 'ajouter' && action !== 'retirer') ||
        !GENRES.includes(genre as Genre) ||
        !PORTEES.includes(portee as Portee) ||
        typeof regle !== 'string'
      )
        throw new Error('Demande inconnue.')
      const s = await sessionIci(adresse)
      await changerRegle(s.dossier, travailDe(s), action, genre, regle, portee)
    })
  )
  ipcMain.handle('berger:agent-regler', (_e, { adresse, quoi, valeur }) =>
    repondre(() => reglerAgent(requete, sessionDe, adresse, { quoi, valeur }, ouvrirEnvoi))
  )
  ipcMain.handle('berger:agent-arreter', (_e, { adresse }) =>
    arreterTour(requete, sessionDe, adresse, ouvrirEnvoi).then(
      (texte) => ({ texte }),
      (e: Error) => ({ erreur: e.message })
    )
  )
  ipcMain.handle('berger:agent-forcer', (_e, { adresse }) =>
    repondre(() => forcerFile(requete, sessionDe, adresse, ouvrirEnvoi))
  )
  ipcMain.handle('berger:agent-reprendre', (_e, { adresse }) =>
    reprendreFile(requete, sessionDe, adresse, ouvrirEnvoi).then(
      (texte) => ({ texte }),
      (e: Error) => ({ erreur: e.message })
    )
  )
  ipcMain.handle('berger:agent-choisir', (_e, { adresse, choix, touche, texte }) =>
    repondre(() => repondreChoix(requete, sessionDe, adresse, choix, touche, ouvrirEnvoi, texte))
  )
}
