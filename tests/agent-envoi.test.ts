import { expect, test, vi } from 'vitest'
import { lancerClaude, relancerClaude } from '../src/main/agent-envoi'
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

const SESSION = async () => ({ dossier: '/c', id: 's' })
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
        ? { pid: 1, foreground: { pid: 2, argv: ['/A/Berger', '/A/hote.js', '--berger-hote'] } }
        : { pid: 1, foreground: { pid: 1 } }
    if (methode === 'terminal.read')
      return { text: lance ? 'Vue agent de Berger · compte x' : '➜  x' }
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

const TRAIT = '─'.repeat(60)
const avecChamp = (...l: string[]): { text: string } => ({
  text: [TRAIT, ...l, TRAIT, '  ⏵⏵ auto mode on'].join('\n')
})

// Claude au repos dans le terminal 1 ; `/exit` le ferme (ou pas) et rend le shell.
function coreRelance(etat: string, champ: string[], seFerme = true, brouillonPendant = false) {
  const envoyes: string[] = []
  let ferme = false
  let coupee = false
  const requete = (async (methode: string, params: { text?: string }) => {
    if (methode === 'terminal.get')
      return ferme
        ? { pid: 1, foreground: { pid: 1 }, status: { state: 'idle' } }
        : { pid: 1, foreground: { pid: 7, argv: ['claude'] }, status: { state: etat } }
    if (methode === 'terminal.read') return ferme ? { text: '➜  x' } : avecChamp(...champ)
    if (methode === 'terminal.send') {
      // Le core attend le calme ; pendant ce temps, quelqu'un écrit dans le champ.
      if (brouillonPendant) {
        champ = ['❯ quelqu’un écrit']
        await new Promise((ok) => setTimeout(ok, 400))
        if (coupee) throw new Error('connexion fermée')
      }
      envoyes.push(params.text!)
      if (params.text === '/exit' && seFerme) ferme = true
    }
    return {}
  }) as unknown as <T>(m: string, p: object) => Promise<T>
  const ouvrir = async () => ({ requete, fermer: () => void (coupee = true) })
  const commande = (s: { id: string }): string => `claude --resume ${s.id}`
  return { requete, envoyes, ouvrir, commande }
}

test('relancerClaude : Claude au travail, rien n’est tapé', async () => {
  const c = coreRelance('working', ['❯ '])
  await expect(relancerClaude(c.requete, SESSION, 't1', c.commande, c.ouvrir)).rejects.toThrow(
    'Claude doit être au repos pour être relancé.'
  )
  expect(c.envoyes).toEqual([])
})

test('relancerClaude : un brouillon dans le champ, rien n’est tapé', async () => {
  const c = coreRelance('idle', ['❯ à moitié écrit'])
  await expect(relancerClaude(c.requete, SESSION, 't1', c.commande, c.ouvrir)).rejects.toThrow(
    'Le champ du terminal n’est pas vide : efface-le là-bas.'
  )
  expect(c.envoyes).toEqual([])
})

test('relancerClaude : /exit, puis la reprise de la même session une fois le shell revenu', async () => {
  const c = coreRelance('idle', ['❯ '])
  await relancerClaude(c.requete, SESSION, 't1', c.commande, c.ouvrir)
  expect(c.envoyes).toEqual(['/exit', 'claude --resume s'])
})

test('relancerClaude : Claude ne se ferme pas, rien d’autre n’est tapé', async () => {
  const c = coreRelance('idle', ['❯ '], false)
  await expect(
    relancerClaude(c.requete, SESSION, 't1', c.commande, c.ouvrir, null, 300)
  ).rejects.toThrow('Claude Code ne s’est pas fermé : regarde le terminal.')
  expect(c.envoyes).toEqual(['/exit'])
})

test('relancerClaude : après un tour (« done »), Claude est au repos aussi', async () => {
  const c = coreRelance('done', ['❯ '])
  await relancerClaude(c.requete, SESSION, 't1', c.commande, c.ouvrir)
  expect(c.envoyes).toEqual(['/exit', 'claude --resume s'])
})

test('relancerClaude : la suggestion grisée de Claude n’empêche pas la relance', async () => {
  const c = coreRelance('done', ['❯ Lance les tests'])
  await relancerClaude(c.requete, SESSION, 't1', c.commande, c.ouvrir, 'Lance les tests')
  expect(c.envoyes).toEqual(['/exit', 'claude --resume s'])
})

test('relancerClaude : un texte écrit pendant l’attente du core annule /exit', async () => {
  const c = coreRelance('idle', ['❯ '], true, true)
  await expect(relancerClaude(c.requete, SESSION, 't1', c.commande, c.ouvrir)).rejects.toThrow(
    'Le champ du terminal n’est pas vide : efface-le là-bas.'
  )
  expect(c.envoyes).toEqual([])
})

test('relancerClaude : Claude se ferme pendant que le core rend la main, pas d’erreur', async () => {
  const envoyes: string[] = []
  let sortie = 0 // 0 : Claude ; 1 : Claude se ferme (plus de session) ; 2 : shell
  let coupee = false
  const requete = (async (methode: string, params: { text?: string }) => {
    if (methode === 'terminal.get')
      return sortie === 2
        ? { pid: 1, foreground: { pid: 1 }, status: { state: 'idle' } }
        : { pid: 1, foreground: { pid: 7, argv: ['claude'] }, status: { state: 'idle' } }
    if (methode === 'terminal.read')
      return sortie === 2
        ? { text: '➜  x' }
        : sortie === 1
          ? { text: 'Resume this session with…' }
          : avecChamp('❯ ')
    if (methode === 'terminal.send') {
      envoyes.push(params.text!)
      if (params.text === '/exit') {
        sortie = 1
        await new Promise((ok) => setTimeout(ok, 400))
        if (coupee) throw new Error('connexion fermée')
        sortie = 2
      }
    }
    return {}
  }) as unknown as <T>(m: string, p: object) => Promise<T>
  const ouvrir = async () => ({ requete, fermer: () => void (coupee = true) })
  const sessionDe = async () => (sortie === 0 ? { dossier: '/c', id: 's' } : null)
  await relancerClaude(requete, sessionDe, 't1', (s) => `reprise ${s.id}`, ouvrir)
  expect(envoyes).toEqual(['/exit', 'reprise s'])
})
