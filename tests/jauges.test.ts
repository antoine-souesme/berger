import { expect, test } from 'vitest'
import { lireJauges, texteAge } from '../src/shared/jauges'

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
