import { expect, test } from 'vitest'
import {
  brouillonDuMessage,
  choixRetour,
  couperLignes,
  enchainerRetour,
  noteRestaures,
  estRefusCoupure,
  pointDeRetour,
  resumeRetour
} from '../src/shared/retour'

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

test('brouillonDuMessage : fichiers joints à part, texte remis', () => {
  expect(brouillonDuMessage('/a/b/c.png /a/d\\ e.txt Regarde /x/y/z.ts, puis [Image #1]')).toEqual({
    texte: 'Regarde /x/y/z.ts, puis',
    chemins: ['/a/b/c.png', '/a/d e.txt']
  })
  expect(brouillonDuMessage('Corrige le test')).toEqual({ texte: 'Corrige le test', chemins: [] })
})

test('couperLignes : jusqu’au point compris, rien après', () => {
  const l = journal.map((e) => JSON.stringify(e))
  expect(couperLignes(l, 'u2', false)).toEqual({ lignes: l.slice(0, 2), atteinte: true })
  expect(couperLignes(l.slice(0, 1), 'u2', false)).toEqual({
    lignes: l.slice(0, 1),
    atteinte: false
  })
  expect(couperLignes(l.slice(2), 'u2', true)).toEqual({ lignes: [], atteinte: true })
  expect(couperLignes(l, null, false)).toEqual({ lignes: l, atteinte: false })
})

test('noteRestaures', () => {
  expect(
    noteRestaures({ canRewind: true, filesChanged: ['a', 'b', 'c'], insertions: 12, deletions: 40 })
  ).toBe('Fichiers restaurés : 3 (+12 −40)')
})

test('enchainerRetour : le code d’abord, puis la conversation', async () => {
  const fait: string[] = []
  const faire = (o: { code?: object; conversation?: Error } = {}) => ({
    code: async () => {
      fait.push('code')
      return { canRewind: true, ...o.code }
    },
    conversation: async () => {
      fait.push('conversation')
      if (o.conversation) throw o.conversation
    }
  })
  await enchainerRetour('les-deux', faire())
  await enchainerRetour('code', faire())
  await enchainerRetour('conversation', faire())
  expect(fait).toEqual(['code', 'conversation', 'code', 'conversation'])
  // Code refusé : la conversation ne bouge pas.
  fait.length = 0
  await expect(
    enchainerRetour('les-deux', faire({ code: { canRewind: false, error: 'Pas de sauvegarde.' } }))
  ).rejects.toThrow('Pas de sauvegarde.')
  expect(fait).toEqual(['code'])
  // Code revenu, conversation refusée : il faut le dire.
  await expect(
    enchainerRetour('les-deux', faire({ conversation: new Error('Claude travaille.') }))
  ).rejects.toThrow('Le code est revenu, mais pas la conversation : Claude travaille.')
  await expect(
    enchainerRetour('conversation', faire({ conversation: new Error('Claude travaille.') }))
  ).rejects.toThrow(/^Claude travaille\.$/)
})
