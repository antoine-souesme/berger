import { expect, test } from 'vitest'
import { lireChoixVues, vueDe } from '../src/shared/vue-panneau'

test('vueDe : le choix du terminal, sinon le réglage, qui ne touche pas les shells', () => {
  expect(vueDe(undefined, 'agent', false)).toBe('agent')
  expect(vueDe(undefined, 'agent', true)).toBe('terminal')
  expect(vueDe(undefined, 'terminal', false)).toBe('terminal')
  expect(vueDe('terminal', 'agent', false)).toBe('terminal')
  expect(vueDe('agent', 'terminal', true)).toBe('agent')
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
