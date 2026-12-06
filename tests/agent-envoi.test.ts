import { expect, test, vi } from 'vitest'
import { lancerClaude } from '../src/main/agent-envoi'

// Un core simulé : rend les réponses données et note les appels.
function core(reponses: Record<string, unknown>) {
  const appels: [string, object][] = []
  const requete = vi.fn(async (methode: string, params: object) => {
    appels.push([methode, params])
    const r = reponses[methode]
    if (r instanceof Error) throw r
    return r
  }) as unknown as <T>(m: string, p: object) => Promise<T>
  // La connexion à part des envois : le même core, qu'on peut couper.
  let coupee = 0
  const ouvrir = async () => ({ requete, fermer: () => void coupee++ })
  return { requete, appels, ouvrir, coupee: () => coupee, noms: () => appels.map(([m]) => m) }
}

test.each([
  ['occupé', { pid: 1, foreground: { pid: 2, argv: ['npm'] } }, '➜  x\n'],
  ['avec un texte commencé', { pid: 1, foreground: { pid: 1 } }, '➜  x ls']
])('lancerClaude : shell %s, rien n’est tapé', async (_nom, fiche, text) => {
  const c = core({ 'terminal.get': fiche, 'terminal.read': { text } })
  await expect(lancerClaude(c.requete, 't1', 'claude', c.ouvrir)).rejects.toThrow('occupé')
  expect(c.noms()).not.toContain('terminal.send')
})

test('lancerClaude : shell à son invite, la commande part', async () => {
  const c = core({
    'terminal.get': { pid: 1, foreground: { pid: 1 } },
    'terminal.read': { text: '➜  x' },
    'terminal.send': {}
  })
  await lancerClaude(c.requete, 't1', 'claude', c.ouvrir)
  expect(c.appels.at(-1)).toEqual(['terminal.send', { terminal: 't1', text: 'claude' }])
})

test('lancerClaude : le programme lancé a pris la main pendant l’envoi, pas d’erreur', async () => {
  let lance = false
  let coupe = false
  const requete = (async (methode: string) => {
    if (methode === 'terminal.get')
      return lance
        ? { pid: 1, foreground: { pid: 2, argv: ['/A/claude', '--resume', 's'] } }
        : { pid: 1, foreground: { pid: 1 } }
    if (methode === 'terminal.read') return { text: lance ? ' ▐▛███▜▌   Claude Code' : '➜  x' }
    // Le core tape, puis rend la main un peu plus tard : le programme a démarré.
    lance = true
    await new Promise((ok) => setTimeout(ok, 400))
    if (coupe) throw new Error('envoi coupé')
    return {}
  }) as unknown as <T>(m: string, p: object) => Promise<T>
  // Fermer la connexion de l'envoi l'annule.
  const ouvrir = async () => ({ requete, fermer: () => void (coupe = true) })
  await expect(lancerClaude(requete, 't1', 'commande', ouvrir)).resolves.toBeUndefined()
})

test('lancerClaude : premier plan pas encore à jour, l’écran du programme lancé n’est pas une erreur', async () => {
  // Le core donne encore le shell au premier plan alors que Claude dessine déjà.
  let etape = 0
  let coupe = false
  const ecrans = ['➜  x', '➜  x commande', ' ❯ No, exit\n   Yes, I trust this folder']
  const requete = (async (methode: string) => {
    if (methode === 'terminal.get')
      return { pid: 1, foreground: { pid: 1, argv: ['/bin/zsh', '-l'] } }
    if (methode === 'terminal.read') return { text: ecrans[Math.min(etape, 2)] }
    etape = 1
    await new Promise((ok) => setTimeout(ok, 250))
    etape = 2
    await new Promise((ok) => setTimeout(ok, 400))
    if (coupe) throw new Error('envoi coupé')
    return {}
  }) as unknown as <T>(m: string, p: object) => Promise<T>
  const ouvrir = async () => ({ requete, fermer: () => void (coupe = true) })
  await expect(lancerClaude(requete, 't1', 'commande', ouvrir)).resolves.toBeUndefined()
})
