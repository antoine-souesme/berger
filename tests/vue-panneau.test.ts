import { expect, test } from 'vitest'
import { lireChoixVues, vueDe } from '../src/shared/vue-panneau'

test('vueDe : le choix du terminal, sinon le terminal', () => {
  expect(vueDe(undefined)).toBe('terminal')
  expect(vueDe('terminal')).toBe('terminal')
  expect(vueDe('agent')).toBe('agent')
})

test('lireChoixVues : seulement des vues connues', () => {
  expect(lireChoixVues('{"t1":"agent","t2":"x","t3":"terminal"}')).toEqual({
    t1: 'agent',
    t3: 'terminal'
  })
  expect(lireChoixVues('["t1"]')).toEqual({})
  expect(lireChoixVues('abîmé')).toEqual({})
  expect(lireChoixVues(null)).toEqual({})
})
