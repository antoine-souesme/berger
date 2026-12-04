import { expect, test } from 'vitest'
import { groupable, nombreActions, resumeGroupe, resumeModifs } from '../src/shared/groupes-actions'

test('groupable : une modification garde sa carte', () => {
  expect(groupable({ nom: 'Bash', diff: null })).toBe(true)
  expect(groupable({ nom: 'Read', diff: null })).toBe(true)
  expect(groupable({ nom: 'Edit', diff: null })).toBe(false)
  expect(groupable({ nom: 'Write', diff: null })).toBe(false)
  expect(groupable({ nom: 'Outil', diff: { passages: [] } })).toBe(false)
})

test('resumeGroupe : chaque sorte comptée, dans l’ordre où elle apparaît', () => {
  expect(resumeGroupe(['Bash', 'Read', 'Bash', 'Grep', 'Glob', 'Read', 'Bash'])).toBe(
    '3 commandes · 2 fichiers lus · 2 recherches'
  )
  expect(resumeGroupe(['Read', 'WebFetch', 'Skill'])).toBe('1 fichier lu · 1 page web · 1 autre')
})

test('nombreActions : singulier et pluriel', () => {
  expect(nombreActions(1)).toBe('1 action')
  expect(nombreActions(11)).toBe('11 actions')
})

test('resumeModifs : un fichier créé, puis plusieurs modifiés', () => {
  const d = (plus: number, moins: number) => ({ plus, moins })
  expect(
    resumeModifs([{ fichier: '/a/poeme.md', resume: '', cree: true, diff: d(11, 0) }])
  ).toEqual({ verbe: 'Créé', cible: 'poeme.md', plus: 11, moins: 0 })
  expect(
    resumeModifs([
      { fichier: '/a/mer.md', resume: '', diff: d(6, 1) },
      { fichier: '/a/ville.md', resume: '', diff: d(6, 1) },
      { fichier: '/a/mer.md', resume: '', diff: d(1, 0) },
      { fichier: '/a/foret.md', resume: '', diff: d(5, 1) }
    ])
  ).toEqual({ verbe: 'Modifié', cible: '3 fichiers', plus: 18, moins: 3 })
  expect(
    resumeModifs([
      { fichier: '/a/x.md', resume: '', cree: true, diff: d(2, 0) },
      { fichier: '/a/y.md', resume: '', diff: d(1, 1) }
    ]).verbe
  ).toBe('Créé et modifié')
})
