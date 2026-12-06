import { expect, test, vi } from 'vitest'
import {
  arreterTour,
  envoyerMessage,
  forcerFile,
  lancerClaude,
  relancerClaude,
  repondreChoix,
  reprendreFile
} from '../src/main/agent-envoi'
import { lireChoix } from '../src/shared/conversation'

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

const BLOQUE = { foreground: { pid: 7 }, status: { state: 'blocked' } }
const SESSION = async () => ({ dossier: '/c', id: 's' })
const ECRAN = ' Do you want to proceed?\n ❯ 1. Yes\n   2. No\n'

test('envoyerMessage : sans session, rien n’est tapé dans le shell', async () => {
  const c = core({ 'terminal.get': { foreground: { pid: 7 }, status: null } })
  await expect(envoyerMessage(c.requete, async () => null, 't1', 'rm x', c.ouvrir)).rejects.toThrow(
    'Claude Code ne tourne plus dans ce terminal.'
  )
  expect(c.noms()).not.toContain('terminal.send')
})

test('envoyerMessage : le core ne tape que si l’état est toujours celui qu’on a vu', async () => {
  const c = core({
    'terminal.get': { foreground: { pid: 7 }, status: { state: 'idle' } },
    'terminal.send': {}
  })
  await envoyerMessage(c.requete, async () => ({ dossier: '/c', id: 's' }), 't1', 'Salut', c.ouvrir)
  expect(c.appels.at(-1)).toEqual(['terminal.send', { terminal: 't1', text: 'Salut', if: 'idle' }])
})

test('envoyerMessage : des messages envoyés coup sur coup partent dans l’ordre', async () => {
  const envoyes: string[] = []
  let lectures = 0
  const requete = (async (methode: string, params: { text?: string }) => {
    // Le premier message attend plus longtemps sa vérification que le second.
    if (methode === 'terminal.get') {
      if (lectures++ === 0) await new Promise((ok) => setTimeout(ok, 30))
      return { foreground: { pid: 7 }, status: { state: 'working' } }
    }
    if (methode === 'terminal.send') envoyes.push(params.text!)
    return {}
  }) as unknown as <T>(m: string, p: object) => Promise<T>
  const ouvrir = async () => ({ requete, fermer: () => {} })
  await Promise.all(['A', 'B', 'C'].map((t) => envoyerMessage(requete, SESSION, 't1', t, ouvrir)))
  expect(envoyes).toEqual(['A', 'B', 'C'])
})

test('envoyerMessage : un état inconnu n’est jamais tapé à l’aveugle', async () => {
  const c = core({ 'terminal.get': { foreground: { pid: 7 }, status: null } })
  await expect(
    envoyerMessage(c.requete, async () => ({ dossier: '/c', id: 's' }), 't1', 'Salut', c.ouvrir)
  ).rejects.toThrow()
  expect(c.noms()).not.toContain('terminal.send')
})

test('repondreChoix : l’écran a changé, aucune touche', async () => {
  const c = core({
    'terminal.get': BLOQUE,
    'terminal.read': { text: ' Autre ?\n ❯ 1. Oui\n   2. Non\n' }
  })
  await expect(
    repondreChoix(c.requete, SESSION, 't1', lireChoix(ECRAN)!, '1', c.ouvrir)
  ).rejects.toThrow('Ce choix a changé')
  expect(c.noms()).not.toContain('terminal.keys')
})

test('repondreChoix : écran identique, la touche part', async () => {
  const c = core({ 'terminal.read': { text: ECRAN }, 'terminal.get': BLOQUE, 'terminal.keys': {} })
  await repondreChoix(c.requete, SESSION, 't1', lireChoix(ECRAN)!, '1', c.ouvrir)
  expect(c.appels.at(-1)).toEqual(['terminal.keys', { terminal: 't1', keys: ['1'] }])
})

test('envoyerMessage : l’état a changé pendant l’attente, tout est revérifié', async () => {
  const refus = Object.assign(new Error('t1 is working, not idle'), { kind: 'status_mismatch' })
  const c = core({
    'terminal.get': { foreground: { pid: 7 }, status: { state: 'idle' } },
    'terminal.send': refus
  })
  let ici = true
  const session = async () => {
    const s = ici ? { dossier: '/c', id: 's' } : null
    ici = false
    return s
  }
  await expect(envoyerMessage(c.requete, session, 't1', 'Salut', c.ouvrir)).rejects.toThrow(
    'Claude Code ne tourne plus'
  )
  expect(c.noms()).toEqual(['terminal.get', 'terminal.send', 'terminal.get'])
})

