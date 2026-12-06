import { expect, test } from 'vitest'
import type { EtatHote } from '../src/shared/hote'
import {
  etatCoreDe,
  lecteurSaisie,
  ligneEvenement,
  ligneTitre,
  rapport7501
} from '../src/shared/terminal-hote'

const BASE: EtatHote = {
  protocole: 1,
  session: '1a2b3c4d-0000',
  compte: '/m/.claude-antoine',
  dossier: '/m/dev/x',
  travaille: false,
  demande: null,
  mode: 'default',
  modele: null,
  effort: null,
  contexte: null,
  cinqHeures: null,
  semaine: null,
  suggestion: null,
  erreur: null
}
const PERMISSION = {
  id: 'a',
  genre: 'permission' as const,
  outil: 'Bash',
  resume: 'Bash : ls',
  detail: 'ls',
  toujours: false
}

test('rapport blocked permission', () => {
  expect(rapport7501('blocked', 'permission')).toBe(
    '\x1b]7501;state=blocked:kind=permission:app=claude\x07'
  )
  expect(rapport7501('idle')).toBe('\x1b]7501;state=idle:app=claude\x07')
  expect(rapport7501('clear')).toBe('\x1b]7501;state=clear\x07')
})

test('msg nettoyé', () => {
  expect(rapport7501('error', undefined, 'a:b\n')).toBe(
    '\x1b]7501;state=error:msg=a b:app=claude\x07'
  )
  expect(rapport7501('error', undefined, 'x\x07\x1by')).toBe(
    '\x1b]7501;state=error:msg=x y:app=claude\x07'
  )
})

test('etatCoreDe', () => {
  expect(etatCoreDe(BASE)).toBe('idle')
  expect(etatCoreDe({ ...BASE, travaille: true })).toBe('working')
  expect(etatCoreDe({ ...BASE, travaille: true, demande: PERMISSION })).toBe('blocked')
  expect(etatCoreDe({ ...BASE, erreur: 'boum' })).toBe('error')
})

test('ligneTitre', () => {
  expect(ligneTitre(BASE, '/m')).toBe(
    'Vue agent de Berger · compte antoine · ~/dev/x · conversation 1a2b3c4d'
  )
  expect(ligneTitre({ ...BASE, compte: '/m/.claude', session: null }, '/m')).toBe(
    'Vue agent de Berger · compte claude · ~/dev/x'
  )
})

test('ligneEvenement', () => {
  expect(ligneEvenement(BASE, { ...BASE, demande: PERMISSION })).toBe(
    'Autorisation demandée : Bash'
  )
  expect(ligneEvenement(BASE, { ...BASE })).toBeNull()
  expect(ligneEvenement(BASE, { ...BASE, travaille: true })).toBe('Message reçu')
  expect(ligneEvenement({ ...BASE, travaille: true }, BASE)).toBe('Fini')
  expect(
    ligneEvenement(BASE, { ...BASE, demande: { id: 'q', genre: 'question', questions: [] } })
  ).toBe('Question posée')
  expect(
    ligneEvenement(BASE, { ...BASE, demande: { id: 'p', genre: 'plan', plan: '', modes: [] } })
  ).toBe('Plan proposé')
  expect(ligneEvenement(BASE, { ...BASE, erreur: 'boum' })).toBe('Erreur : boum')
})

test('collage entier', () => {
  expect(lecteurSaisie()('\x1b[200~bonjour\nà toi\x1b[201~')).toEqual([
    { type: 'texte', texte: 'bonjour\nà toi' }
  ])
})

test('texte tapé puis Entrée', () => {
  const l = lecteurSaisie()
  expect(l('sal')).toEqual([])
  expect(l('ux\x7f\x7fut')).toEqual([])
  expect(l('\r')).toEqual([{ type: 'texte', texte: 'salut' }])
  expect(l('\r')).toEqual([])
})

test('Échap et Ctrl-C arrêtent', () => {
  expect(lecteurSaisie()('\x1b')).toEqual([{ type: 'arret' }])
  expect(lecteurSaisie()('\x03')).toEqual([{ type: 'arret' }])
  // une flèche n'est pas Échap seul
  expect(lecteurSaisie()('\x1b[A')).toEqual([])
})

test('collage coupé en deux morceaux', () => {
  const l = lecteurSaisie()
  expect(l('\x1b[200~bon')).toEqual([])
  expect(l('jour\x1b[20')).toEqual([])
  expect(l('1~')).toEqual([{ type: 'texte', texte: 'bonjour' }])
})

test('hc send : texte collé puis Entrée', () => {
  const l = lecteurSaisie()
  expect(l('\x1b[200~<hc from="t1">fini</hc>\x1b[201~\r')).toEqual([
    { type: 'texte', texte: '<hc from="t1">fini</hc>' }
  ])
})
