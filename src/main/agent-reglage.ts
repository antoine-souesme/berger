// Change le modèle, l'effort ou le mode d'une session de Claude Code par son
// terminal : chaque touche part après lecture de l'écran, jamais à l'aveugle.
// La vue donne le mode de l'hôte (`default`, `plan`…) et l'alias du modèle (`opus`).
import {
  EFFORTS,
  MODELES,
  MODES_PROPOSES,
  confirmeModele,
  lireEffort,
  listeOuverte,
  lireListeModeles,
  lireMode,
  modeEcranDe,
  versModele
} from '../shared/ecran-agent'
import {
  envoyerMessage,
  etatDeClaude,
  type OuvrirEnvoi,
  type Requete,
  type SessionDe
} from './agent-envoi'

export type Reglage = { quoi: 'modele' | 'effort' | 'mode'; valeur: string }

const PAS = 120
const inconnu = new Error('Claude Code n’a pas répondu comme prévu : fais-le dans le terminal.')

export async function reglerAgent(
  requete: Requete,
  sessionDe: SessionDe,
  adresse: string,
  { quoi, valeur }: Reglage,
  ouvrir: OuvrirEnvoi,
  delai = 4000
): Promise<void> {
  const lire = async (): Promise<string> =>
    (await requete<{ text: string }>('terminal.read', { terminal: adresse, lines: 0 })).text
  const touches = async (...keys: string[]): Promise<void> => {
    await etatDeClaude(requete, sessionDe, adresse)
    await requete('terminal.keys', { terminal: adresse, keys })
  }
  // Relit l'écran jusqu'à ce que `f` rende quelque chose.
  const attendre = async <T>(f: (ecran: string) => T | null | false): Promise<T> => {
    for (const fin = Date.now() + delai; ;) {
      const r = f(await lire())
      if (r) return r
      if (Date.now() > fin) throw inconnu
      await new Promise((ok) => setTimeout(ok, PAS))
    }
  }
  const etat = await etatDeClaude(requete, sessionDe, adresse)
  if (etat === 'blocked') throw new Error('Claude attend d’abord ta réponse.')

  if (quoi === 'mode') {
    const voulu = modeEcranDe(valeur)
    if (!voulu || !MODES_PROPOSES.some((m) => m.id === valeur)) throw new Error('Mode inconnu.')
    const depart = lireMode(await lire())
    if (!depart) throw inconnu
    let ici = depart
    // Les modes tournent : un tour entier sans le trouver, il n'est pas proposé.
    while (ici !== voulu) {
      if ((await etatDeClaude(requete, sessionDe, adresse)) === 'blocked') throw inconnu
      await touches('shift+tab')
      const avant = ici
      ici = await attendre((e) => {
        const m = lireMode(e)
        return m !== avant && m
      })
      if (ici === depart) throw new Error('Cette session n’a pas ce mode.')
    }
    return
  }

  const connus = quoi === 'modele' ? MODELES.map((m) => m.valeur) : EFFORTS
  if (!connus.includes(valeur.toLowerCase())) throw new Error('Valeur inconnue.')
  if (etat === 'working') throw new Error('Attends que Claude ait fini.')
  await envoyerMessage(
    requete,
    sessionDe,
    adresse,
    quoi === 'modele' ? '/model' : '/effort',
    ouvrir
  )
  try {
    if (quoi === 'modele') {
      const liste = await attendre(lireListeModeles)
      const n = versModele(liste, valeur)
      if (n === null || !liste.session) throw new Error('Ce modèle n’est pas proposé.')
      if (n) await touches(...Array<string>(Math.abs(n)).fill(n > 0 ? 'down' : 'up'))
      await attendre((e) => {
        const l = lireListeModeles(e)
        return l && versModele(l, valeur) === 0
      })
      // « s » : pour cette session seulement.
      await touches('s')
      const suite = await attendre((e) =>
        confirmeModele(e, valeur) ? 'confirmer' : !listeOuverte(e) && 'fini'
      )
      if (suite === 'confirmer') await touches('enter')
    } else {
      const e = await attendre(lireEffort)
      const n = e.niveaux.indexOf(valeur) - e.niveaux.indexOf(e.niveau)
      if (!e.niveaux.includes(valeur) || !e.session)
        throw new Error('Cet effort n’est pas proposé pour ce modèle.')
      if (n) await touches(...Array<string>(Math.abs(n)).fill(n > 0 ? 'right' : 'left'))
      await attendre((x) => lireEffort(x)?.niveau === valeur)
      await touches('s')
    }
    await attendre((e) => !listeOuverte(e))
  } catch (e) {
    // Rien ne reste ouvert dans le terminal.
    if (listeOuverte(await lire().catch(() => ''))) await touches('esc').catch(() => {})
    throw e
  }
}
