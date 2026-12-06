import { expect, test } from 'vitest'
import type { EtatHote } from '../src/shared/hote'
import {
  avecUsage,
  jaugesDeHote,
  lireJauges,
  lirePanneauUsage,
  lireUsage,
  texteAge,
  texteRemise
} from '../src/shared/jauges'

const T = 1_796_000_000_000
const json = (o: object): string => JSON.stringify(o)

test('lireJauges : JSON complet, remise en secondes ou en ISO', () => {
  expect(
    lireJauges(
      json({
        model: { display_name: 'Opus 5.5' },
        effort: { level: 'medium' },
        version: '2.1.336',
        cwd: '/a/b',
        workspace: { project_dir: '/a' },
        context_window: { used_percentage: 12.6 },
        rate_limits: {
          five_hour: { used_percentage: 8, resets_at: 1796010000 },
          seven_day: { used_percentage: 63, resets_at: '2026-12-07T20:00:00Z' }
        }
      }),
      T,
      T + 660_000
    )
  ).toEqual({
    modele: 'Opus 5.5',
    effort: 'medium',
    version: '2.1.336',
    dossier: '/a',
    contexte: { pct: 12.6, remise: null, age: 660_000 },
    cinqHeures: { pct: 8, remise: 1_796_010_000_000, age: 660_000 },
    semaine: { pct: 63, remise: Date.parse('2026-12-07T20:00:00Z'), age: 660_000 }
  })
})

test('lireJauges : limites absentes, pourcentage non numérique ou remise illisible', () => {
  const j = lireJauges(json({ context_window: { used_percentage: 'x' } }), T, T)
  expect(j).toEqual({
    modele: null,
    effort: null,
    version: null,
    dossier: null,
    contexte: null,
    cinqHeures: null,
    semaine: null
  })
  expect(
    lireJauges(
      json({ rate_limits: { five_hour: { used_percentage: 3, resets_at: 'bientôt' } } }),
      T,
      T
    ).cinqHeures
  ).toEqual({ pct: 3, remise: null, age: 0 })
})

test('lireJauges : texte abîmé', () => {
  const vide = {
    modele: null,
    effort: null,
    version: null,
    dossier: null,
    contexte: null,
    cinqHeures: null,
    semaine: null
  }
  expect(lireJauges('{"context_', T, T)).toEqual(vide)
  expect(lireJauges('null', T, T)).toEqual(vide)
  expect(lireJauges('', T, T)).toEqual(vide)
})

test('texteAge : minutes, puis heures, puis jours', () => {
  expect(texteAge(660_000)).toBe('il y a 11 min')
  expect(texteAge(2.5 * 3_600_000)).toBe('il y a 2 h')
  expect(texteAge(50 * 3_600_000)).toBe('il y a 2 j')
})

// Depuis 2.1.336, `used_percentage` du contexte compte jusqu'au seuil du résumé
// automatique : la jauge se calcule sur la taille du contexte, le seuil est un trait.
const ligne = (o: object = {}): string =>
  json({
    model: { id: 'claude-opus-5-5', display_name: 'Opus 5.5' },
    context_window: {
      total_input_tokens: 93_287,
      context_window_size: 1_000_000,
      used_percentage: 16,
      ...o
    }
  })
const reglage = (o: object): string => json(o)

test('lireJauges : contexte rapporté à sa taille, seuil lu dans les réglages du modèle', () => {
  const j = lireJauges(ligne(), T, T, [
    reglage({ modelSettings: { 'claude-opus-5-5': { autoCompactWindow: 600_000 } } })
  ])
  expect(j.contexte).toEqual({ pct: 9.3287, remise: null, age: 0, seuil: 60 })
})

test('lireJauges : le dernier réglage l’emporte, réglage général ou du modèle', () => {
  const r = [
    reglage({ modelSettings: { 'claude-opus-5-5': { autoCompactWindow: 600_000 } } }),
    reglage({ autoCompactWindow: 400_000 }),
    reglage({ modelSettings: { 'claude-sonnet-5-5': { autoCompactWindow: 200_000 } } })
  ]
  expect(lireJauges(ligne(), T, T, r).contexte?.seuil).toBe(40)
  expect(lireJauges(ligne(), T, T, ['abîmé', ...r.slice(0, 1)]).contexte?.seuil).toBe(60)
})

test('lireJauges : résumé automatique coupé, pas de trait', () => {
  const r = [
    reglage({ modelSettings: { 'claude-opus-5-5': { autoCompactWindow: 600_000 } } }),
    reglage({ autoCompactEnabled: false })
  ]
  expect(lireJauges(ligne(), T, T, r).contexte?.seuil).toBeUndefined()
})

test('lireJauges : sans réglage, seuil déduit du pourcentage de Claude Code', () => {
  expect(lireJauges(ligne(), T, T).contexte?.seuil).toBeCloseTo(58.3, 1)
  // Trop peu rempli pour une déduction juste, ou ancien calcul sur toute la taille.
  expect(
    lireJauges(ligne({ total_input_tokens: 9_000, used_percentage: 1 }), T, T).contexte?.seuil
  ).toBeUndefined()
  expect(lireJauges(ligne({ used_percentage: 9 }), T, T).contexte?.seuil).toBeUndefined()
})

