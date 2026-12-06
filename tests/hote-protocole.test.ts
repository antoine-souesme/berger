import { expect, test } from 'vitest'
import {
  cheminPrise,
  decoupeur,
  encoder,
  lireNouvelle,
  lireOrdre,
  type EtatHote,
  type Ordre
} from '../src/shared/hote'

const ORDRES: Ordre[] = [
  { n: 1, type: 'envoyer', texte: 'bonjour\nà toi' },
  { n: 2, type: 'arreter' },
  { n: 3, type: 'repondre', id: 'r1', reponse: { genre: 'permission', choix: 'non', mot: 'non' } },
  { n: 4, type: 'repondre', id: 'r2', reponse: { genre: 'question', reponses: { 'Q ?': 'A, B' } } },
  { n: 5, type: 'repondre', id: 'r3', reponse: { genre: 'plan', choix: 'auto' } },
  { n: 6, type: 'regler', quoi: 'modele', valeur: 'opus' },
  { n: 7, type: 'commandes' },
  { n: 8, type: 'nouvelle' },
  { n: 9, type: 'reprendre', session: 'abc-123' },
  { n: 10, type: 'relancer' },
  { n: 11, type: 'quitter' },
  { n: 12, type: 'arreter-fond', tache: 'b1' }
]

test('encoder puis decoupeur rend le message', () => {
  for (const o of ORDRES) {
    const ligne = encoder(o)
    expect(ligne.endsWith('\n')).toBe(true)
    expect(ligne.slice(0, -1)).not.toContain('\n')
    expect(decoupeur()(ligne)).toEqual([o])
    expect(lireOrdre(o)).toEqual(o)
  }
})

test('decoupeur garde une ligne coupée', () => {
  const d = decoupeur()
  expect(d('{"n":1,"ty')).toEqual([])
  expect(d('pe":"arreter"}\n')).toEqual([{ n: 1, type: 'arreter' }])
})

test('ligne invalide ignorée', () => {
  const d = decoupeur()
  expect(d('pas du json\n{"n":2,"type":"commandes"}\n')).toEqual([{ n: 2, type: 'commandes' }])
})

test('lireOrdre refuse une forme mauvaise', () => {
  expect(lireOrdre({ n: 1, type: 'envoyer' })).toBeNull()
  expect(lireOrdre({ n: 1, type: 'inconnu' })).toBeNull()
  expect(lireOrdre({ type: 'arreter' })).toBeNull()
  expect(lireOrdre(null)).toBeNull()
  expect(lireOrdre({ n: 1, type: 'regler', quoi: 'couleur', valeur: 'x' })).toBeNull()
  expect(
    lireOrdre({
      n: 1,
      type: 'repondre',
      id: 'a',
      reponse: { genre: 'permission', choix: 'peut-être' }
    })
  ).toBeNull()
})

test('lireNouvelle : état et résultats', () => {
  const etat: EtatHote = {
    protocole: 1,
    session: null,
    compte: '/m/.claude',
    dossier: '/m/x',
    travaille: false,
    demande: null,
    mode: null,
    modele: null,
    effort: null,
    contexte: null,
    cinqHeures: null,
    semaine: null,
    suggestion: null,
    erreur: null
  }
  expect(lireNouvelle({ type: 'etat', etat })).toEqual({ type: 'etat', etat })
  expect(lireNouvelle({ type: 'resultat', n: 3, ok: true })).toEqual({
    type: 'resultat',
    n: 3,
    ok: true
  })
  expect(lireNouvelle({ type: 'resultat', n: 3, ok: false, erreur: 'non' })).toEqual({
    type: 'resultat',
    n: 3,
    ok: false,
    erreur: 'non'
  })
  expect(lireNouvelle({ type: 'resultat', n: 3, ok: false })).toBeNull()
  expect(lireNouvelle({ type: 'etat' })).toBeNull()
})

test('cheminPrise', () => {
  expect(cheminPrise('/Users/a/.cache', 't12')).toBe('/Users/a/.cache/berger/hotes/t12.sock')
  expect(() => cheminPrise('/Users/a/.cache', '../x')).toThrow()
  expect(() => cheminPrise('/Users/a/.cache', '')).toThrow()
})