test('arreterTour : sans session, aucune touche d’arrêt', async () => {
  const c = core({ 'terminal.get': { foreground: { pid: 7 }, status: null } })
  await expect(arreterTour(c.requete, async () => null, 't1', c.ouvrir)).rejects.toThrow(
    'ne tourne plus'
  )
  expect(c.noms()).toEqual(['terminal.get'])
})

test('envoyerMessage : après un tour (« done »), le core est appelé sans `if`', async () => {
  const c = core({
    'terminal.get': { foreground: { pid: 7 }, status: { state: 'done' } },
    'terminal.send': {}
  })
  await envoyerMessage(c.requete, async () => ({ dossier: '/c', id: 's' }), 't1', 'Salut', c.ouvrir)
  expect(c.appels.at(-1)).toEqual(['terminal.send', { terminal: 't1', text: 'Salut' }])
})

test('envoyerMessage : Claude se ferme pendant que le core attend, l’envoi est coupé', async () => {
  let ferme = false
  const requete = (async () => ({
    foreground: { pid: ferme ? 1 : 7 },
    status: ferme ? null : { state: 'done' }
  })) as unknown as <T>(m: string, p: object) => Promise<T>
  let couper = (): void => {}
  const envoi = (async () => {
    ferme = true
    await new Promise((_ok, ko) => (couper = () => ko(new Error('connexion fermée'))))
  }) as unknown as typeof requete
  const ouvrir = async () => ({ requete: envoi, fermer: () => couper() })
  const session = async (pid: number) => (pid === 7 ? { dossier: '/c', id: 's' } : null)
  await expect(envoyerMessage(requete, session, 't1', 'Salut', ouvrir)).rejects.toThrow(
    'Claude Code ne tourne plus dans ce terminal.'
  )
})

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

test('repondreChoix : Claude fermé ou plus bloqué, l’ancien écran ne suffit pas', async () => {
  const ferme = core({
    'terminal.get': { foreground: { pid: 1 }, status: null },
    'terminal.read': { text: ECRAN },
    'terminal.keys': {}
  })
  await expect(
    repondreChoix(ferme.requete, async () => null, 't1', lireChoix(ECRAN)!, '1', ferme.ouvrir)
  ).rejects.toThrow('ne tourne plus')
  const libre = core({
    'terminal.get': { foreground: { pid: 7 }, status: { state: 'idle' } },
    'terminal.read': { text: ECRAN },
    'terminal.keys': {}
  })
  await expect(
    repondreChoix(libre.requete, SESSION, 't1', lireChoix(ECRAN)!, '1', libre.ouvrir)
  ).rejects.toThrow('Ce choix a changé')
  expect([...ferme.noms(), ...libre.noms()]).not.toContain('terminal.keys')
})

test('repondreChoix : l’état « bloqué » qui lâche un instant n’empêche pas de répondre', async () => {
  let gets = 0
  const touches: string[] = []
  const requete = (async (m: string, p: { keys: string[] }) => {
    if (m === 'terminal.get')
      return { foreground: { pid: 7 }, status: { state: gets++ === 0 ? 'working' : 'blocked' } }
    if (m === 'terminal.read') return { text: ECRAN }
    touches.push(...p.keys)
    return {}
  }) as unknown as <T>(m: string, p: object) => Promise<T>
  const ouvrir = async () => ({ requete, fermer: () => {} })
  await repondreChoix(requete, SESSION, 't1', lireChoix(ECRAN)!, '1', ouvrir)
  expect(touches).toEqual(['1'])
})

test('repondreChoix : sans numéros, Entrée seulement une fois le curseur arrivé', async () => {
  const ecran = (i: number): string =>
    ` Confiance ?\n\n ${i ? ' ' : '❯'} Non\n ${i ? '❯' : ' '} Oui\n\n Enter to confirm`
  let ici = 0
  const recues: string[] = []
  const requete = (async (m: string, p: { keys: string[] }) => {
    if (m === 'terminal.get')
      return { foreground: { pid: 7, argv: ['claude'] }, status: { state: 'blocked' } }
    if (m === 'terminal.read') return { text: ecran(ici) }
    recues.push(...p.keys)
    if (p.keys[0] === 'down') ici = 1
    return {}
  }) as unknown as <T>(m: string, p: object) => Promise<T>
  const ouvrir = async () => ({ requete, fermer: () => {} })
  await repondreChoix(requete, async () => null, 't1', lireChoix(ecran(0))!, '2', ouvrir)
  expect(recues).toEqual(['down', 'enter'])
})

