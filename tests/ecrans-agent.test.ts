import { expect, test } from 'vitest'
import {
  carteRefus,
  commandeEcran,
  cumulCout,
  jetonsCourts,
  lignesMcp,
  partsContexte,
  prixAffiche,
  reflexionDe,
  thinkingDe
} from '../src/shared/ecrans-agent'

test('états MCP, libellés et actions', () => {
  const l = lignesMcp([
    { name: 'zeta', status: 'connected', scope: 'user', tools: [{ name: 'a' }, { name: 'b' }] },
    { name: 'alpha', status: 'disabled', source: 'plugin' },
    { name: 'omega', status: 'failed', scope: 'project', error: 'ECONNREFUSED' },
    { name: 'beta', status: 'needs-auth', source: 'claudeai' },
    { name: 'gamma', status: 'pending' }
  ])
  // En échec et à connecter d'abord, puis par nom.
  expect(l.map((x) => x.nom)).toEqual(['beta', 'omega', 'alpha', 'gamma', 'zeta'])
  const par = Object.fromEntries(l.map((x) => [x.nom, x]))
  expect(par.zeta).toMatchObject({
    etat: 'Connecté',
    origine: 'compte',
    outils: 2,
    erreur: null,
    actions: ['couper'],
    aConnecter: false
  })
  expect(par.alpha).toMatchObject({ etat: 'Coupé', origine: 'plugin', actions: ['rallumer'] })
  expect(par.omega).toMatchObject({
    etat: 'En échec',
    origine: 'projet',
    erreur: 'ECONNREFUSED',
    actions: ['reconnecter', 'couper']
  })
  expect(par.beta).toMatchObject({
    etat: 'Connexion nécessaire',
    origine: 'claude.ai',
    aConnecter: true
  })
  expect(par.gamma).toMatchObject({ etat: 'En attente', origine: null, outils: 0, actions: [] })
})

test('MCP : entrées mal formées ignorées', () => {
  expect(lignesMcp([null, 3, { name: 'x' }, { status: 'connected' }])).toEqual([])
  expect(lignesMcp(undefined as never)).toEqual([])
})

test('contexte complet', () => {
  const c = partsContexte({
    totalTokens: 48_000,
    maxTokens: 200_000,
    percentage: 24,
    autoCompactThreshold: 180_000,
    isAutoCompactEnabled: true,
    categories: [
      { id: 'system_prompt', name: 'System prompt', tokens: 3000, color: 'x', kind: 'used' },
      { id: 'messages', name: 'Messages', tokens: 45_000, color: 'x', kind: 'used' },
      { id: 'mcp_tools_deferred', name: 'MCP tools', tokens: 9000, color: 'x', kind: 'deferred' },
      { id: 'free_space', name: 'Free space', tokens: 152_000, color: 'x', kind: 'free' },
      { name: 'Nouveauté', tokens: 0, color: 'x', kind: 'used' }
    ]
  })
  expect(c).toEqual({
    total: 48_000,
    max: 200_000,
    pct: 24,
    seuil: 180_000,
    parts: [
      { nom: 'Instructions système', jetons: 3000, pct: 1.5, sorte: 'used' },
      { nom: 'Messages', jetons: 45_000, pct: 22.5, sorte: 'used' },
      { nom: 'Libre', jetons: 152_000, pct: 76, sorte: 'free' }
    ]
  })
})

test('contexte partiel', () => {
  expect(partsContexte({ totalTokens: 1000, maxTokens: 4000 })).toEqual({
    total: 1000,
    max: 4000,
    pct: 25,
    seuil: null,
    parts: []
  })
  // Résumé automatique coupé : pas de seuil.
  expect(
    partsContexte({
      totalTokens: 1,
      maxTokens: 2,
      percentage: 50,
      autoCompactThreshold: 9,
      isAutoCompactEnabled: false
    })?.seuil
  ).toBeNull()
  expect(partsContexte({ categories: [] })).toBeNull()
  expect(partsContexte(null)).toBeNull()
})

test('jetons en court', () => {
  expect(jetonsCourts(950)).toBe('950')
  expect(jetonsCourts(48_000)).toBe('48 k')
  expect(jetonsCourts(1500)).toBe('1,5 k')
  expect(jetonsCourts(1_200_000)).toBe('1,2 M')
  expect(jetonsCourts(2_000_000)).toBe('2 M')
})

