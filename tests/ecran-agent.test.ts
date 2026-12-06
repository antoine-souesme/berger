import { expect, test } from 'vitest'
import { reglerAgent } from '../src/main/agent-reglage'
import {
  MODELES,
  MODES_PROPOSES,
  confirmeModele,
  lireChampClaude,
  modeEcranDe,
  modeHoteDe,
  nomModele,
  lireEffort,
  lireListeModeles,
  lireMode,
  listeOuverte,
  versModele
} from '../src/shared/ecran-agent'

// Écrans réels de Claude Code 2.1.335.
const HAUT = '▔'.repeat(60)
const modeles = (curseur: number): string =>
  [
    '❯ /model',
    HAUT,
    '  Select model',
    '  Your pick is the default for new sessions. For other models, use --model.',
    '',
    ...[
      'Default (recommended)  Opus 5.5 · Best for everyday, complex tasks',
      'Opus 5.5               For complex work and everyday tasks',
      'Fable 5.2              For your toughest challenges',
      'Sonnet 5.5             Most efficient for simpler tasks',
      'Haiku 5.5 ✔            Fastest for quick answers'
    ].map((l, i) => `  ${i === curseur ? '❯' : ' '} ${i + 1}.  ${l}`),
    '    ▸   More models',
    '  ◐ Medium effort (default) ←/→ to adjust',
    '  s to use this session only · Enter to save · Esc to cancel'
  ].join('\n')
const confirme = [
  HAUT,
  '  Switch model?',
  '  Your next response will be slower and use more tokens',
  '  ❯ 1. Yes, switch to Sonnet 5.5',
  '    2. No, go back',
  '  Enter to confirm · Esc to cancel'
].join('\n')
const effort = (x: number): string =>
  [
    HAUT,
    '  Effort',
    '                     Faster                             Smarter',
    ' '.repeat(21) + '─'.repeat(x - 21) + '▲' + '─'.repeat(20),
    '                     low     medium     high     xhigh      max      Tab to toggle',
    '                                 The default effort for this model',
    '  ←/→ to adjust · s to use this session only · Enter to save · Esc to cancel'
  ].join('\n')
const invite = (mode: string): string => `❯ \n─────\n  Haiku 5.5 (medium)\n  ${mode}`

test('lireMode : la dernière ligne seulement', () => {
  expect(lireMode(invite('⏸ manual mode on'))).toBe('manuel')
  expect(lireMode(invite('⏵⏵ accept edits on (shift+tab to cycle)'))).toBe('modifications')
  expect(lireMode('il dit : plan mode on\n\n❯ ')).toBeNull()
})

test('liste des modèles : « Default » n’est pas un modèle, position relative', () => {
  const l = lireListeModeles(modeles(4))!
  expect(l.lignes.map((x) => x.nom)[4]).toBe('Haiku 5.5')
  expect(l.session).toBe(true)
  expect(versModele(l, 'Opus')).toBe(-3)
  expect(versModele(l, 'Autre')).toBeNull()
  expect(lireListeModeles(`${modeles(4)}\n❯ fini`)).toBeNull()
  expect(confirmeModele(confirme, 'Sonnet')).toBe(true)
  expect(confirmeModele(confirme, 'Opus')).toBe(false)
})

test('panneau étroit : descriptions et bas à la ligne', () => {
  const etroit = modeles(4)
    .replace('complex tasks', 'complex\n                               tasks')
    .replace('Esc to cancel', 'Esc to\n  cancel')
  const l = lireListeModeles(etroit)!
  expect(l.session).toBe(true)
  expect(versModele(l, 'Sonnet')).toBe(-1)
  expect(listeOuverte(etroit)).toBe(true)
  expect(listeOuverte(`${HAUT}\n  Select model\n  autre chose`)).toBe(true)
  expect(listeOuverte(REPOS)).toBe(false)
})

test('lireEffort : le niveau sous le repère', () => {
  expect(lireEffort(effort(32))?.niveau).toBe('medium')
  expect(lireEffort(effort(41))?.niveau).toBe('high')
  expect(lireEffort(invite('⏸ manual mode on'))).toBeNull()
})

// Un terminal simulé : `touche` fait avancer l'écran.
function terminal(ecran: string, touche: (k: string, ecran: string) => string, state = 'done') {
  const recues: string[] = []
  const requete = (async (m: string, p: { keys?: string[]; text?: string }) => {
    if (m === 'terminal.get') return { foreground: { pid: 7 }, status: { state } }
    if (m === 'terminal.read') return { text: ecran }
    for (const k of p.keys ?? [p.text!]) {
      recues.push(k)
      ecran = touche(k, ecran)
    }
    return {}
  }) as unknown as <T>(m: string, p: object) => Promise<T>
  const regler = (quoi: 'modele' | 'effort' | 'mode', valeur: string): Promise<void> =>
    reglerAgent(
      requete,
      async () => ({ dossier: '/c', id: 's' }),
      't1',
      { quoi, valeur },
      async () => ({ requete, fermer: () => {} }),
      200
    )
  return { recues, regler }
}
const REPOS = invite('⏸ manual mode on')

