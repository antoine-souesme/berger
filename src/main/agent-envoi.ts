// Ce que la vue agent écrit dans un terminal : jamais à l'aveugle.
import { estHote, lancementEnCours, shellLibre } from '../shared/comptes'
import { lireChoix, memeChoix, sansCurseur, type Choix } from '../shared/conversation'
import { lireChampClaude } from '../shared/ecran-agent'
import { lirePanneauUsage, type PanneauUsage } from '../shared/jauges'

export type Requete = <T>(methode: string, params: object) => Promise<T>
export type Session = { dossier: string; id: string }
export type SessionDe = (pid: number) => Promise<Session | null>

// Une connexion à herdr-core pour un seul envoi : la fermer l'annule.
export type OuvrirEnvoi = () => Promise<{ requete: Requete; fermer: () => void }>

const estRefus = (e: unknown): boolean => (e as { kind?: string }).kind === 'status_mismatch'

const SURVEILLANCE = 150

// Le core attend que le terminal soit calme (3 s, jusqu'à 60 s s'il y a un
// brouillon) avant d'y écrire : tant qu'il attend, `verifier` est rejoué, et
// l'envoi est annulé dès qu'il échoue.
async function ecrire(
  ouvrir: OuvrirEnvoi,
  verifier: () => Promise<unknown>,
  methode: string,
  params: object
): Promise<void> {
  const envoi = await ouvrir()
  let fini = false
  let raison: unknown = null
  const surveiller = async (): Promise<void> => {
    for (;;) {
      await new Promise((ok) => setTimeout(ok, SURVEILLANCE))
      if (fini) return
      try {
        await verifier()
      } catch (e) {
        if (fini) return
        raison = e
        envoi.fermer()
        return
      }
    }
  }
  void surveiller()
  try {
    await envoi.requete(methode, params)
  } catch (e) {
    throw raison ?? e
  } finally {
    fini = true
    envoi.fermer()
  }
}

// L'état de Claude Code dans ce terminal ; échoue s'il n'y tourne plus.
export async function etatDeClaude(
  requete: Requete,
  sessionDe: SessionDe,
  adresse: string
): Promise<string> {
  const t = await requete<{
    foreground?: { pid: number; argv?: string[] } | null
    status?: { state?: string } | null
  }>('terminal.get', { terminal: adresse })
  const etat = t.status?.state
  // La confiance du dossier est demandée avant que la session n'existe.
  const demarre = etat === 'blocked' && t.foreground?.argv?.[0]?.split('/').pop() === 'claude'
  if (!t.foreground || !etat || (!demarre && !(await sessionDe(t.foreground.pid))))
    throw new Error('Claude Code ne tourne plus dans ce terminal.')
  return etat
}

async function lireChamp(
  requete: Requete,
  adresse: string
): Promise<{ texte: string; file: boolean } | null> {
  const { text } = await requete<{ text: string }>('terminal.read', { terminal: adresse, lines: 0 })
  return lireChampClaude(text)
}

// Chaque ligne est effacée, puis jointe à la précédente. Faux si le champ
// n'a pas pu être vidé.
async function viderChamp(
  requete: Requete,
  adresse: string,
  ouvrir: OuvrirEnvoi
): Promise<boolean> {
  for (let essai = 0; essai < 3; essai++) {
    const champ = await lireChamp(requete, adresse)
    if (champ && !champ.texte) return true
    const n = (champ?.texte ?? '').split('\n').length
    await ecrire(ouvrir, async () => {}, 'terminal.keys', {
      terminal: adresse,
      keys: Array.from({ length: n }, () => ['ctrl+u', 'backspace']).flat()
    })
    await new Promise((ok) => setTimeout(ok, 150))
  }
  return false
}

// La touche d'arrêt n'est pas pour un shell. Coupé avant d'avoir répondu,
// Claude remet le message dans son champ : il est rendu, et le champ vidé pour
// que le prochain message ne s'y colle pas.
export function arreterTour(
  requete: Requete,
  sessionDe: SessionDe,
  adresse: string,
  ouvrir: OuvrirEnvoi
): Promise<string> {
  return aLaSuite(adresse, async () => {
    await etatDeClaude(requete, sessionDe, adresse)
    await requete('terminal.interrupt', { terminal: adresse, timeout: 3 })
    let rendu = ''
    for (const fin = Date.now() + 600; Date.now() < fin && !rendu;) {
      await new Promise((ok) => setTimeout(ok, 100))
      const champ = await lireChamp(requete, adresse)
      if (champ && !champ.file) rendu = champ.texte.trim()
    }
    if (rendu && !(await viderChamp(requete, adresse, ouvrir)))
      throw new Error('Le message coupé est resté dans le champ du terminal : efface-le là-bas.')
    return rendu
  })
}

