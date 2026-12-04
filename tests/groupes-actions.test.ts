import { expect, test } from 'vitest'
import { groupable, nombreActions, resumeGroupe } from '../src/shared/groupes-actions'

test('groupable : tout, modifications comprises, sauf une commande lancée par « ! »', () => {
  expect(groupable({})).toBe(true)
  expect(groupable({ parMoi: true })).toBe(false)
})

test('resumeGroupe : chaque sorte comptée, dans l’ordre où elle apparaît', () => {
  expect(resumeGroupe(['Bash', 'Read', 'Bash', 'Grep', 'Glob', 'Read', 'Bash'])).toBe(
    '3 commandes · 2 fichiers lus · 2 recherches'
  )
  expect(resumeGroupe(['Read', 'WebFetch', 'Skill'])).toBe('1 fichier lu · 1 page web · 1 autre')
  expect(resumeGroupe(['Read', 'Edit', 'Edit', 'Write'])).toBe(
    '1 fichier lu · 2 modifications · 1 fichier écrit'
  )
})

test('nombreActions : singulier et pluriel', () => {
  expect(nombreActions(1)).toBe('1 action')
  expect(nombreActions(11)).toBe('11 actions')
})