test('modèle : descend, « s », confirme ; jamais Entrée dans la liste', async () => {
  let i = 4
  const t = terminal(REPOS, (k, e) => {
    if (k === '/model') return modeles(i)
    if (k === 'up') return modeles(--i)
    if (k === 's') return confirme
    return k === 'enter' ? REPOS : e
  })
  await t.regler('modele', 'Sonnet')
  expect(t.recues).toEqual(['/model', 'up', 's', 'enter'])
})

test('modèle absent : la liste est refermée', async () => {
  const sans = modeles(0).replace(/Fable/, 'Autre')
  const t = terminal(REPOS, (k) => (k === '/model' ? sans : REPOS))
  await expect(t.regler('modele', 'Fable')).rejects.toThrow('pas proposé')
  expect(t.recues).toEqual(['/model', 'esc'])
})

test('la flèche n’a pas bougé comme prévu : ni « s » ni Entrée', async () => {
  const t = terminal(REPOS, (k) => (k === '/effort' || k === 'right' ? effort(32) : REPOS))
  await expect(t.regler('effort', 'high')).rejects.toThrow('comme prévu')
  expect(t.recues).toEqual(['/effort', 'right', 'esc'])
})

test('effort : pour la session seulement', async () => {
  const t = terminal(REPOS, (k) =>
    k === '/effort' ? effort(32) : k === 'right' ? effort(41) : REPOS
  )
  await t.regler('effort', 'high')
  expect(t.recues).toEqual(['/effort', 'right', 's'])
})

test('mode : tourne jusqu’au bon, ou s’arrête après un tour', async () => {
  const tour = ['⏸ manual mode on', '⏵⏵ accept edits on', '⏸ plan mode on'].map(invite)
  const suivant = (_k: string, e: string): string => tour[(tour.indexOf(e) + 1) % 3]
  const t = terminal(tour[0], suivant)
  await t.regler('mode', 'plan')
  expect(t.recues).toEqual(['shift+tab', 'shift+tab'])
  await expect(t.regler('mode', 'auto')).rejects.toThrow('n’a pas ce mode')
  await expect(t.regler('mode', 'bypassPermissions')).rejects.toThrow('inconnu')
})

test('au travail ou bloqué : rien n’est tapé', async () => {
  for (const state of ['working', 'blocked']) {
    const t = terminal(REPOS, (_k, e) => e, state)
    await expect(t.regler('modele', 'Opus')).rejects.toThrow()
    expect(t.recues).toEqual([])
  }
})

const TRAIT = '─'.repeat(60)
const champ = (...lignes: string[]): string =>
  [
    '✽ Blanching… (4s · thinking)',
    TRAIT,
    ...lignes,
    TRAIT,
    '  Haiku 5.5 (medium) • essai',
    '  ⏵⏵ auto mode on'
  ].join('\n')

test('lireChampClaude : des messages en file à reprendre', () => {
  expect(lireChampClaude(champ('❯ Press up to edit queued messages'))).toEqual({
    texte: '',
    file: true
  })
})

test('lireChampClaude : les messages repris, sur plusieurs lignes', () => {
  expect(lireChampClaude(champ('❯ Réponds A', '  Réponds B', '  deuxième ligne'))).toEqual({
    texte: 'Réponds A\nRéponds B\ndeuxième ligne',
    file: false
  })
})

test('lireChampClaude : champ vide, ou pas de champ', () => {
  expect(lireChampClaude(champ('❯ '))).toEqual({ texte: '', file: false })
  expect(lireChampClaude(' Do you want to proceed?\n ❯ 1. Yes\n')).toBeNull()
})

test('nomModele : le nom lisible d’un identifiant de modèle', () => {
  expect(nomModele('claude-opus-5-5')).toBe('Opus 5.5')
  expect(nomModele('claude-fable-5-2[1m]')).toBe('Fable 5.2')
  expect(nomModele('claude-haiku-4-5-20251001')).toBe('Haiku 4.5')
  expect(nomModele('sonnet')).toBe('Sonnet')
  expect(nomModele('Opus 5.5')).toBe('Opus 5.5')
})

test('modes de l’hôte : manuel, modifications, plan, auto ; jamais sans autorisation', () => {
  expect(MODES_PROPOSES.map((m) => m.id)).toEqual(['default', 'acceptEdits', 'plan', 'auto'])
  expect(MODELES.map((m) => m.valeur)).toEqual(['opus', 'fable', 'sonnet', 'haiku'])
})

test('modes : de l’écran de Claude Code à ceux de l’hôte, et retour', () => {
  expect(modeHoteDe('manuel')).toBe('default')
  expect(modeHoteDe('modifications')).toBe('acceptEdits')
  expect(modeHoteDe('sans-limite')).toBe('bypassPermissions')
  expect(modeEcranDe('plan')).toBe('plan')
  expect(modeEcranDe('auto')).toBe('auto')
  expect(modeEcranDe('inconnu')).toBeNull()
})
