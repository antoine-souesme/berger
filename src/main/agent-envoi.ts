// Ce que la vue agent écrit dans un terminal : jamais à l'aveugle. Seulement des
// commandes au shell (lancer l'hôte, reprendre en terminal) et `/exit` à un Claude
// lancé en terminal ; tout le reste passe par l'hôte.
import { estHote, lancementEnCours, shellLibre } from '../shared/comptes'
import { lireChampClaude } from '../shared/ecran-agent'

export type Requete = <T>(methode: string, params: object) => Promise<T>
export type Session = { dossier: string; id: string }
export type SessionDe = (pid: number) => Promise<Session | null>

// Une connexion à herdr-core pour un seul envoi : la fermer l'annule.
export type OuvrirEnvoi = () => Promise<{ requete: Requete; fermer: () => void }>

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

// Les écritures d'un même terminal partent l'une après l'autre, dans l'ordre où
// elles ont été demandées : une vérification plus lente ne laisse pas doubler.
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