// Claude a pu se fermer : ne jamais taper un message dans un shell. Un état qui
// a seulement changé (Claude vient de finir) est revérifié depuis le début.
// Les messages d'un même terminal partent l'un après l'autre, dans l'ordre où
// ils ont été envoyés : une vérification plus lente ne laisse pas doubler.
const files = new Map<string, Promise<unknown>>()

function aLaSuite<T>(adresse: string, faire: () => Promise<T>): Promise<T> {
  const avant = files.get(adresse) ?? Promise.resolve()
  const envoi = avant.catch(() => {}).then(faire)
  const suite = envoi.catch(() => {})
  files.set(adresse, suite)
  void suite.then(() => {
    if (files.get(adresse) === suite) files.delete(adresse)
  })
  return envoi
}

export function envoyerMessage(
  requete: Requete,
  sessionDe: SessionDe,
  adresse: string,
  texte: string,
  ouvrir: OuvrirEnvoi
): Promise<void> {
  return aLaSuite(adresse, () => taperMessage(requete, sessionDe, adresse, texte, ouvrir))
}

// Les messages en file chez Claude reviennent dans son champ par ↑, puis le
// champ est vidé : rendus ici, ils ne partiront plus. Rend leur texte.
export function reprendreFile(
  requete: Requete,
  sessionDe: SessionDe,
  adresse: string,
  ouvrir: OuvrirEnvoi
): Promise<string> {
  return aLaSuite(adresse, async () => {
    const parti = new Error('Ce message est déjà parti.')
    const lire = (): ReturnType<typeof lireChamp> => lireChamp(requete, adresse)
    // Claude a fini : la file part toute seule, ↑ rappellerait un ancien message.
    const verifier = async (): Promise<void> => {
      if ((await etatDeClaude(requete, sessionDe, adresse)) !== 'working') throw parti
    }
    await verifier()
    if (!(await lire())?.file) throw parti
    await ecrire(ouvrir, verifier, 'terminal.keys', { terminal: adresse, keys: ['up'] })
    let repris = ''
    for (const fin = Date.now() + 1500; Date.now() < fin && !repris;) {
      await new Promise((ok) => setTimeout(ok, 100))
      repris = (await lire())?.texte ?? ''
    }
    if (!repris) throw parti
    if (await viderChamp(requete, adresse, ouvrir)) return repris
    throw new Error('Le message est revenu dans le champ du terminal : efface-le là-bas.')
  })
}

// ctrl+enter dans le champ vide de Claude : son tour s'arrête et toute sa file
// part tout de suite. Passe après les messages envoyés avant ; rend faux s'il
// n'y avait rien à forcer (Claude au repos, ou file déjà partie).
export function forcerFile(
  requete: Requete,
  sessionDe: SessionDe,
  adresse: string,
  ouvrir: OuvrirEnvoi
): Promise<boolean> {
  return aLaSuite(adresse, async () => {
    const travaille = async (): Promise<boolean> =>
      (await etatDeClaude(requete, sessionDe, adresse)) === 'working'
    // Un message tout juste tapé met un instant à se montrer en file.
    for (const fin = Date.now() + 1500; ;) {
      if (!(await travaille())) return false
      const champ = await lireChamp(requete, adresse)
      if (champ?.file && !champ.texte) break
      if (Date.now() >= fin) return false
      await new Promise((ok) => setTimeout(ok, 100))
    }
    await ecrire(
      ouvrir,
      async () => {
        if (!(await travaille())) throw new Error('Ce message est déjà parti.')
      },
      'terminal.keys',
      { terminal: adresse, keys: ['ctrl+enter'] }
    )
    return true
  })
}