test('coût : le dernier total, les jetons du dernier relevé par modèle', () => {
  // Le SDK donne un total courant à chaque tour : le dernier fait foi.
  expect(
    cumulCout([
      {
        total_cost_usd: 0.1,
        usage: { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 100 },
        modelUsage: {
          'claude-haiku-4-5': {
            inputTokens: 10,
            outputTokens: 5,
            cacheReadInputTokens: 100,
            cacheCreationInputTokens: 0
          }
        }
      },
      {
        total_cost_usd: 0.25,
        usage: { input_tokens: 20, output_tokens: 7 },
        modelUsage: {
          'claude-haiku-4-5': {
            inputTokens: 30,
            outputTokens: 12,
            cacheReadInputTokens: 300,
            cacheCreationInputTokens: 50
          },
          'claude-opus-5-5': {
            inputTokens: 1,
            outputTokens: 2,
            cacheReadInputTokens: 0,
            cacheCreationInputTokens: 0
          }
        }
      }
    ])
  ).toEqual({ dollars: 0.25, lus: 381, ecrits: 14 })
})

test('coût sur deux tours sans relevé par modèle : jetons additionnés', () => {
  expect(
    cumulCout([
      { total_cost_usd: 0.1, usage: { input_tokens: 10, output_tokens: 5 } },
      {
        total_cost_usd: 0.3,
        usage: { input_tokens: 20, output_tokens: 7, cache_creation_input_tokens: 3 }
      }
    ])
  ).toEqual({ dollars: 0.3, lus: 33, ecrits: 12 })
  expect(cumulCout([])).toEqual({ dollars: 0, lus: 0, ecrits: 0 })
})

test('prix affiché', () => {
  expect(prixAffiche(0.4234)).toBe('0,42 $')
  expect(prixAffiche(12)).toBe('12,00 $')
  expect(prixAffiche(0)).toBe('0,00 $')
  expect(prixAffiche(0.004)).toBe('moins de 0,01 $')
})

test('carte de refus', () => {
  expect(
    carteRefus({
      originalModel: 'claude-opus-5-5',
      fallbackModel: 'claude-sonnet-4-6',
      guidanceText: 'x'
    })
  ).toEqual({
    titre: 'Opus 5.5 a refusé cette demande.',
    texte: 'x',
    lien: null,
    modele: 'Sonnet 4.6'
  })
  expect(
    carteRefus({
      originalModel: 'claude-opus-5-5',
      fallbackModel: 'claude-sonnet-4-6',
      servedNotice: { text: 'Avis', learnMoreUrl: 'https://exemple.fr/aide' }
    })
  ).toMatchObject({ texte: 'Avis', lien: 'https://exemple.fr/aide' })
  // Un lien qui n'est pas web n'est pas gardé.
  expect(
    carteRefus({
      fallbackModel: 'claude-sonnet-4-6',
      servedNotice: { learnMoreUrl: 'javascript:alert(1)' }
    })
  ).toEqual({
    titre: 'Le modèle a refusé cette demande.',
    texte: null,
    lien: null,
    modele: 'Sonnet 4.6'
  })
  expect(carteRefus({ originalModel: 'claude-opus-5-5' })).toBeNull()
  expect(carteRefus(null)).toBeNull()
})

test('réflexion : valeur, défaut et options du SDK', () => {
  expect(reflexionDe('masquee')).toBe('masquee')
  expect(reflexionDe('autre')).toBe('resumee')
  expect(reflexionDe(undefined)).toBe('resumee')
  expect(thinkingDe('resumee')).toEqual({ type: 'adaptive', display: 'summarized' })
  expect(thinkingDe('masquee')).toEqual({ type: 'adaptive', display: 'omitted' })
  expect(thinkingDe('coupee')).toEqual({ type: 'disabled' })
})

test('commandes qui ouvrent un écran de la vue', () => {
  expect(commandeEcran('/mcp')).toEqual({ ecran: 'mcp', reste: '' })
  expect(commandeEcran(' /agents  explore ')).toEqual({ ecran: 'agents', reste: 'explore' })
  expect(commandeEcran('/context')).toEqual({ ecran: 'contexte', reste: '' })
  expect(commandeEcran('/cost')).toEqual({ ecran: 'cout', reste: '' })
  expect(commandeEcran('/status')).toEqual({ ecran: 'statut', reste: '' })
  expect(commandeEcran('/reload')).toEqual({ ecran: 'recharger', reste: '' })
  expect(commandeEcran('/mcpx')).toBeNull()
  expect(commandeEcran('voir /mcp')).toBeNull()
})
