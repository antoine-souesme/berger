// La vue agent d'un panneau d'agent (adresse `agent:<bloc>`) : suit le journal de la
// conversation de son Claude, piloté par Berger lui-même (`agents-panneau.ts`), sans
// terminal. Un Claude Code lancé dans un terminal reste un simple terminal du core.
import { ipcMain } from 'electron'
import { execFile } from 'child_process'
import { promisify } from 'util'
import { open, readFile, readdir, readlink, stat } from 'fs/promises'
import { homedir } from 'os'
import { join } from 'path'
import type { Coeur } from './coeur'
import { Hc } from './hc'
import { lancerClaude, shellPret, type OuvrirEnvoi } from './agent-envoi'
import type { AgentsPanneau } from './agents-panneau'
import {
  changerRegle,
  conversationsDe,
  dossierJournaux,
  fichiersReglages,
  reglesDe
} from './agent-reprise'
import { imagesAEnvoyer } from '../shared/agent-fichiers'
import {
  couperLignes,
  enchainerRetour,
  pointDeRetour,
  type ApercuRetour,
  type QuoiRetour
} from '../shared/retour'
import { GENRES, PORTEES, type Genre, type Portee } from '../shared/permissions'
import { listerCommandes } from './commandes'
import { INTEGREES, commandesDeHote, reunir } from '../shared/commandes'
import { commandeLancement, commandeReprise, comptesDe, type Compte } from '../shared/comptes'
import { enAttente, lireSousAgent, type SousAgent } from '../shared/sous-agents'
import { commandesEnCours } from '../shared/arriere-plan'
import { jaugesDeHote, type Jauges } from '../shared/jauges'
import { dossierAffiche } from '../shared/libelles'
import { miseAJourDispo, versionDuLien } from '../shared/maj-claude'
import type { ActionMcpHote, EcranHote, EtatHote, Nouvelle, Ordre } from '../shared/hote'

const ECRANS: EcranHote[] = ['mcp', 'agents', 'contexte', 'cout', 'statut']
const ACTIONS_MCP: ActionMcpHote[] = ['couper', 'rallumer', 'reconnecter']
import { adresseAgent, panneauDeAdresse } from '../shared/panneau-agent'
import type { Direct } from '../shared/direct'
import type { EnvoiAgent, Pilote } from '../shared/vue-agent-pilote'
import {
  artefactLie,
  jetonsDuTour,
  lireEntrees,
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
  reveil: (() => void) | null // relève tout de suite (le Claude du panneau a changé)
  coupeAtteinte: boolean // le point de coupure a été lu : rien après lui
}

