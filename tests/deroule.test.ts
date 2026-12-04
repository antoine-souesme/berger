import { expect, test } from 'vitest'
import { motsMontres } from '../src/shared/deroule'

test('motsMontres : un mot tout de suite, puis un toutes les 28 ms', () => {
  expect(motsMontres(10, 0)).toBe(1)
  expect(motsMontres(10, 28)).toBe(2)
  expect(motsMontres(10, 10_000)).toBe(10)
  expect(motsMontres(0, 50)).toBe(0)
})

test('motsMontres : une longue réponse se déroule en 1,8 s au plus', () => {
  expect(motsMontres(1000, 1700)).toBeLessThan(1000)
  expect(motsMontres(1000, 1800)).toBe(1000)
})
