// Les commandes qu'on peut lancer dans une session de Claude Code : celles du
// compte, du projet, des plugins activés, et la liste qu'il écrit dans son journal.
import { readFile, readdir, stat } from 'fs/promises'
import { dirname, join, relative } from 'path'
import {
  INTEGREES,
  commandesDuJournal,
  lireEntete,
  pluginsActifs,
  reunir,
  type Commande
} from '../shared/commandes'

const json = async (chemin: string): Promise<unknown> => {
  try {
    return JSON.parse(await readFile(chemin, 'utf8'))
  } catch {
    return null
  }
}

// `<dossier>/skills/<nom>/SKILL.md`
async function skills(dossier: string, prefixe = ''): Promise<Commande[]> {
  const racine = join(dossier, 'skills')
  const noms = await readdir(racine).catch(() => [] as string[])
  const l = await Promise.all(
    noms.map(async (nom) => {
      const md = await readFile(join(racine, nom, 'SKILL.md'), 'utf8').catch(() => null)
      const e = md === null ? null : lireEntete(md)
      return e && { nom: prefixe + nom, ...e }
    })
  )
  return l.filter((c) => c !== null)
}

// `<dossier>/commands/**/<nom>.md` ; un sous-dossier s'écrit `sous:nom`.
async function fichiers(dossier: string, prefixe = ''): Promise<Commande[]> {
  const racine = join(dossier, 'commands')
  const entrees = await readdir(racine, { recursive: true, withFileTypes: true }).catch(() => [])
  const l = await Promise.all(
    entrees
      .filter((f) => f.isFile() && f.name.endsWith('.md'))
      .map(async (f) => {
        const chemin = join(f.parentPath, f.name)
        const e = lireEntete(await readFile(chemin, 'utf8').catch(() => ''))
        const nom = relative(racine, chemin).slice(0, -3).split('/').join(':')
        return e && { nom: prefixe + nom, ...e }
      })
  )
  return l.filter((c) => c !== null)
}

const deDossier = async (dossier: string, prefixe = ''): Promise<Commande[]> =>
  (await Promise.all([skills(dossier, prefixe), fichiers(dossier, prefixe)])).flat()

// Les dossiers `.claude` du projet : du dossier de travail jusqu'au dépôt.
async function dossiersProjet(travail: string): Promise<string[]> {
  const chemins: string[] = []
  for (let d = travail; ; d = dirname(d)) {
    chemins.push(d)
    if (await stat(join(d, '.git')).catch(() => null)) return chemins
    if (dirname(d) === d) return [travail]
  }
}

// La liste du journal de la session ; avant son premier message, celle du
// dernier journal du projet, sans les plugins (ils ont pu changer).
async function duJournal(journal: string | null, projet: string | null): Promise<Commande[]> {
  if (journal) {
    const l = commandesDuJournal(await readFile(journal, 'utf8').catch(() => ''))
    if (l.length) return l
  }
  if (!projet) return []
  const noms = (await readdir(projet).catch(() => [] as string[])).filter((n) =>
    n.endsWith('.jsonl')
  )
  const dates = await Promise.all(
    noms.map(async (n) => ({
      chemin: join(projet, n),
      date: (await stat(join(projet, n)).catch(() => null))?.mtimeMs ?? 0
    }))
  )
  for (const { chemin } of dates.sort((a, b) => b.date - a.date).slice(0, 3)) {
    if (chemin === journal) continue
    const l = commandesDuJournal(await readFile(chemin, 'utf8').catch(() => ''))
    if (l.length) return l.filter((c) => !c.nom.includes(':') || /^anthropic-skills:/.test(c.nom))
  }
  return []
}

export async function listerCommandes(
  compte: string,
  travail: string,
  journal: string | null
): Promise<Commande[]> {
  const dossiers = await dossiersProjet(travail)
  const racine = dossiers[dossiers.length - 1]
  const reglages = await Promise.all(
    [
      join(compte, 'settings.json'),
      join(racine, '.claude', 'settings.json'),
      join(racine, '.claude', 'settings.local.json')
    ].map(json)
  )
  const plugins = pluginsActifs(
    await json(join(compte, 'plugins', 'installed_plugins.json')),
    reglages,
    travail
  )
  // Claude Code range ses journaux par dossier de départ, ses signes remplacés.
  const projet = join(compte, 'projects', travail.replace(/[^a-zA-Z0-9]/g, '-'))
  return reunir(
    INTEGREES,
    ...(await Promise.all([
      ...dossiers.map((d) => deDossier(join(d, '.claude'))),
      deDossier(compte),
      ...plugins.map((p) => deDossier(p.chemin, `${p.nom}:`)),
      duJournal(journal, projet)
    ]))
  )
}
