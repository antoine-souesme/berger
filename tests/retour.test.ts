import { expect, test } from 'vitest'
import { choixRetour, estRefusCoupure, pointDeRetour, resumeRetour } from '../src/shared/retour'

const journal = [
  { type: 'user', uuid: 'u1', parentUuid: null },
  { type: 'assistant', uuid: 'u2', parentUuid: 'u1' },
  { type: 'user', uuid: 'u3', parentUuid: 'u2' }
]

test('pointDeRetour : l’entrée juste avant le message', () => {
  expect(pointDeRetour(journal, 'u3')).toBe('u2')
  expect(pointDeRetour(journal, 'u2')).toBe('u1')
})

test('premier message : pas de point de coupure', () => {
  expect(pointDeRetour(journal, 'u1')).toBeNull()
})

test('pointDeRetour : message inconnu, lignes abîmées', () => {
  expect(pointDeRetour(journal, 'u9')).toBeNull()
  expect(pointDeRetour([null, 3, 'x', ...journal], 'u3')).toBe('u2')
})

test('canRewind faux : pas de choix code', () => {
  expect(choixRetour({ canRewind: false }).map((c) => c.quoi)).toEqual(['conversation', 'annuler'])
  expect(choixRetour(null).map((c) => c.quoi)).toEqual(['conversation', 'annuler'])
})

test('choixRetour : les quatre choix dans l’ordre de la spec', () => {
  expect(choixRetour({ canRewind: true, filesChanged: ['a'] })).toEqual([
    { quoi: 'les-deux', libelle: 'Restaurer le code et la conversation' },
    { quoi: 'conversation', libelle: 'Restaurer la conversation' },
    { quoi: 'code', libelle: 'Restaurer le code' },
    { quoi: 'annuler', libelle: 'Annuler' }
  ])
})

test('choixRetour : rien de modifié, pas de choix code', () => {
  expect(choixRetour({ canRewind: true, filesChanged: [] }).map((c) => c.quoi)).toEqual([
    'conversation',
    'annuler'
  ])
})

test('resumeRetour : titre et détail', () => {
  expect(
    resumeRetour('Corrige le test de la ligne 42', {
      canRewind: true,
      filesChanged: ['a', 'b', 'c'],
      insertions: 12,
      deletions: 40
    })
  ).toEqual({
    titre: 'Revenir à « Corrige le test de la ligne 42 »',
    detail: '3 fichiers modifiés depuis (+12 −40)'
  })
  expect(
    resumeRetour('x', { canRewind: true, filesChanged: ['a'], insertions: 1, deletions: 0 }).detail
  ).toBe('1 fichier modifié depuis (+1 −0)')
  expect(resumeRetour('x', { canRewind: true, filesChanged: [] }).detail).toBe(
    'Aucun fichier à restaurer'
  )
  expect(resumeRetour('x', null).detail).toBe('Aucun fichier à restaurer')
  expect(resumeRetour('x', { canRewind: false, error: 'Pas de sauvegarde.' }).detail).toBe(
    'Pas de sauvegarde.'
  )
})

test('resumeRetour : titre coupé à 60 caractères, sur une ligne', () => {
  const t = resumeRetour('a'.repeat(80) + '\nsuite', null).titre
  expect(t).toBe(`Revenir à « ${'a'.repeat(59)}… »`)
  expect(resumeRetour('  deux\n lignes ', null).titre).toBe('Revenir à « deux lignes »')
})

test('estRefusCoupure', () => {
  expect(estRefusCoupure('Resume rejected by --resume-drops-turn: x')).toBe(true)
  expect(estRefusCoupure('Erreur : Resume rejected by --resume-drops-turn: x')).toBe(true)
  expect(estRefusCoupure('autre chose')).toBe(false)
})
