import { expect, test } from 'vitest'
import type { EtatHote } from '../src/shared/hote'
import { jaugesDeHote } from '../src/shared/jauges'

test('jaugesDeHote : contexte, limites absentes, remise gardée', () => {
  const e: EtatHote = {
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
    erreur: null,
    abonnement: 'Claude Max'
  } as EtatHote
  const j = jaugesDeHote(e)
  expect(j.contexte?.pct).toBe(62)
  expect(j.cinqHeures).toBeNull()
  expect(j.semaine).toEqual({ pct: 11, remise: 1_796_691_599_604 })
  expect(j.modele).toBe('claude-opus-5-5')
  expect(j.effort).toBe('high')
  expect(j.abonnement).toBe('Claude Max')
})
