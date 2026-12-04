import { expect, test } from 'vitest'
import { groupable, nombreActions, resumeGroupe } from '../src/shared/groupes-actions'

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
