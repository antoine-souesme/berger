// Ce que Berger tape dans un terminal pour « Ouvrir dans le terminal » d'un panneau
// d'agent : la commande qui lance (ou reprend) Claude Code, jamais à l'aveugle.
import { lancementEnCours, shellLibre } from '../shared/comptes'

export type Requete = <T>(methode: string, params: object) => Promise<T>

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
    if (nom === 'claude') return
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