// `dossier` : celui du compte ; `travail` : celui de la conversation ; `debut` :
// démarrage du processus de Claude.
type SessionLue = {
  dossier: string
  id: string
  travail: string | null
  version: string | null
  debut: number | null
  coupe?: string | null // retour en arrière : lue jusqu'à cette entrée (`EtatHote.coupe`)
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
export async function comptesProposes(): Promise<Compte[]> {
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
async function journalDe(s: SessionLue): Promise<string | null> {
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
        coupe: e.coupe
      }
    : null

export function brancherAgent(
  coeur: Coeur,
  envoyer: (e: EnvoiAgent) => void,
  agents: AgentsPanneau,
  // « Ouvrir dans le terminal » : le bloc du panneau devient un terminal neuf, dans ce
  // dossier ; rend son adresse.
  versTerminal: (panneau: string, dossier: string) => Promise<string>,
  // Ce que Claude n'annonce qu'en direct, à part de l'état (`berger:agent-direct`).
  envoyerDirect: (d: { adresse: string; direct: Direct }) => void
): void {
  const suivis = new Map<string, Suivi>()
  // Seulement pour les panneaux affichés (suivis) et pilotés ici ; un panneau qui revient
  // reçoit le direct courant à `berger:agent-suivre`.
  agents.surDirect((panneau, direct) => {
    const adresse = adresseAgent(panneau)
    if (suivis.has(adresse)) envoyerDirect({ adresse, direct })
  })
  // Le Claude d'un panneau a changé : sa vue est relevée tout de suite.
  agents.surChangement(() => {
    for (const s of suivis.values()) s.reveil?.()
  })
  const requete = <T>(methode: string, params: object): Promise<T> => {
    if (!coeur.requetes) return Promise.reject(new Error('Déconnecté de herdr-core.'))
    return coeur.requetes.requete<T>(methode, params)
  }

  // La conversation d'un panneau d'agent : celle de son Claude lancé, sinon celle de
  // ses props (Claude pas encore relancé, ou piloté par un autre Berger).
  const sessionDuPanneau = (panneau: string): SessionLue | null => {
    const e = agents.etat(panneau)
    if (e) return sessionDeHote(e)
    const p = agents.props(panneau)
    // Pas de Claude lancé : tout ce qu'un Claude d'avant faisait en arrière-plan
    // (commandes, sous-agents) est mort avec lui.
    return p?.session
      ? {
          dossier: p.compte,
          id: p.session,
          travail: p.dossier,
          version: null,
          debut: Date.now()
        }
      : null
  }

  const relever = async (adresse: string, s: Suivi): Promise<void> => {
    const panneau = panneauDeAdresse(adresse)
    if (!panneau) return
    let pilote: Pilote = null
    let pilotePar: string | null = null
    const props = agents.props(panneau)
    if (props) {
      pilote = agents.proprietaire(panneau) ? 'hote' : 'lecture'
      if (pilote === 'lecture') pilotePar = props.berger
    }
    const etatHote = agents.etat(panneau)
    const session = sessionDuPanneau(panneau)
    let remise = s.premier
    const cle = session
      ? `${session.dossier}/${session.id}${session.coupe ? `#${session.coupe}` : ''}`
      : null
    // Autre session (`/clear`, `/resume`, Claude relancé) : on repart de zéro.
    if (cle !== s.session || s.premier) {
      Object.assign(s, {
        session: cle,
        fichier: null,
        position: 0,
        reste: Buffer.alloc(0),
        journal: { dernier: 0 },
        coupeAtteinte: false
      })
      s.elements.clear()
      remise = true
    }
    if (session && !s.fichier) s.fichier = await journalDe(session)
    let lignes: string[] = []
    if (s.fichier) {
      const c = couperLignes(await nouvellesLignes(s), session?.coupe ?? null, s.coupeAtteinte)
      s.coupeAtteinte = c.atteinte
      lignes = c.lignes
    }
    let elements = s.fichier ? lireEntrees(s.elements, lignes, { suivi: s.journal }) : []
    if (remise) elements = [...s.elements.values()].slice(-ELEMENTS_MAX)
    const jetons = jetonsDuTour(s.journal)
    const artefact = artefactLie(s.journal)
    let jauges: Jauges | null = null
    if (etatHote) {
      jauges = jaugesDeHote(etatHote)
      if (jauges.dossier) jauges.dossier = dossierAffiche(jauges.dossier, homedir())
    }
    const sousAgents = s.fichier ? await sousAgentsDe(s.fichier, session?.debut ?? null) : []
    const fonds = session ? commandesEnCours(s.journal.fonds, session.debut) : []
    const miseAJour = session ? miseAJourDispo(session.version, await versionInstallee()) : null
    if (suivis.get(adresse) !== s) return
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
      travaille: !!etatHote && (etatHote.travaille || !!etatHote.demande),
      demande: etatHote?.demande ?? null,
      mode: etatHote?.mode ?? null,
      modele: etatHote?.modele ?? null,
      effort: etatHote?.effort ?? null,
      reflexion: etatHote?.reflexion ?? null,
      jauges,
      suggestion: etatHote?.suggestion ?? null,
      pilotePar,
      erreur: etatHote?.erreur ?? null
    }
    const derniere = JSON.stringify({ ...envoi, elements: null, remise: null })
    if (!remise && !elements.length && derniere === s.derniere) return
    Object.assign(s, { derniere, premier: false })
    envoyer(envoi)
  }

  // Une boucle par panneau suivi ; elle s'arrête quand il n'est plus suivi. Un
  // changement de son Claude la réveille tout de suite.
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
  }

  ipcMain.on('berger:agent-suivre', (_e, { adresse }: { adresse: string }) => {
    if (typeof adresse !== 'string' || !/^agent:[\w-]+$/.test(adresse)) return
    const s: Suivi = {
      derniere: '',
      session: null,
      fichier: null,
      position: 0,
      reste: Buffer.alloc(0),
      elements: new Map(),
      journal: { dernier: 0 },
      premier: true,
      reveil: null,
      coupeAtteinte: false
    }
    suivis.set(adresse, s)
    void boucle(adresse, s)
    // Un panneau d'agent affiché a son Claude, comme Claude Code reprend sa session à
    // l'ouverture : en-tête, réglages et commandes en arrière-plan sont ceux du vrai.
    const panneau = panneauDeAdresse(adresse)
    if (panneau) agents.lancer(panneau)
    const direct = panneau ? agents.direct(panneau) : null
    if (direct) envoyerDirect({ adresse, direct })
  })
  ipcMain.on('berger:agent-oublier', (_e, { adresse }: { adresse: string }) => {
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

  // Un ordre au Claude d'un panneau d'agent (lancé au besoin).
  type SansN<T> = T extends unknown ? Omit<T, 'n'> : never
  let numero = 0
  const ordre = async (adresse: string, o: SansN<Ordre>): Promise<unknown> => {
    const panneau = panneauDeAdresse(adresse)
    if (!panneau) throw new Error('Pas un panneau d’agent.')
    const r: Nouvelle = await agents.ordre(panneau, { ...o, n: ++numero } as Ordre)
    if (r.type !== 'resultat') throw new Error('Réponse inattendue.')
    if (!r.ok) throw new Error(r.erreur)
    return r.valeur
  }

  // `images` : les chemins des images jointes, envoyées aussi comme images quand Claude
  // peut les voir (leur chemin reste dans le texte).
  ipcMain.handle('berger:agent-envoyer', (_e, { adresse, texte, images }) =>
    repondre(async () => {
      if (typeof texte !== 'string' || !texte.trim()) throw new Error('Message vide.')
      const chemins = Array.isArray(images)
        ? images.filter((c): c is string => typeof c === 'string' && c.startsWith('/'))
        : []
      const blocs = await imagesAEnvoyer(chemins, {
        taille: async (c) => (await stat(c)).size,
        base64: async (c) => (await readFile(c)).toString('base64')
      })
      await ordre(adresse, { type: 'envoyer', texte, ...(blocs.length ? { images: blocs } : {}) })
    })
  )
  // Une commande ou un sous-agent qui bloque le tour passe en arrière-plan (`outil` :
  // son tool_use_id ; sans lui, tout ce qui bloque, comme ⌃B dans Claude Code).
  ipcMain.handle('berger:agent-arriere-plan', async (_e, { adresse, outil }) => {
    try {
      const valeur = await ordre(adresse, {
        type: 'arriere-plan',
        ...(typeof outil === 'string' && outil ? { outil } : {})
      })
      return { ok: true, valeur: valeur === true }
    } catch (e) {
      return { erreur: (e as Error).message }
    }
  })
  ipcMain.handle('berger:agent-arreter', (_e, { adresse }) =>
    repondre(() => ordre(adresse, { type: 'arreter' }))
  )
  ipcMain.handle('berger:agent-repondre', (_e, { adresse, id, reponse }) =>
    repondre(() => ordre(adresse, { type: 'repondre', id, reponse }))
  )
  ipcMain.handle('berger:agent-regler', (_e, { adresse, quoi, valeur }) =>
    repondre(() => ordre(adresse, { type: 'regler', quoi, valeur }))
  )
  // Les écrans de la vue (`/mcp`, `/agents`, `/context`, `/cost`, `/status`) : les données
  // du SDK, Claude lancé au besoin.
  ipcMain.handle('berger:agent-ecran', async (_e, { adresse, quoi }) => {
    try {
      if (!ECRANS.includes(quoi)) throw new Error('Écran inconnu.')
      const valeur = await ordre(adresse, { type: 'ecran', quoi })
      if (quoi === 'statut' && valeur && typeof valeur === 'object') {
        const v = valeur as Record<string, unknown>
        for (const k of ['dossier', 'compteDossier'])
          if (typeof v[k] === 'string') v[k] = dossierAffiche(v[k] as string, homedir())
      }
      return { ok: true, valeur }
    } catch (e) {
      return { erreur: (e as Error).message }
    }
  })
  ipcMain.handle('berger:agent-mcp', (_e, { adresse, action, serveur }) =>
    repondre(async () => {
      if (!ACTIONS_MCP.includes(action) || typeof serveur !== 'string' || !serveur)
        throw new Error('Demande inconnue.')
      await ordre(adresse, { type: 'mcp', action, serveur })
    })
  )
  // `/reload` : skills, plugins et styles de réponse relus sans relancer Claude.
  ipcMain.handle('berger:agent-recharger', async (_e, { adresse }) => {
    try {
      return { ok: true, valeur: await ordre(adresse, { type: 'recharger' }) }
    } catch (e) {
      return { erreur: (e as Error).message }
    }
  })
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
  // Arrête une commande en arrière-plan, par le SDK (`stopTask`). Claude Code note alors
  // sa fin, et sa ligne s'en va.
  ipcMain.handle('berger:agent-fond-arreter', (_e, { adresse, id }) =>
    repondre(async () => {
      const fond = typeof id === 'string' ? suivis.get(adresse)?.journal.fonds?.[id] : undefined
      if (!fond || !/\/tasks\/[\w-]+\.output$/.test(fond.sortie))
        throw new Error('Commande inconnue.')
      await ordre(adresse, { type: 'arreter-fond', tache: id })
    })
  )
  // Les commandes de la session : celles du Claude lancé d'un panneau d'agent, sinon
  // celles lues sur le disque (lister ne lance pas Claude).
  ipcMain.handle('berger:agent-commandes', async (_e, { adresse }) => {
    try {
      const panneau = panneauDeAdresse(adresse)
      if (panneau && agents.etat(panneau))
        return reunir(INTEGREES, commandesDeHote(await ordre(adresse, { type: 'commandes' })))
      const p = panneau ? agents.props(panneau) : null
      if (!panneau || !p) return INTEGREES
      const s = sessionDuPanneau(panneau)
      return await listerCommandes(p.compte, p.dossier, s ? await journalDe(s) : null)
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
  // `/restart` et la pastille de mise à jour : le Claude du panneau d'agent est relancé
  // sur la même conversation.
  ipcMain.handle('berger:agent-relancer', (_e, { adresse }) =>
    repondre(() => ordre(adresse, { type: 'relancer' }))
  )
  // « Ouvrir dans le terminal » : le Claude du panneau d'agent, au repos, s'arrête ; le
  // panneau devient un terminal où le vrai Claude Code reprend la conversation.
  ipcMain.handle('berger:agent-vers-terminal', async (_e, { adresse }) => {
    try {
      const panneau = panneauDeAdresse(adresse)
      const p = panneau ? agents.props(panneau) : null
      if (!panneau || !p) throw new Error('Panneau d’agent inconnu.')
      if (!agents.proprietaire(panneau))
        throw new Error(`Ce panneau est piloté par un autre Berger (${p.berger}).`)
      const e = agents.etat(panneau)
      if (e?.travaille || e?.demande) throw new Error('Claude doit être au repos.')
      const session = e ? e.session : p.session
      await agents.arreter(panneau)
      const terminal = await versTerminal(panneau, p.dossier)
      const c: Compte = { nom: '', dossier: p.compte }
      await apresLeShell(
        terminal,
        session ? commandeReprise(c, homedir(), session) : commandeLancement(c, homedir())
      )
      return { ok: true, terminal }
    } catch (e) {
      return { erreur: (e as Error).message }
    }
  })
  // La session de ce panneau d'agent ; échoue sinon.
  const sessionIci = (adresse: string): SessionLue => {
    const panneau = panneauDeAdresse(adresse)
    const p = panneau ? agents.props(panneau) : null
    if (!panneau || !p) throw new Error('Panneau d’agent inconnu.')
    // `/clear` : pas encore de conversation, mais le compte et le dossier sont là.
    return (
      sessionDuPanneau(panneau) ?? {
        dossier: p.compte,
        id: '',
        travail: p.dossier,
        version: null,
        debut: null
      }
    )
  }
  // `/resume` : les conversations du même compte et du même dossier.
  const dossierConversations = async (s: SessionLue): Promise<string> => {
    const d = dossierJournaux(s.dossier, s.id ? await journalDe(s) : null, s.travail)
    if (!d) throw new Error('Dossier de la session introuvable.')
    return d
  }
  ipcMain.handle('berger:agent-conversations', async (_e, { adresse }) => {
    try {
      const s = sessionIci(adresse)
      return { conversations: await conversationsDe(await dossierConversations(s), s.id) }
    } catch (e) {
      return { erreur: (e as Error).message }
    }
  })
  // L'identifiant doit être dans la liste du dossier : rien d'autre n'est repris (ni tapé).
  ipcMain.handle('berger:agent-changer-conversation', (_e, { adresse, id }) =>
    repondre(async () => {
      const s = sessionIci(adresse)
      const liste = await conversationsDe(await dossierConversations(s), s.id)
      if (typeof id !== 'string' || !liste.some((c) => c.id === id))
        throw new Error('Cette conversation n’est plus là.')
      await ordre(adresse, { type: 'reprendre', session: id })
    })
  )
  // `/clear` : une conversation neuve.
  ipcMain.handle('berger:agent-nouvelle', (_e, { adresse }) =>
    repondre(() => ordre(adresse, { type: 'nouvelle' }))
  )
  // Retour en arrière (double Échap) : ce que les fichiers deviendraient, puis le retour.
  const estUuid = (m: unknown): m is string => typeof m === 'string' && /^[\w-]+$/.test(m)
  ipcMain.handle('berger:agent-retour-apercu', async (_e, { adresse, message }) => {
    try {
      if (!estUuid(message)) throw new Error('Message inconnu.')
      return { ok: true, valeur: await ordre(adresse, { type: 'apercu-retour', message }) }
    } catch (e) {
      return { erreur: (e as Error).message }
    }
  })
  // Le point de coupure : l'entrée du journal juste avant le message (null : le premier).
  const pointDuJournal = async (adresse: string, message: string): Promise<string | null> => {
    const s = sessionIci(adresse)
    const journal = s.id ? await journalDe(s) : null
    if (!journal) throw new Error('Conversation introuvable.')
    const lignes = (await readFile(journal, 'utf8')).split('\n').flatMap((l) => {
      try {
        return [JSON.parse(l) as unknown]
      } catch {
        return []
      }
    })
    if (!lignes.some((l) => (l as { uuid?: unknown } | null)?.uuid === message))
      throw new Error('Ce message n’est plus dans la conversation.')
    return pointDeRetour(lignes, message)
  }
  ipcMain.handle('berger:agent-retour', async (_e, { adresse, message, quoi }) => {
    try {
      if (!estUuid(message) || !['les-deux', 'conversation', 'code'].includes(quoi))
        throw new Error('Demande inconnue.')
      const q = quoi as QuoiRetour
      // Le point d'abord : rien n'est touché si le message n'est plus là.
      const point = q === 'code' ? null : await pointDuJournal(adresse, message)
      await enchainerRetour(q, {
        code: async () => (await ordre(adresse, { type: 'retour-code', message })) as ApercuRetour,
        conversation: async () =>
          void (await ordre(adresse, { type: 'retour-conversation', point }))
      })
      return { ok: true }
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
      const s = sessionIci(adresse)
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
      const s = sessionIci(adresse)
      await changerRegle(s.dossier, travailDe(s), action, genre, regle, portee)
    })
  )
}
