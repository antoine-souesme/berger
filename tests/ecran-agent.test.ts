import { expect, test } from 'vitest'
import { lireChampClaude } from '../src/shared/ecran-agent'

const TRAIT = '─'.repeat(60)
const champ = (...lignes: string[]): string =>
  [
    '✽ Blanching… (4s · thinking)',
    TRAIT,
    ...lignes,
    TRAIT,
    '  Haiku 5.5 (medium) • essai',
    '  ⏵⏵ auto mode on'
  ].join('\n')

test('lireChampClaude : des messages en file à reprendre', () => {
  expect(lireChampClaude(champ('❯ Press up to edit queued messages'))).toEqual({
    texte: '',
    file: true
  })
})

test('lireChampClaude : les messages repris, sur plusieurs lignes', () => {
  expect(lireChampClaude(champ('❯ Réponds A', '  Réponds B', '  deuxième ligne'))).toEqual({
    texte: 'Réponds A\nRéponds B\ndeuxième ligne',
    file: false
  })
})

test('lireChampClaude : champ vide, ou pas de champ', () => {
  expect(lireChampClaude(champ('❯ '))).toEqual({ texte: '', file: false })
  expect(lireChampClaude(' Do you want to proceed?\n ❯ 1. Yes\n')).toBeNull()
})
