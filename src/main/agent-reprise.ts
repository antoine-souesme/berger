// `/resume` et `/permissions` de la vue agent : les conversations du dossier,
// lues sur le disque, et les règles des fichiers de réglages de Claude Code.
import { open, readFile, readdir, realpath, rename, stat, writeFile, mkdir } from 'fs/promises'
import { dirname, join } from 'path'
import { dossierDesJournaux, lireConversation, type Conversation } from '../shared/reprise'
import {
  ajouterRegle,
  lireRegles,
  retirerRegle,
  type Genre,
  type Portee,
  type Regle
} from '../shared/permissions'

const TETE = 64 * 1024
const QUEUE = 256 * 1024
const MAX = 200

async function lireMorceaux(chemin: string, taille: number): Promise<[string, string]> {
  const f = await open(chemin, 'r')
  try {
    const lire = async (debut: number, n: number): Promise<string> => {
      const t = Buffer.alloc(n)
      const { bytesRead } = await f.read(t, 0, n, debut)
      return t.subarray(0, bytesRead).toString('utf8')
    }
    const tete = await lire(0, Math.min(TETE, taille))
    const queue =
      taille > TETE
        ? await lire(Math.max(TETE, taille - QUEUE), Math.min(QUEUE, taille - TETE))
        : ''
    return [tete, queue]
  } finally {
    await f.close()
  }
}

// Le dossier des journaux d'une session : celui de son journal, sinon celui
// que Claude Code donne à son dossier de travail.
export function dossierJournaux(
  compte: string,
  journal: string | null,
  travail: string | null
): string | null {
  if (journal) return dirname(journal)
  return travail ? join(compte, 'projects', dossierDesJournaux(travail)) : null
}

// Les conversations du dossier, la plus récente en haut, sans `sauf`.
export async function conversationsDe(dossier: string, sauf: string): Promise<Conversation[]> {
  const noms = (await readdir(dossier).catch(() => [] as string[])).filter((n) =>
    /^[\w-]+\.jsonl$/.test(n)
  )
  const fiches = await Promise.all(
    noms.map(async (nom) => {
      const id = nom.slice(0, -'.jsonl'.length)
      if (id === sauf) return null
      const chemin = join(dossier, nom)
      const s = await stat(chemin).catch(() => null)
      return s?.isFile() ? { id, chemin, date: s.mtimeMs, taille: s.size } : null
    })
  )
  const recentes = fiches
    .filter((f) => f !== null)
    .sort((a, b) => b.date - a.date)
    .slice(0, MAX)
  const lues = await Promise.all(
    recentes.map(async (f) => {
      try {
        const c = lireConversation(...(await lireMorceaux(f.chemin, f.taille)))
        return c ? { id: f.id, date: f.date, ...c } : null
      } catch {
        return null
      }
    })
  )
  return lues.filter((c) => c !== null)
}

// Les trois fichiers de réglages, du plus proche au plus large.
export const fichiersReglages = (compte: string, travail: string): Record<Portee, string> => ({
  local: join(travail, '.claude', 'settings.local.json'),
  projet: join(travail, '.claude', 'settings.json'),
  compte: join(compte, 'settings.json')
})

const lireTexte = (chemin: string): Promise<string | null> =>
  readFile(chemin, 'utf8').catch((e: NodeJS.ErrnoException) => {
    if (e.code === 'ENOENT') return null
    throw e
  })

export async function reglesDe(
  compte: string,
  travail: string
): Promise<{ regles: Regle[]; malFormes: Portee[] }> {
  const f = fichiersReglages(compte, travail)
  const [local, projet, deCompte] = await Promise.all([
    lireTexte(f.local),
    lireTexte(f.projet),
    lireTexte(f.compte)
  ])
  return lireRegles({ local, projet, compte: deCompte })
}

// Relu juste avant d'écrire ; écrit à côté puis renommé : jamais à moitié.
export async function changerRegle(
  compte: string,
  travail: string,
  action: 'ajouter' | 'retirer',
  genre: Genre,
  regle: string,
  portee: Portee
): Promise<void> {
  // Un lien (réglages partagés) est suivi : c'est sa cible qui est réécrite.
  const nomme = fichiersReglages(compte, travail)[portee]
  const chemin = await realpath(nomme).catch(() => nomme)
  const avant = await lireTexte(chemin)
  const apres =
    action === 'ajouter' ? ajouterRegle(avant, genre, regle) : retirerRegle(avant, genre, regle)
  if (apres === avant) return
  await mkdir(dirname(chemin), { recursive: true })
  const provisoire = `${chemin}.berger-${process.pid}`
  // Les droits du fichier sont gardés (`~/.claude/settings.json` est privé).
  const mode = (await stat(chemin).catch(() => null))?.mode ?? 0o644
  await writeFile(provisoire, apres, { encoding: 'utf8', mode: mode & 0o777 })
  await rename(provisoire, chemin)
}
