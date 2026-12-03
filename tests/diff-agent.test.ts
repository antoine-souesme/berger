import { expect, test } from 'vitest'
import {
  LIGNES_MAX,
  diffCreation,
  diffTextes,
  lignesDe,
  lirePatch,
  motsChanges
} from '../src/shared/diff-agent'

test('lirePatch : morceaux, compte, sans la marque de fin de fichier', () => {
  const d = lirePatch([
    { oldStart: 4, newStart: 4, lines: [' a', '-b', '+c', '+d', '\\ No newline at end of file'] }
  ])!
  expect([d.plus, d.moins]).toEqual([2, 1])
  expect(lignesDe(d.morceaux[0]).map((l) => [l.type, l.ancien, l.nouveau, l.texte])).toEqual([
    ['egale', 4, 4, 'a'],
    ['moins', 5, 5, 'b'],
    ['plus', null, 5, 'c'],
    ['plus', null, 6, 'd']
  ])
  expect(lirePatch([])).toBeNull()
  expect(lirePatch([{ lines: 3 }])).toBeNull()
  expect(lirePatch('x')).toBeNull()
})

test('diffTextes : le contexte, deux morceaux éloignés, deux voisins réunis', () => {
  const a = Array.from({ length: 20 }, (_, i) => `l${i}`)
  const b = [...a]
  b[2] = 'X'
  b[15] = 'Y'
  const d = diffTextes(a.join('\n'), b.join('\n'))
  expect(d.morceaux.map((m) => m.lignes)).toEqual([
    [' l0', ' l1', '-l2', '+X', ' l3', ' l4', ' l5'],
    [' l12', ' l13', ' l14', '-l15', '+Y', ' l16', ' l17', ' l18']
  ])
  expect(d.morceaux[0].nouveau).toBeNull()
  b[15] = 'l15'
  b[6] = 'Y'
  expect(diffTextes(a.join('\n'), b.join('\n')).morceaux.map((m) => m.lignes)).toEqual([
    [' l0', ' l1', '-l2', '+X', ' l3', ' l4', ' l5', '-l6', '+Y', ' l7', ' l8', ' l9']
  ])
  expect(diffTextes('a', 'a').morceaux).toEqual([])
})

test('diffTextes : ajouts et retraits voisins, sans ligne montrée deux fois', () => {
  const d = diffTextes('a\nb\nc\nd', 'a\nN\nb\nc')
  expect(d.morceaux.map((m) => m.lignes)).toEqual([[' a', '+N', ' b', ' c', '-d']])
})

test('diffCreation : tout est ajouté ; un énorme fichier est coupé mais compté', () => {
  expect(diffCreation('a\nb\n').morceaux[0].lignes).toEqual(['+a', '+b'])
  const d = diffCreation('x\n'.repeat(LIGNES_MAX + 50))
  expect(d.plus).toBe(LIGNES_MAX + 50)
  expect(d.morceaux[0].lignes).toHaveLength(LIGNES_MAX)
  expect(diffCreation('').morceaux).toEqual([])
})

test('motsChanges : les bouts changés, rien si les lignes ne se ressemblent pas', () => {
  expect(motsChanges('const a = 1', 'const a = 22')).toEqual({
    avant: [[10, 11]],
    apres: [[10, 12]]
  })
  expect(motsChanges('const a = 1', 'return tout(autre)')).toEqual({ avant: [], apres: [] })
})
