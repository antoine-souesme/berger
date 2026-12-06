// Règles pures des comptes de Claude Code et du lancement dans un shell.
export type Compte = { nom: string; dossier: string }

const NOM = /^\.claude(?:-([\w-]+))?$/

export function comptesDe(noms: string[], maison: string): Compte[] {
  return noms.flatMap((n) => {
    const m = NOM.exec(n)
    return m ? [{ nom: m[1] ?? 'claude', dossier: `${maison}/${n}` }] : []
  })
}

// Le dossier d'un compte, comme on l'écrit : `~/.claude-antoine`.
export const cheminCompte = (c: Compte): string =>
  `~/${c.dossier.slice(c.dossier.lastIndexOf('/') + 1)}`

// Le compte par défaut se lance sans variable : sinon sa connexion n'est pas retrouvée.
export function commandeLancement(c: Compte, maison: string): string {
  if (c.dossier.includes("'")) throw new Error('Nom de compte impossible.')
  return c.dossier === `${maison}/.claude` ? 'claude' : `CLAUDE_CONFIG_DIR='${c.dossier}' claude`
}

// Relancer une session : son identifiant passe dans le shell, il doit rester sage.
export function commandeReprise(c: Compte, maison: string, session: string): string {
  if (!/^[\w-]+$/.test(session)) throw new Error('Identifiant de session impossible.')
  return `${commandeLancement(c, maison)} --resume ${session}`
}

// Le shell attend à son invite, sans texte commencé. Dans le doute, non.
export function shellLibre(
  t: { pid: number; foreground?: { pid: number; cwd?: string } | null },
  ecran: string
): boolean {
  if (!t.foreground || t.foreground.pid !== t.pid) return false
  const ligne = ecran.trimEnd().split('\n').pop()!.trim()
  if (/^➜/.test(ligne)) {
    const suite = ligne.slice(1).trim()
    const dossier = t.foreground.cwd?.split('/').pop()
    if (dossier && suite === dossier) return true
    return /^\S+(\s+git:\([^)]*\)(\s+✗)?)?$/.test(suite)
  }
  // Un seul signe d'invite, à la fin et détaché : le reste serait du texte tapé.
  return /^([^%$❯]*\s)?[%$❯]$/.test(ligne)
}

// Notre commande est au bout de l'écran (la largeur du terminal a pu la couper).
export function lancementEnCours(ecran: string, commande: string): boolean {
  const serrer = (t: string): string => t.replace(/\s+/g, '')
  return serrer(ecran).endsWith(serrer(commande))
}

// Lancer l'hôte de la vue agent avec le Node d'Electron de Berger. Le compte passe en
// argument : c'est l'hôte qui pose ou retire CLAUDE_CONFIG_DIR pour Claude.
export function commandeHote(
  c: Compte,
  maison: string,
  electron: string,
  script: string,
  reprendre: string | null
): string {
  void maison
  for (const chemin of [c.dossier, electron, script])
    if (chemin.includes("'")) throw new Error('Chemin impossible à passer au shell.')
  if (reprendre !== null && !/^[\w-]+$/.test(reprendre))
    throw new Error('Identifiant de session impossible.')
  const base = `ELECTRON_RUN_AS_NODE=1 '${electron}' '${script}' --berger-hote --compte '${c.dossier}'`
  return reprendre ? `${base} --reprendre ${reprendre}` : base
}

// Le programme au premier plan est l'hôte de Berger.
export const estHote = (argv: string[] | undefined): boolean => !!argv?.includes('--berger-hote')