async function taperMessage(
  requete: Requete,
  sessionDe: SessionDe,
  adresse: string,
  texte: string,
  ouvrir: OuvrirEnvoi
): Promise<void> {
  const verifier = (): Promise<string> => etatDeClaude(requete, sessionDe, adresse)
  for (let essai = 0; ; essai++) {
    const etat = await verifier()
    if (etat === 'blocked') throw new Error('Claude attend d’abord ta réponse.')
    // Le core revérifie lui-même ces deux états au moment de taper.
    const si = etat === 'idle' || etat === 'working' ? { if: etat } : {}
    try {
      await ecrire(ouvrir, verifier, 'terminal.send', { terminal: adresse, text: texte, ...si })
      return
    } catch (e) {
      if (!estRefus(e) || essai >= 2) throw e
    }
  }
}

// L'écran est relu juste avant, et tant que le core attend : on ne répond qu'au
// choix qui a été montré.
export async function repondreChoix(
  requete: Requete,
  sessionDe: SessionDe,
  adresse: string,
  choix: Choix,
  touche: string,
  ouvrir: OuvrirEnvoi,
  texte?: string // une réponse libre, écrite dans l'option « Type something. »
): Promise<void> {
  // Le curseur est sur l'option libre : le texte s'y colle et part avec Entrée
  // (forcé : Claude attend une réponse, il n'est pas au repos).
  const ecrireLibre = async (): Promise<void> => {
    await new Promise((ok) => setTimeout(ok, 300))
    // La question disparaît dès la réponse partie : rien à vérifier pendant l'envoi.
    await ecrire(ouvrir, async () => {}, 'terminal.send', {
      terminal: adresse,
      text: texte,
      force: true
    })
  }
  const lire = async (): Promise<Choix> => {
    // Claude a pu se fermer en laissant l'ancien choix à l'écran. L'état
    // « bloqué » du core lâche parfois un instant alors que la question est
    // encore là : on lui laisse une seconde et demie pour revenir.
    for (let fin = Date.now() + 1500; ;) {
      if ((await etatDeClaude(requete, sessionDe, adresse)) === 'blocked') break
      if (Date.now() >= fin) throw new Error('Ce choix a changé : vérifie-le.')
      await new Promise((ok) => setTimeout(ok, 150))
    }
    // L'écran seul : lire l'historique ferait défiler le programme.
    const { text } = await requete<{ text: string }>('terminal.read', {
      terminal: adresse,
      lines: 0
    })
    const actuel = lireChoix(text)
    if (!actuel || !memeChoix(sansCurseur(actuel), sansCurseur(choix)))
      throw new Error('Ce choix a changé : vérifie-le.')
    return actuel
  }
  const actuel = await lire()
  const i = actuel.options.findIndex((o) => o.touche === touche)
  // Des cases : « → » passe à la suite.
  if (i < 0 && !(actuel.cases && touche === 'right')) throw new Error('Choix inconnu.')
  const verifier = lire
  if (actuel.curseur !== undefined) {
    // Sans numéros : le curseur va sur l'option, puis Entrée une fois qu'il y est.
    // Une flèche peut se perdre quand l'écran vient de s'afficher : on relit, puis on reprend.
    for (let essai = 0, ici = actuel.curseur; ici !== i; essai++) {
      if (essai >= 3) throw new Error('Ce choix n’a pas répondu : fais-le dans le terminal.')
      await ecrire(ouvrir, verifier, 'terminal.keys', {
        terminal: adresse,
        keys: Array<string>(Math.abs(i - ici)).fill(i > ici ? 'down' : 'up')
      })
      for (const fin = Date.now() + 1000; Date.now() < fin;) {
        ici = (await lire()).curseur ?? -1
        if (ici === i) break
        await new Promise((ok) => setTimeout(ok, 100))
      }
      if (ici < 0) throw new Error('Ce choix a changé : vérifie-le.')
    }
    if (texte !== undefined) return ecrireLibre()
    await ecrire(ouvrir, verifier, 'terminal.keys', { terminal: adresse, keys: ['enter'] })
    return
  }
  await ecrire(ouvrir, verifier, 'terminal.keys', { terminal: adresse, keys: [touche] })
  if (texte !== undefined) await ecrireLibre()
}

type FicheShell = { pid: number; foreground?: { pid: number; cwd?: string } | null }

// Un terminal dont le shell attend à son invite, sans texte commencé.
export async function shellPret(requete: Requete, adresse: string): Promise<boolean> {
  const t = await requete<FicheShell>('terminal.get', { terminal: adresse })
  if (!t.foreground || t.foreground.pid !== t.pid) return false
  const { text } = await requete<{ text: string }>('terminal.read', { terminal: adresse, lines: 0 })
  return shellLibre(t, text)
}

