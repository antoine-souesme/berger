import { expect, test } from 'vitest'
import { apercuTexte, lireNotifications, SORTES_NOTIFICATIONS } from '../src/shared/notifications'

test('sortes : « Texte copié » allumée par défaut', () => {
  expect(SORTES_NOTIFICATIONS.map((s) => [s.id, s.nom, s.parDefaut])).toEqual([
    ['copie', 'Texte copié', true],
    ['arrierePlan', 'Mise en arrière-plan refusée', true],
    ['retour', 'Retour en arrière impossible', true],
    ['rechargement', 'Rechargement', true]
  ])
})

test('réglage : absent ou invalide = défaut, clés inconnues ignorées', () => {
  expect(lireNotifications(undefined)).toEqual({
    copie: true,
    arrierePlan: true,
    retour: true,
    rechargement: true
  })
  expect(lireNotifications({ copie: false })).toEqual({
    copie: false,
    arrierePlan: true,
    retour: true,
    rechargement: true
  })
  expect(lireNotifications({ copie: 'non', autre: true })).toEqual({
    copie: true,
    arrierePlan: true,
    retour: true,
    rechargement: true
  })
  expect(lireNotifications([false])).toEqual({
    copie: true,
    arrierePlan: true,
    retour: true,
    rechargement: true
  })
})

test('aperçu : première ligne non vide, sans espaces de bord', () => {
  expect(apercuTexte('\n  ls -la  \nx')).toBe('ls -la')
  expect(apercuTexte('un')).toBe('un')
  expect(apercuTexte('  \n ')).toBe('')
})
