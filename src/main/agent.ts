// La vue agent : suit le journal de la conversation de Claude Code. Claude est piloté
// par l'hôte de Berger (`src/hote/`), au premier plan du terminal, auquel Berger se
// branche ; un Claude Code lancé dans un terminal est piloté par la lecture de son
// écran et la frappe de ses touches, par herdr-core.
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
  changerConversation,
  envoyerMessage,
  forcerFile,
  lancerClaude,
  relancerClaude,
  releverUsage,
  repondreChoix,
  reprendreFile,
  shellPret,
  type OuvrirEnvoi,
  type Session
} from './agent-envoi'
import { reglerAgent } from './agent-reglage'
import { brancher, type Branchement } from './hote-client'
import {
  changerRegle,
  conversationsDe,
  dossierJournaux,
  fichiersReglages,
  reglesDe
} from './agent-reprise'
import { GENRES, PORTEES, type Genre, type Portee } from '../shared/permissions'
import { listerCommandes } from './commandes'
import { INTEGREES, commandesDeHote, reunir } from '../shared/commandes'
import {
  commandeHote,
  commandeLancement,
  commandeReprise,
  comptesDe,
  estHote,
  type Compte
} from '../shared/comptes'
import { enAttente, lireSousAgent, type SousAgent } from '../shared/sous-agents'
import { commandesEnCours, lirePs, shellAArreter } from '../shared/arriere-plan'
import {
  avecUsage,
  jaugesDeHote,
  lireJauges,
  usageDe,
  type Jauges,
  type Usage
} from '../shared/jauges'
import { lireMode, modeHoteDe } from '../shared/ecran-agent'
import { dossierAffiche } from '../shared/libelles'
import { miseAJourDispo, versionDuLien } from '../shared/maj-claude'
import { cheminPrise, PROTOCOLE, type EtatHote, type ModeHote, type Ordre } from '../shared/hote'
import type { EnvoiAgent, Pilote } from '../shared/vue-agent-pilote'
import {
  artefactLie,
  jetonsDuTour,
  lireChoix,
  lireEntrees,
  memeChoix,
  type Choix,
  type Element,
  type SuiviJournal
} from '../shared/conversation'