// Lance Claude Code : le shell est revérifié juste avant, puis tant que le core
// attend pour taper. Une fois la commande à l'écran ou lancée, plus rien à annuler.
export async function lancerClaude(
  requete: Requete,
  adresse: string,
  commande: string,
  ouvrir: OuvrirEnvoi
): Promise<void> {
  const occupe = new Error('Le terminal est occupé : rien n’a été tapé.')
  if (!(await shellPret(requete, adresse))) throw occupe
  let vue = false
  const verifier = async (): Promise<void> => {
    const t = await requete<FicheShell & { foreground?: { argv?: string[] } | null }>(
      'terminal.get',
      { terminal: adresse }
    )
    const nom = t.foreground?.argv?.[0]?.split('/').pop()
    if (nom === 'claude' || estHote(t.foreground?.argv)) return
    const { text } = await requete<{ text: string }>('terminal.read', {
      terminal: adresse,
      lines: 0
    })
    if (lancementEnCours(text, commande)) {
      vue = true
      return
    }
    // Notre commande vue tapée, puis l'écran a changé : elle est partie (le premier
    // plan du core peut encore donner le shell un instant).
    if (vue) return
    if (!shellLibre(t, text)) {
      if (process.env['BERGER_TRACE'])
        console.error(
          '[berger] launch check:',
          JSON.stringify(t.foreground),
          JSON.stringify(text.slice(-300))
        )
      throw occupe
    }
  }
  await ecrire(ouvrir, verifier, 'terminal.send', { terminal: adresse, text: commande })
}

// Relance Claude Code dans le même terminal en gardant la session (une mise à
// jour installée est alors prise) : `/exit` tapé dans Claude au repos, champ
// vide ; puis, une fois le shell revenu à son invite, la commande de reprise.
export function relancerClaude(
  requete: Requete,
  sessionDe: SessionDe,
  adresse: string,
  commande: (s: Session) => string,
  ouvrir: OuvrirEnvoi,
  suggestion: string | null = null, // grisée dans le champ, vue par la fenêtre
  attente = 10_000
): Promise<void> {
  return aLaSuite(adresse, async () => {
    const t = await requete<{ foreground?: { pid: number } | null }>('terminal.get', {
      terminal: adresse
    })
    const session = t.foreground ? await sessionDe(t.foreground.pid) : null
    if (!session) throw new Error('Claude Code ne tourne plus dans ce terminal.')
    const aLaReprise = commande(session)
    const sessionDeIci = async (): Promise<Session | null> => {
      const f = await requete<{ foreground?: { pid: number } | null }>('terminal.get', {
        terminal: adresse
      })
      return f.foreground ? sessionDe(f.foreground.pid) : null
    }
    // Au repos : `idle`, ou `done` juste après un tour.
    const verifier = async (): Promise<string> => {
      const etat = await etatDeClaude(requete, sessionDe, adresse)
      if (etat !== 'idle' && etat !== 'done')
        throw new Error('Claude doit être au repos pour être relancé.')
      return etat
    }
    // Vide, ou seulement la suggestion grisée de Claude (`/exit` la remplace).
    const verifierChamp = async (aussi?: string): Promise<void> => {
      const champ = await lireChamp(requete, adresse)
      const texte = champ?.texte.replace(/\s+/g, ' ').trim() ?? ''
      const libre = champ && !champ.file && (!texte || texte === suggestion || texte === aussi)
      if (!libre) throw new Error('Le champ du terminal n’est pas vide : efface-le là-bas.')
    }
    const etat = await verifier()
    await verifierChamp()
    // Tant que le core attend pour taper, tout est revérifié ; Claude déjà
    // fermé par `/exit` (le shell est revenu) n'est pas un échec.
    const pendant = async (): Promise<void> => {
      if (await shellPret(requete, adresse)) return
      // Claude en train de se fermer (sa session est déjà partie) : c'est le but.
      if (!(await sessionDeIci())) return
      await verifier()
      await verifierChamp('/exit')
    }
    await ecrire(ouvrir, pendant, 'terminal.send', {
      terminal: adresse,
      text: '/exit',
      // Le core ne revérifie que `idle` ; `done` l'est par `verifier`.
      ...(etat === 'idle' ? { if: 'idle' } : {})
    })
    for (const fin = Date.now() + attente; !(await shellPret(requete, adresse));) {
      if (Date.now() >= fin)
        throw new Error('Claude Code ne s’est pas fermé : regarde le terminal.')
      await new Promise((ok) => setTimeout(ok, 200))
    }
    await lancerClaude(requete, adresse, aLaReprise, ouvrir)
  })
}