test('lireUsage : la session et la semaine du panneau /usage', () => {
  const ecran = [
    '  Settings  Status   Config   Usage   Stats',
    '  Current session',
    '  █████                                              10% used',
    '  Resets 2:49pm (Europe/Paris)',
    '  Current week (all models)',
    '  █████████████████████████████████████████████      90% used',
    '  Resets Dec 7 at 8:59pm (Europe/Paris)',
    '  Current week (Fable)',
    '                                                     0% used'
  ].join('\n')
  expect(lireUsage(ecran)).toEqual({ cinqHeures: 10, semaine: 90 })
  expect(lireUsage('  Current session\n  Loading…')).toBeNull()
  expect(lireUsage('❯ \n  Opus 5.5 (medium) • 5h 9%')).toBeNull()
})

test('avecUsage : remplace les pourcentages, garde la remise à zéro', () => {
  const j = lireJauges(
    JSON.stringify({ rate_limits: { five_hour: { used_percentage: 9, resets_at: 1000 } } }),
    0,
    0
  )
  const r = avecUsage(j, { cinqHeures: 12, semaine: 91 }, 5000, 8000)
  expect(r.cinqHeures).toEqual({ pct: 12, remise: 1_000_000, age: 3000 })
  expect(r.semaine).toEqual({ pct: 91, remise: null, age: 3000 })
})

test('lirePanneauUsage : limites, conseils et tableaux du panneau', () => {
  const ecran = [
    '  Settings  Status   Config   Usage   Stats',
    '  Current session',
    '  █████                                              10% used',
    '  Resets 2:49pm (Europe/Paris)',
    '  Current week (all models)',
    '  █████████████████████████████████████████████      90% used',
    '  Resets Dec 7 at 8:59pm (Europe/Paris)',
    '  Current week (Fable)',
    '                                                     0% used',
    '  Resets Dec 7 at 9pm (Europe/Paris)',
    '',
    "  What's contributing to your usage?",
    '  Approximate · sessions on this computer only',
    '  Last 24h · shares overlap',
    '  97%  Review sessions active over many hours · whole sessions with requests in 8',
    '       or more separate hours',
    '  58%  Start fresh when you switch tasks · run /clear',
    '',
    '  Skills                  % of usage',
    '  /implementer-briefs             2%',
    '  Subagents               % of usage',
    '  oovrage:pilote                 43%',
    '  … +4 rows',
    '  Session',
    '  Estimated cost:         $0.2408'
  ].join('\n')
  expect(lirePanneauUsage(ecran)).toEqual({
    limites: [
      { nom: 'Session (5 h)', pct: 10, remise: 'à 14 h 49' },
      { nom: 'Semaine', pct: 90, remise: 'le 7 déc. à 20 h 59' },
      { nom: 'Semaine (Fable)', pct: 0, remise: 'le 7 déc. à 21 h' }
    ],
    conseils: [
      {
        pct: 97,
        texte:
          'Review sessions active over many hours · whole sessions with requests in 8 or more separate hours'
      },
      { pct: 58, texte: 'Start fresh when you switch tasks · run /clear' }
    ],
    tableaux: [
      { nom: 'Skills', lignes: [{ nom: '/implementer-briefs', pct: 2 }], reste: 0 },
      { nom: 'Sous-agents', lignes: [{ nom: 'oovrage:pilote', pct: 43 }], reste: 4 }
    ]
  })
})

test('texteRemise : heures et dates en français', () => {
  expect(texteRemise('Resets 12am (Europe/Paris)')).toBe('à 0 h')
  expect(texteRemise('Resets 12:30pm (UTC)')).toBe('à 12 h 30')
  expect(texteRemise('Resets Jan 2 (UTC)')).toBe('le 2 janv.')
  expect(texteRemise('Resets soon')).toBe('soon')
})

test('jaugesDeHote : contexte, limites absentes, remise gardée', () => {
  const e: EtatHote = {
    protocole: 1,
    session: 's',
    compte: '/m/.claude',
    dossier: '/m/x',
    travaille: false,
    demande: null,
    mode: 'default',
    modele: 'claude-opus-5-5',
    effort: 'high',
    contexte: { pct: 62, remise: null },
    cinqHeures: null,
    semaine: { pct: 11, remise: 1_796_691_599_604 },
    suggestion: null,
    erreur: null
  }
  const j = jaugesDeHote(e, T)
  expect(j.contexte?.pct).toBe(62)
  expect(j.contexte?.age).toBe(0)
  expect(j.cinqHeures).toBeNull()
  expect(j.semaine).toEqual({ pct: 11, remise: 1_796_691_599_604, age: 0 })
  expect(j.modele).toBe('claude-opus-5-5')
  expect(j.effort).toBe('high')
})

test('lirePanneauUsage : sans « Current session » (fenêtre de 5 h pas commencée), la semaine suffit', () => {
  const ecran = [
    '  Settings  Status   Config   Usage   Stats',
    '',
    '  Current week (all models)',
    '  ██████▌                                            13% used',
    '  Resets Dec 8 at 2am (Europe/Paris)',
    '',
    '  Current week (Fable)',
    '                                                     0% used',
    '  Resets Dec 8 at 2am (Europe/Paris)',
    '',
    '  ←/→ to switch · Esc to close'
  ].join('\n')
  const p = lirePanneauUsage(ecran)
  expect(p?.limites.map((l) => l.nom)).toEqual(['Semaine', 'Semaine (Fable)'])
  expect(lireUsage(ecran)).toEqual({ cinqHeures: 0, semaine: 13 })
  expect(lirePanneauUsage('  Current session\n  5% used\n')).toBeNull()
})