type Suivi = {
  derniere: string // ce qui a été envoyé, sans les éléments
  session: string | null
  fichier: string | null
  position: number
  reste: Buffer
  elements: Map<string, Element>
  journal: SuiviJournal
  premier: boolean
  hote: Branchement | null // branché à l'hôte de ce terminal
  erreur: string | null // la dernière erreur de l'hôte, gardée après sa sortie
  reveil: (() => void) | null // relève tout de suite (l'hôte a changé)
  // Claude en terminal : le choix lu à l'écran, et le mode écrit sous son champ.
  choix: Choix | null
  bloque: boolean
  mode: ModeHote | null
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

// Les limites lues dans le panneau de `/usage` d'un Claude en terminal, par compte :
// elles valent pour toutes ses sessions.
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

// La session d'un hôte, d'après son état : le compte et la conversation qu'il pilote.
const sessionDeHote = (e: EtatHote): SessionLue | null =>
  e.session
    ? {
        dossier: e.compte,
        id: e.session,
        travail: e.dossier,
        version: e.version,
        debut: e.debut,
        statut: null
      }
    : null

// Le script de l'hôte, à côté de celui-ci (`out/main/`), en développement comme dans Berger.app.
const scriptHote = (): string => join(__dirname, 'hote.js')

type Fiche = {
  foreground?: { pid: number; argv?: string[] } | null
  status?: { state?: string; app?: string } | null
}

// Claude Code tourne au premier plan, même avant d'avoir écrit sa session (la
// confiance d'un dossier neuf se demande avant).
const claudeAuPremierPlan = (t: Fiche): boolean =>
  t.status?.app === 'claude' || t.foreground?.argv?.[0]?.split('/').pop() === 'claude'

export function brancherAgent(coeur: Coeur, envoyer: (e: EnvoiAgent) => void): void {
  const suivis = new Map<string, Suivi>()
  const requete = <T>(methode: string, params: object): Promise<T> => {
    if (!coeur.requetes) return Promise.reject(new Error('Déconnecté de herdr-core.'))
    return coeur.requetes.requete<T>(methode, params)
  }
  const fiche = (adresse: string): Promise<Fiche> =>
    requete<Fiche>('terminal.get', { terminal: adresse })
  // L'écran seul : lire l'historique ferait défiler le programme.
  const lireEcran = async (adresse: string): Promise<string> =>
    (await requete<{ text: string }>('terminal.read', { terminal: adresse, lines: 0 })).text

  const debrancher = (s: Suivi): void => {
    s.hote?.fermer()
    s.hote = null
  }

  const relever = async (adresse: string, s: Suivi): Promise<void> => {
    const t = await fiche(adresse)
    let pilote: Pilote = null
    let etatHote: EtatHote | null = null
    let session: SessionLue | null = null
    if (estHote(t.foreground?.argv)) {
      pilote = 'hote'
      if (!s.hote)
        s.hote = brancher(
          cheminPrise(join(homedir(), '.cache'), adresse),
          () => s.reveil?.(),
          () => s.reveil?.()
        )
      etatHote = s.hote.etat()
      if (etatHote) {
        session = sessionDeHote(etatHote)
        // Une nouvelle erreur remplace l'ancienne ; un hôte sans erreur l'efface.
        s.erreur = etatHote.erreur
      }
    } else {
      debrancher(s)
      session = t.foreground ? await sessionDe(t.foreground.pid) : null
      if (session || claudeAuPremierPlan(t)) pilote = 'terminal'
    }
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
    // Claude en terminal : l'état « bloqué » du core peut lâcher un instant alors que la
    // question est toujours à l'écran ; tant qu'on y lit la même, on reste bloqué, sinon
    // la carte disparaît et se relève en boucle.
    let choix: Choix | null = null
    let bloque = false
    let modeEcran: ModeHote | null = null
    if (pilote === 'terminal') {
      const bloqueCore = t.status?.state === 'blocked'
      const ecran = await lireEcran(adresse)
      const lu = bloqueCore || s.choix ? lireChoix(ecran) : null
      bloque = bloqueCore || (s.bloque && !!lu && memeChoix(lu, s.choix))
      choix = bloque ? lu : null
      // Caché par une question ou une liste : le dernier vu reste.
      const m = lireMode(ecran)
      modeEcran = m ? modeHoteDe(m) : remise ? null : s.mode
    }
    let jauges: Jauges | null = null
    let cleJauges = ''
    if (etatHote) {
      jauges = jaugesDeHote(etatHote, Date.now())
      if (jauges.dossier) jauges.dossier = dossierAffiche(jauges.dossier, homedir())
      cleJauges = JSON.stringify(jauges)
    } else if (session) ({ cle: cleJauges, jauges } = await etatDe(session))
    const sousAgents = s.fichier ? await sousAgentsDe(s.fichier, session?.debut ?? null) : []
    const fonds = session ? commandesEnCours(s.journal.fonds, session.debut) : []
    const miseAJour = session ? miseAJourDispo(session.version, await versionInstallee()) : null
    if (suivis.get(adresse) !== s) return
    Object.assign(s, { choix, bloque, mode: modeEcran })
    const etatCore = t.status?.state
    const envoi: EnvoiAgent = {
      adresse,
      pilote,
      session: !!session,
      remise,
      elements,
      sousAgents,
      fonds,
      jetons,
      artefact,
      miseAJour,
      attente: pilote === 'terminal' && session?.statut === 'shell',
      travaille: etatHote
        ? etatHote.travaille || !!etatHote.demande
        : etatCore === 'working' || etatCore === 'blocked',
      demande: etatHote?.demande ?? null,
      bloque,
      choix,
      mode: etatHote?.mode ?? modeEcran,
      modele: etatHote?.modele ?? null,
      effort: etatHote?.effort ?? null,
      jauges,
      suggestion: etatHote?.suggestion ?? null,
      versionHote: etatHote ? (etatHote.protocole === PROTOCOLE ? 'ok' : 'ancienne') : null,
      erreur: pilote === 'hote' ? s.erreur : null
    }
    const derniere = JSON.stringify({ ...envoi, elements: null, remise: null, jauges: cleJauges })
    if (!remise && !elements.length && derniere === s.derniere) return
    Object.assign(s, { derniere, premier: false })
    envoyer(envoi)
  }

  // Une boucle par terminal suivi ; elle s'arrête quand il n'est plus suivi. Un
  // changement de l'hôte la réveille tout de suite.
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
      await new Promise<void>((ok) => {
        const fin = setTimeout(() => {
          s.reveil = null
          ok()
        }, RYTHME)
        s.reveil = () => {
          clearTimeout(fin)
          s.reveil = null
          ok()
        }
      })
    }
    debrancher(s)
  }

  ipcMain.on('berger:agent-suivre', (_e, { adresse }: { adresse: string }) => {
    if (typeof adresse !== 'string' || !/^[\w-]+$/.test(adresse)) return
    const ancien = suivis.get(adresse)
    if (ancien) debrancher(ancien)
    const s: Suivi = {
      derniere: '',
      session: null,
      fichier: null,
      position: 0,
      reste: Buffer.alloc(0),
      elements: new Map(),
      journal: { dernier: 0 },
      premier: true,
      hote: null,
      erreur: null,
      reveil: null,
      choix: null,
      bloque: false,
      mode: null
    }
    suivis.set(adresse, s)
    void boucle(adresse, s)
  })
  ipcMain.on('berger:agent-oublier', (_e, { adresse }: { adresse: string }) => {
    const s = suivis.get(adresse)
    if (s) debrancher(s)
    suivis.delete(adresse)
  })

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

  // L'hôte branché de ce terminal, dans la version de ce Berger.
  type SansN<T> = T extends unknown ? Omit<T, 'n'> : never
  const hoteDe = (adresse: string, memeVersion = true): Branchement => {
    const b = suivis.get(adresse)?.hote
    const e = b?.etat()
    if (!b || !e) throw new Error('L’hôte de Claude n’est pas branché.')
    if (memeVersion && e.protocole !== PROTOCOLE)
      throw new Error('L’hôte vient d’une ancienne version de Berger : relance-le.')
    return b
  }
  const ordre = async (adresse: string, o: SansN<Ordre>): Promise<unknown> => {
    const r = await hoteDe(adresse).ordre(o)
    if (!r.ok) throw new Error(r.erreur)
    return r.valeur
  }

  // Piloté par l'hôte (sinon : Claude en terminal, par ses touches).
  const parHote = (adresse: string): boolean => !!suivis.get(adresse)?.hote

  ipcMain.handle('berger:agent-envoyer', (_e, { adresse, texte }) =>
    repondre(async () => {
      if (typeof texte !== 'string' || !texte.trim()) throw new Error('Message vide.')
      if (parHote(adresse)) await ordre(adresse, { type: 'envoyer', texte })
      else await envoyerMessage(requete, sessionDe, adresse, texte, ouvrirEnvoi)
    })
  )
  // Claude en terminal rend le message coupé avant toute réponse.
  ipcMain.handle('berger:agent-arreter', async (_e, { adresse }) => {
    try {
      if (parHote(adresse)) {
        await ordre(adresse, { type: 'arreter' })
        return { ok: true }
      }
      return { texte: await arreterTour(requete, sessionDe, adresse, ouvrirEnvoi) }
    } catch (e) {
      return { erreur: (e as Error).message }
    }
  })
  ipcMain.handle('berger:agent-repondre', (_e, { adresse, id, reponse }) =>
    repondre(() => ordre(adresse, { type: 'repondre', id, reponse }))
  )
  ipcMain.handle('berger:agent-regler', (_e, { adresse, quoi, valeur }) =>
    repondre(() =>
      parHote(adresse)
        ? ordre(adresse, { type: 'regler', quoi, valeur })
        : reglerAgent(requete, sessionDe, adresse, { quoi, valeur }, ouvrirEnvoi)
    )
  )
  // Claude en terminal : ⌃↵, ↑ dans le champ vide, un choix de son écran.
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
  // Arrête une commande en arrière-plan. Avec l'hôte : par le SDK (`stopTask`). Avec
  // Claude en terminal : son shell est celui qui a son fichier de sortie ouvert, enfant
  // direct du Claude de ce terminal ; tout son groupe s'arrête. Claude Code note alors
  // sa fin, et sa ligne s'en va.
  ipcMain.handle('berger:agent-fond-arreter', (_e, { adresse, id }) =>
    repondre(async () => {
      const s = suivis.get(adresse)
      const fond = typeof id === 'string' ? s?.journal.fonds?.[id] : undefined
      if (!fond || !/\/tasks\/[\w-]+\.output$/.test(fond.sortie))
        throw new Error('Commande inconnue.')
      if (s?.hote) {
        await ordre(adresse, { type: 'arreter-fond', tache: id })
        return
      }
      const chemin = fond.sortie
      const t = await fiche(adresse)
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
  // Les commandes de la session : celles de l'hôte, sinon celles lues sur le disque.
  ipcMain.handle('berger:agent-commandes', async (_e, { adresse }) => {
    try {
      if (suivis.get(adresse)?.hote)
        return reunir(INTEGREES, commandesDeHote(await ordre(adresse, { type: 'commandes' })))
      const t = await fiche(adresse)
      const s = t.foreground ? await sessionDe(t.foreground.pid) : null
      if (!s?.travail) return INTEGREES
      return await listerCommandes(s.dossier, s.travail, await journalDe(s))
    } catch {
      return INTEGREES
    }
  })
  // Les comptes de Claude Code qu'on propose de lancer.
  ipcMain.handle('berger:agent-comptes', async () => ({ comptes: await comptesProposes() }))
  // Attend le shell revenu à son invite, puis y lance `commande`.
  const apresLeShell = async (adresse: string, commande: string): Promise<void> => {
    for (const fin = Date.now() + 10_000; !(await shellPret(requete, adresse));) {
      if (Date.now() >= fin) throw new Error('Le shell n’est pas revenu : regarde le terminal.')
      await new Promise((ok) => setTimeout(ok, 200))
    }
    await lancerClaude(requete, adresse, commande, ouvrirEnvoi)
  }
  // `/restart` et la pastille de mise à jour : l'hôte relance Claude sur la même
  // conversation. Un hôte d'une ancienne version de Berger est relancé lui-même. Un
  // Claude en terminal reçoit `/exit`, puis sa reprise est tapée dans le shell.
  ipcMain.handle('berger:agent-relancer', (_e, { adresse, suggestion }) =>
    repondre(async () => {
      if (!parHote(adresse))
        return relancerClaude(
          requete,
          sessionDe,
          adresse,
          (s) => commandeReprise({ nom: '', dossier: s.dossier }, homedir(), s.id),
          ouvrirEnvoi,
          typeof suggestion === 'string' ? suggestion : null
        )
      const b = hoteDe(adresse, false)
      const e = b.etat()!
      if (e.protocole === PROTOCOLE) {
        await ordre(adresse, { type: 'relancer' })
        return
      }
      if (e.travaille || e.demande) throw new Error('Claude doit être au repos pour être relancé.')
      const r = await b.ordre({ type: 'quitter' })
      if (!r.ok) throw new Error(r.erreur)
      const c: Compte = { nom: '', dossier: e.compte }
      await apresLeShell(
        adresse,
        commandeHote(c, homedir(), process.execPath, scriptHote(), e.session)
      )
    })
  )
  // « Ouvrir dans le terminal » : l'hôte s'arrête, le vrai Claude Code reprend la conversation.
  ipcMain.handle('berger:agent-vers-terminal', (_e, { adresse }) =>
    repondre(async () => {
      const e = hoteDe(adresse, false).etat()!
      if (e.travaille || e.demande) throw new Error('Claude doit être au repos.')
      const r = await hoteDe(adresse, false).ordre({ type: 'quitter' })
      if (!r.ok) throw new Error(r.erreur)
      const c: Compte = { nom: '', dossier: e.compte }
      await apresLeShell(
        adresse,
        e.session ? commandeReprise(c, homedir(), e.session) : commandeLancement(c, homedir())
      )
    })
  )
  // La session qui tourne dans ce terminal (par l'hôte ou en terminal) ; échoue sinon.
  const sessionIci = async (adresse: string): Promise<SessionLue> => {
    const e = suivis.get(adresse)?.hote?.etat()
    if (e) {
      // `/clear` : pas encore de conversation, mais le compte et le dossier sont là.
      return (
        sessionDeHote(e) ?? {
          dossier: e.compte,
          id: '',
          travail: e.dossier,
          version: null,
          debut: null,
          statut: null
        }
      )
    }
    const t = await fiche(adresse)
    const s = t.foreground ? await sessionDe(t.foreground.pid) : null
    if (!s) throw new Error('Claude Code ne tourne plus dans ce terminal.')
    return s
  }
  // `/resume` : les conversations du même compte et du même dossier.
  const dossierConversations = async (s: SessionLue): Promise<string> => {
    const d = dossierJournaux(s.dossier, s.id ? await journalDe(s) : null, s.travail)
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
  // L'identifiant doit être dans la liste du dossier : rien d'autre n'est repris (ni tapé).
  ipcMain.handle('berger:agent-changer-conversation', (_e, { adresse, id, suggestion }) =>
    repondre(async () => {
      const hote = parHote(adresse)
      if (hote) hoteDe(adresse)
      const s = await sessionIci(adresse)
      const liste = await conversationsDe(await dossierConversations(s), s.id)
      if (typeof id !== 'string' || !liste.some((c) => c.id === id))
        throw new Error('Cette conversation n’est plus là.')
      if (hote) await ordre(adresse, { type: 'reprendre', session: id })
      else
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
  // `/usage` d'un Claude en terminal : son panneau, lu pour l'écran de la vue ; ses
  // limites vont aussi dans les jauges.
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
  // `/clear` : une conversation neuve.
  ipcMain.handle('berger:agent-nouvelle', (_e, { adresse }) =>
    repondre(() => ordre(adresse, { type: 'nouvelle' }))
  )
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
}