test('repondreChoix : des cases, « → » passe à la suite', async () => {
  const text = '❯ 1. [ ] a\n  2. [ ] b'
  const c = core({ 'terminal.read': { text }, 'terminal.get': BLOQUE, 'terminal.keys': {} })
  await repondreChoix(c.requete, SESSION, 't1', lireChoix(text)!, 'right', c.ouvrir)
  expect(c.appels.at(-1)).toEqual(['terminal.keys', { terminal: 't1', keys: ['right'] }])
  await expect(
    repondreChoix(c.requete, SESSION, 't1', lireChoix(text)!, '9', c.ouvrir)
  ).rejects.toThrow('Choix inconnu')
})

const TRAIT = '─'.repeat(60)
const avecChamp = (...l: string[]): { text: string } => ({
  text: [TRAIT, ...l, TRAIT, '  ⏵⏵ auto mode on'].join('\n')
})

function coreFile(etat: string) {
  const touches: string[] = []
  let champ = ['❯ Press up to edit queued messages']
  const requete = (async (methode: string, params: { keys?: string[] }) => {
    if (methode === 'terminal.get') return { foreground: { pid: 7 }, status: { state: etat } }
    if (methode === 'terminal.read') return avecChamp(...champ)
    if (methode === 'terminal.keys') {
      touches.push(...params.keys!)
      if (params.keys![0] === 'up') champ = ['❯ Réponds A', '  Réponds B']
      else champ = ['❯ ']
    }
    return {}
  }) as unknown as <T>(m: string, p: object) => Promise<T>
  return { requete, touches, ouvrir: async () => ({ requete, fermer: () => {} }) }
}

test('reprendreFile : les messages reviennent et le champ de Claude est vidé', async () => {
  const c = coreFile('working')
  expect(await reprendreFile(c.requete, SESSION, 't1', c.ouvrir)).toBe('Réponds A\nRéponds B')
  expect(c.touches).toEqual(['up', 'ctrl+u', 'backspace', 'ctrl+u', 'backspace'])
})

test('reprendreFile : Claude a fini, ↑ n’est jamais tapé', async () => {
  const c = coreFile('idle')
  await expect(reprendreFile(c.requete, SESSION, 't1', c.ouvrir)).rejects.toThrow('déjà parti')
  expect(c.touches).toEqual([])
})

test('forcerFile : la file de Claude part tout de suite par ctrl+enter', async () => {
  const c = coreFile('working')
  expect(await forcerFile(c.requete, SESSION, 't1', c.ouvrir)).toBe(true)
  expect(c.touches).toEqual(['ctrl+enter'])
})

test('forcerFile : Claude au repos, aucune touche n’est tapée', async () => {
  const c = coreFile('idle')
  expect(await forcerFile(c.requete, SESSION, 't1', c.ouvrir)).toBe(false)
  expect(c.touches).toEqual([])
})

test('arreterTour : le message coupé est rendu et le champ de Claude vidé', async () => {
  const touches: string[] = []
  let champ = ['❯ ']
  const requete = (async (methode: string, params: { keys?: string[] }) => {
    if (methode === 'terminal.get') return { foreground: { pid: 7 }, status: { state: 'working' } }
    // Claude remet le message dans son champ après l'arrêt.
    if (methode === 'terminal.interrupt') champ = ['❯ Écris la liste', '  en entier']
    if (methode === 'terminal.read') return avecChamp(...champ)
    if (methode === 'terminal.keys') {
      touches.push(...params.keys!)
      champ = ['❯ ']
    }
    return {}
  }) as unknown as <T>(m: string, p: object) => Promise<T>
  const ouvrir = async () => ({ requete, fermer: () => {} })
  expect(await arreterTour(requete, SESSION, 't1', ouvrir)).toBe('Écris la liste\nen entier')
  expect(touches).toEqual(['ctrl+u', 'backspace', 'ctrl+u', 'backspace'])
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
