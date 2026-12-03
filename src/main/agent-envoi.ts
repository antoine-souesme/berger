// Ce que la vue agent écrit dans un terminal : jamais à l'aveugle.
import { lancementEnCours, shellLibre } from '../shared/comptes'
import { lireChoix, memeChoix, type Choix } from '../shared/conversation'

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
async function etatDeClaude(
  requete: Requete,
  sessionDe: SessionDe,
  adresse: string
): Promise<string> {
  const t = await requete<{
    foreground?: { pid: number } | null
    status?: { state?: string } | null
  }>('terminal.get', { terminal: adresse })
  const etat = t.status?.state
  if (!t.foreground || !etat || !(await sessionDe(t.foreground.pid)))
    throw new Error('Claude Code ne tourne plus dans ce terminal.')
  return etat
}

// La touche d'arrêt n'est pas pour un shell.
export async function arreterTour(
  requete: Requete,
  sessionDe: SessionDe,
  adresse: string
): Promise<void> {
  await etatDeClaude(requete, sessionDe, adresse)
  await requete('terminal.interrupt', { terminal: adresse, timeout: 3 })
}

// Claude a pu se fermer : ne jamais taper un message dans un shell. Un état qui
// a seulement changé (Claude vient de finir) est revérifié depuis le début.
export async function envoyerMessage(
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
  ouvrir: OuvrirEnvoi
): Promise<void> {
  const verifier = async (): Promise<void> => {
    // Claude a pu se fermer en laissant l'ancien choix à l'écran.
    if ((await etatDeClaude(requete, sessionDe, adresse)) !== 'blocked')
      throw new Error('Ce choix a changé : vérifie-le.')
    // L'écran seul : lire l'historique ferait défiler le programme.
    const { text } = await requete<{ text: string }>('terminal.read', {
      terminal: adresse,
      lines: 0
    })
    const actuel = lireChoix(text)
    if (!actuel || !memeChoix(actuel, choix)) throw new Error('Ce choix a changé : vérifie-le.')
    if (!actuel.options.some((o) => o.touche === touche)) throw new Error('Choix inconnu.')
  }
  await verifier()
  await ecrire(ouvrir, verifier, 'terminal.keys', { terminal: adresse, keys: [touche] })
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
  const verifier = async (): Promise<void> => {
    const t = await requete<FicheShell & { foreground?: { argv?: string[] } | null }>(
      'terminal.get',
      { terminal: adresse }
    )
    if (t.foreground?.argv?.[0]?.split('/').pop() === 'claude') return
    const { text } = await requete<{ text: string }>('terminal.read', {
      terminal: adresse,
      lines: 0
    })
    if (!shellLibre(t, text) && !lancementEnCours(text, commande)) throw occupe
  }
  await ecrire(ouvrir, verifier, 'terminal.send', { terminal: adresse, text: commande })
}
