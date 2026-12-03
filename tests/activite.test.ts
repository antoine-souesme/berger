import { expect, test } from 'vitest'
import { dureeTour } from '../src/shared/activite'

test('dureeTour', () => {
  expect(dureeTour(72_000)).toBe('1 min 12 s')
  expect(dureeTour(8_000)).toBe('8 s')
  expect(dureeTour(-5)).toBe('0 s')
  expect(dureeTour(3_700_000)).toBe('1 h 1 min')
})
