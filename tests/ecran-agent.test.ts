import { expect, test } from 'vitest'
import { MODELES, MODES_PROPOSES, lireChampClaude, nomModele } from '../src/shared/ecran-agent'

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

test('nomModele : le nom lisible d’un identifiant de modèle', () => {
  expect(nomModele('claude-opus-5-5')).toBe('Opus 5.5')
  expect(nomModele('claude-fable-5-2[1m]')).toBe('Fable 5.2')
  expect(nomModele('claude-haiku-4-5-20251001')).toBe('Haiku 4.5')
  expect(nomModele('sonnet')).toBe('Sonnet')
  expect(nomModele('Opus 5.5')).toBe('Opus 5.5')
})

test('modes de l’hôte : manuel, modifications, plan, auto ; jamais sans autorisation', () => {
  expect(MODES_PROPOSES.map((m) => m.id)).toEqual(['default', 'acceptEdits', 'plan', 'auto'])
  expect(MODELES.map((m) => m.valeur)).toEqual(['opus', 'fable', 'sonnet', 'haiku'])
})