// Passe Claude Code sur une autre conversation du même dossier : `/resume <id>`
// tapé dans Claude au repos, champ vide (ou seulement sa suggestion grisée).
export function changerConversation(
  requete: Requete,
  sessionDe: SessionDe,
  adresse: string,
  id: string,
  ouvrir: OuvrirEnvoi,
  suggestion: string | null = null
): Promise<void> {
  if (!/^[\w-]+$/.test(id)) return Promise.reject(new Error('Conversation inconnue.'))
  return aLaSuite(adresse, async () => {
    const verifier = async (): Promise<string> => {
      const etat = await etatDeClaude(requete, sessionDe, adresse)
      if (etat !== 'idle' && etat !== 'done')
        throw new Error('Claude doit être au repos pour changer de conversation.')
      const champ = await lireChamp(requete, adresse)
      const texte = champ?.texte.replace(/\s+/g, ' ').trim() ?? ''
      // Notre commande en train d'être tapée n'est pas un brouillon.
      const permis = [suggestion, `/resume ${id}`]
      if (!champ || champ.file || (texte && !permis.includes(texte)))
        throw new Error('Le champ du terminal n’est pas vide : efface-le là-bas.')
      return etat
    }
    const etat = await verifier()
    await ecrire(ouvrir, verifier, 'terminal.send', {
      terminal: adresse,
      text: `/resume ${id}`,
      ...(etat === 'idle' ? { if: 'idle' } : {})
    })
  })
}

// `/usage` tapé dans Claude au repos, champ vide : son panneau est lu une fois
// complet (l'écran ne bouge plus), puis refermé par Échap.
export function releverUsage(
  requete: Requete,
  sessionDe: SessionDe,
  adresse: string,
  ouvrir: OuvrirEnvoi,
  suggestion: string | null = null
): Promise<PanneauUsage> {
  const lire = async (): Promise<string> =>
    (await requete<{ text: string }>('terminal.read', { terminal: adresse, lines: 0 })).text
  return aLaSuite(adresse, async () => {
    // Une fois `/usage` parti, son panneau cache le champ : ce n'est pas une erreur.
    const verifier = async (parti = false): Promise<string> => {
      const etat = await etatDeClaude(requete, sessionDe, adresse)
      if (etat !== 'idle' && etat !== 'done')
        throw new Error('Claude doit être au repos pour lire ses limites.')
      const ecran = await lire()
      const champ = lireChampClaude(ecran)
      if (parti && !champ && lirePanneauUsage(ecran)) return etat
      const texte = champ?.texte.replace(/\s+/g, ' ').trim() ?? ''
      if (!champ || champ.file || (texte && ![suggestion, '/usage'].includes(texte)))
        throw new Error('Le champ du terminal n’est pas vide : efface-le là-bas.')
      return etat
    }
    const etat = await verifier()
    await ecrire(ouvrir, () => verifier(true), 'terminal.send', {
      terminal: adresse,
      text: '/usage',
      ...(etat === 'idle' ? { if: 'idle' } : {})
    })
    // Les limites arrivent d'abord, le détail de ce qui consomme ensuite.
    let usage: PanneauUsage | null = null
    let avant = ''
    let stable = 0
    for (const fin = Date.now() + 10_000; Date.now() < fin && stable < 3;) {
      await new Promise((ok) => setTimeout(ok, 250))
      const ecran = await lire()
      const lu = lirePanneauUsage(ecran)
      stable = lu && ecran === avant ? stable + 1 : 0
      if (lu) usage = lu
      avant = ecran
    }
    // Le panneau est refermé même si on n'a rien pu y lire.
    for (let essai = 0; essai < 3; essai++) {
      const ecran = await lire()
      if (lireChampClaude(ecran) && !lirePanneauUsage(ecran)) break
      await requete('terminal.keys', { terminal: adresse, keys: ['esc'] })
      await new Promise((ok) => setTimeout(ok, 300))
    }
    if (!usage) throw new Error('Les limites ne se sont pas affichées : regarde le terminal.')
    return usage
  })
}
