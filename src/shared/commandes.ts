// Règles pures des commandes de Claude Code (`/clear`, skills, plugins) que la
// vue agent propose.
export type Commande = { nom: string; description: string }

// Les commandes intégrées proposées (les skills et les plugins s'y ajoutent).
export const INTEGREES: Commande[] = [
  { nom: 'clear', description: 'Vider la conversation et repartir de zéro' },
  { nom: 'compact', description: 'Résumer la conversation pour libérer du contexte' },
  { nom: 'restart', description: 'Relancer Claude Code et garder la session' },
  { nom: 'resume', description: 'Reprendre une autre conversation de ce dossier' },
  { nom: 'permissions', description: 'Voir et changer les autorisations' },
  { nom: 'mcp', description: 'Voir et gérer les serveurs MCP' },
  { nom: 'agents', description: 'Voir les agents disponibles' },
  { nom: 'context', description: 'Voir ce qui remplit le contexte' },
  { nom: 'cost', description: 'Voir le coût de la session' },
  { nom: 'status', description: 'Voir l’état de Claude et du compte' },
  { nom: 'reload', description: 'Recharger les skills, les plugins et les styles de réponse' }
]

const sansGuillemets = (t: string): string => {
  const s = t.trim()
  const m = /^(["'])([\s\S]*)\1$/.exec(s)
  return m ? m[2].replace(/\\"/g, '"') : s
}

// L'en-tête d'un `SKILL.md` ou d'une commande ; null s'il ne se lance pas à la main.
export function lireEntete(md: string): { description: string } | null {
  const tete = /^---\r?\n([\s\S]*?)\r?\n---/.exec(md)?.[1] ?? ''
  if (/^user-invocable:\s*false\s*$/m.test(tete)) return null
  // Sur une ligne, ou en bloc (`>` ou `|`) sur les lignes en retrait.
  const m = /^description:[ \t]*([^\n]*)((?:\n[ \t]+[^\n]*)*)/m.exec(tete)
  const debut = /^[>|][+-]?\s*$/.test(m?.[1] ?? '') ? '' : (m?.[1] ?? '')
  const texte = `${debut} ${m?.[2] ?? ''}`.replace(/\s+/g, ' ')
  return { description: sansGuillemets(texte) }
}

type Obj = Record<string, unknown>
const objet = (v: unknown): Obj =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {}

// Les plugins installés et activés : leur nom et leur dossier. `reglages` : du
// moins au plus prioritaire (compte, projet, projet local).
export function pluginsActifs(
  installes: unknown,
  reglages: unknown[],
  dossier: string
): { nom: string; chemin: string }[] {
  const actifs: Obj = Object.assign({}, ...reglages.map((r) => objet(objet(r)['enabledPlugins'])))
  return Object.entries(objet(objet(installes)['plugins'])).flatMap(([cle, liste]) => {
    if (actifs[cle] !== true || !Array.isArray(liste)) return []
    const ici = liste.map(objet).filter((p) => {
      const projet = p['projectPath']
      return typeof projet !== 'string' || dossier === projet || dossier.startsWith(`${projet}/`)
    })
    const chemin = ici.at(-1)?.['installPath']
    return typeof chemin === 'string' ? [{ nom: cle.split('@')[0], chemin }] : []
  })
}

// La dernière liste de skills écrite dans un journal (celle de Claude Code
// lui-même : elle a aussi les skills fournis avec lui).
export function commandesDuJournal(journal: string): Commande[] {
  const ligne = journal.split('\n').findLast((l) => l.includes('"type":"skill_listing"'))
  if (!ligne) return []
  let a: Obj
  try {
    a = objet(objet(JSON.parse(ligne))['attachment'])
  } catch {
    return []
  }
  if (a['type'] !== 'skill_listing' || typeof a['content'] !== 'string') return []
  const noms = new Set(Array.isArray(a['names']) ? a['names'] : [])
  return [...a['content'].matchAll(/^- ([\w:.-]+)(?: \(([\w:.-]+)\))?(?:: (.*))?$/gm)]
    .filter((m) => noms.has(m[1]) || noms.has(m[2]))
    .map((m) => ({ nom: m[2] ?? m[1], description: m[3] ?? '' }))
}

// Les listes réunies, la première qui donne un nom l'emporte.
export function reunir(...listes: Commande[][]): Commande[] {
  const vues = new Map<string, Commande>()
  for (const c of listes.flat()) if (!vues.has(c.nom)) vues.set(c.nom, c)
  return [...vues.values()]
}

// Ce qu'on cherche quand la saisie n'est qu'un début de commande ; sinon null.
export const debutDeCommande = (saisie: string): string | null =>
  /^\/(\S*)$/.exec(saisie)?.[1] ?? null

// Les commandes qui répondent : celles qui commencent ainsi (nom entier ou
// après le plugin), puis celles qui le contiennent.
export function chercher(liste: Commande[], debut: string): Commande[] {
  const q = debut.toLowerCase()
  const rang = (c: Commande): number => {
    const n = c.nom.toLowerCase()
    if (n === q) return 0
    if (n.startsWith(q)) return 1
    if (n.slice(n.indexOf(':') + 1).startsWith(q)) return 2
    return n.includes(q) ? 3 : 4
  }
  return liste
    .map((c) => ({ c, r: rang(c) }))
    .filter((x) => x.r < 4)
    .sort((a, b) => a.r - b.r)
    .map((x) => x.c)
}

// La commande au début d'un message, si elle est connue.
// « ! » en tête : une commande du terminal, lancée par le mode bash de Claude.
export function commandeEnTete(texte: string, noms: ReadonlySet<string>): string | null {
  if (texte.startsWith('!')) return '!'
  const m = /^\/(\S+)/.exec(texte)
  return m && noms.has(m[1]) ? m[0] : null
}

// Retirées de la liste donnée par l'hôte : celles que Berger fait lui-même (modèle,
// effort, jauges) et celles qui ouvrent un écran de Claude Code que la vue ne montre pas.
const RETIREES = new Set([
  'model',
  'effort',
  'usage',
  'config',
  'agents',
  'mcp',
  'color',
  'focus',
  'heapdump',
  'output-style',
  'extra-usage',
  'usage-credits',
  'workflow-launch-exec'
])

export function commandesDeHote(liste: unknown): Commande[] {
  if (!Array.isArray(liste)) return []
  return liste.flatMap((c) => {
    const nom = (c as { name?: unknown }).name
    const description = (c as { description?: unknown }).description
    if (typeof nom !== 'string' || !nom || nom.startsWith('__') || RETIREES.has(nom)) return []
    return [{ nom, description: typeof description === 'string' ? description : '' }]
  })
}
