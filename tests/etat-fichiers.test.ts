import { expect, test } from 'vitest'
import {
  ajouterDossier,
  basculerDeplie,
  basculerRacine,
  deplacerOnglet,
  deplacerRacine,
  desepingler,
  deWorkspace,
  epingler,
  estImage,
  pourVisionneuse,
  fermerFichierWs,
  garderFichier,
  libellesOnglets,
  lireEtatFichiers,
  ongletsFichiers,
  oublierWorkspace,
  ouvrirEnPassage,
  ouvrirFichiers,
  racines,
  reprendreFichiersDeHerdr,
  retirerAbsents,
  retirerDossier,
  suivreDeplacement,
  toutReplier,
  deplierJusqua
} from '../src/shared/etat-fichiers'

// Cas utiles repris de ~/dev/playground/herdr-app-mod/tests/files.test.mjs.
const ws = 'ws-a'

test('ouvrir ajoute à la fin des ouverts et en tête des récents, sans doublon', () => {
  let e = ouvrirFichiers({}, ws, ['/p/a.ts', '/p/b.ts'])
  e = ouvrirFichiers(e, ws, ['/p/a.ts'])
  expect(deWorkspace(e, ws).ouverts).toEqual(['/p/a.ts', '/p/b.ts'])
  expect(deWorkspace(e, ws).recents).toEqual(['/p/a.ts', '/p/b.ts'])
})

test('les récents sont 30 au plus', () => {
  const chemins = Array.from({ length: 40 }, (_, i) => `/p/${i}`)
  expect(deWorkspace(ouvrirFichiers({}, ws, chemins), ws).recents).toHaveLength(30)
})

test('épinglés en premier, désépingler remet dans les ouverts', () => {
  let e = ouvrirFichiers({}, ws, ['/p/a.ts', '/p/b.ts'])
  e = epingler(e, ws, '/p/b.ts')
  expect(ongletsFichiers(e, ws)).toEqual([
    { chemin: '/p/b.ts', epingle: true, passage: false },
    { chemin: '/p/a.ts', epingle: false, passage: false }
  ])
  e = desepingler(e, ws, '/p/b.ts')
  expect(ongletsFichiers(e, ws).every((o) => !o.epingle)).toBe(true)
  expect(deWorkspace(e, ws).ouverts[0]).toBe('/p/b.ts')
})

test('ouvrir un épinglé ne le double pas', () => {
  const e = ouvrirFichiers(epingler(ouvrirFichiers({}, ws, ['/p/a']), ws, '/p/a'), ws, ['/p/a'])
  expect(ongletsFichiers(e, ws)).toEqual([{ chemin: '/p/a', epingle: true, passage: false }])
})

test('fermer retire un onglet épinglé comme un ouvert', () => {
  const e = fermerFichierWs(
    epingler(ouvrirFichiers({}, ws, ['/p/a.ts']), ws, '/p/a.ts'),
    ws,
    '/p/a.ts'
  )
  expect(ongletsFichiers(e, ws)).toEqual([])
})

test('suivreDeplacement : un fichier, et tout ce qui est sous un dossier, dans tous les workspaces', () => {
  let e = ouvrirFichiers({}, ws, ['/p/src/a.ts', '/p/src2/b.ts'])
  e = epingler(ouvrirFichiers(e, 'ws-b', ['/p/src/x/c.ts']), 'ws-b', '/p/src/x/c.ts')
  e = suivreDeplacement(e, [['/p/src', '/p/lib/src']])
  expect(deWorkspace(e, ws).ouverts).toEqual(['/p/lib/src/a.ts', '/p/src2/b.ts'])
  expect(deWorkspace(e, ws).recents[0]).toBe('/p/src2/b.ts')
  expect(deWorkspace(e, 'ws-b').epingles).toEqual(['/p/lib/src/x/c.ts'])
})

test('retirerAbsents retire sans toucher aux autres', () => {
  const e = retirerAbsents(ouvrirFichiers({}, ws, ['/p/a', '/p/b']), (c) => c !== '/p/a')
  expect(deWorkspace(e, ws).ouverts).toEqual(['/p/b'])
})

test('reprendreFichiersDeHerdr lit folders, recent et files (pinned, open)', () => {
  const e = reprendreFichiersDeHerdr({
    'antoine.folders': { [ws]: ['/d'] },
    'antoine.recent': { [ws]: ['/r'] },
    'antoine.files': { [ws]: { pinned: ['/e'], open: ['/o'], shown: '/o' } },
    'autre.cle': 1
  })
  expect(deWorkspace(e, ws)).toEqual({
    epingles: ['/e'],
    ouverts: ['/o'],
    recents: ['/r'],
    dossiers: ['/d'],
    ordreRacines: [],
    deplies: [],
    replies: [],
    passage: []
  })
  expect(reprendreFichiersDeHerdr(null)).toEqual({})
})

test('lireEtatFichiers : null si ce n’est pas un objet, champs manquants complétés', () => {
  expect(lireEtatFichiers('x')).toBeNull()
  expect(lireEtatFichiers([])).toBeNull()
  expect(deWorkspace(lireEtatFichiers({ [ws]: { ouverts: ['/a'] } })!, ws).epingles).toEqual([])
})

test('racines : spaces puis dossiers ajoutés, sans doublon, dans l’ordre retenu', () => {
  const f = { ...deWorkspace({}, ws), dossiers: ['/b', '/x'], ordreRacines: ['/x', '/a'] }
  expect(racines(['/a', '/b', '/a'], f)).toEqual(['/x', '/a', '/b'])
  expect(racines([], { ...deWorkspace({}, ws), dossiers: ['/d'] })).toEqual(['/d'])
})

test('deplacerRacine retient l’ordre complet', () => {
  const e = deplacerRacine({}, ws, ['/a', '/b', '/c'], '/c', 0)
  expect(racines(['/a', '/b'], { ...deWorkspace(e, ws), dossiers: ['/c'] })).toEqual([
    '/c',
    '/a',
    '/b'
  ])
})

test('libellesOnglets : le dossier seulement quand deux noms se ressemblent, assez profond pour les distinguer', () => {
  const l = libellesOnglets(['/p/src/main/index.ts', '/p/src/renderer/index.ts', '/p/a.md'])
  expect(l.get('/p/src/main/index.ts')).toEqual({ nom: 'index.ts', dossier: 'main' })
  expect(l.get('/p/a.md')).toEqual({ nom: 'a.md', dossier: '' })
  const m = libellesOnglets(['/x/src/index.ts', '/y/src/index.ts'])
  expect(m.get('/x/src/index.ts')!.dossier).toBe('x/src')
})

test('estImage', () => {
  expect(estImage('/a/B.PNG')).toBe(true)
  expect(estImage('/a/logo.svg')).toBe(true)
  expect(estImage('/a/x.tif')).toBe(true)
  expect(estImage('/a/x.jpeg')).toBe(true)
  expect(estImage('/a/x.ts')).toBe(false)
})

test('pourVisionneuse : images et vidéos', () => {
  expect(pourVisionneuse('/a/B.png')).toBe(true)
  expect(pourVisionneuse('/a/film.mp4')).toBe(true)
  expect(pourVisionneuse('/a/x.md')).toBe(false)
})

test('basculerDeplie, toutReplier, oublierWorkspace, ajouter et retirer un dossier', () => {
  let e = basculerDeplie({}, ws, '/p/src')
  expect(deWorkspace(e, ws).deplies).toEqual(['/p/src'])
  e = basculerRacine(e, ws, '/p')
  e = toutReplier(ajouterDossier(e, ws, '/d'), ws, ['/p', '/d'])
  // Comme VS Code : les racines se replient aussi.
  expect(deWorkspace(e, ws)).toMatchObject({ deplies: [], replies: ['/p', '/d'], dossiers: ['/d'] })
  expect(deWorkspace(retirerDossier(e, ws, '/d'), ws).dossiers).toEqual([])
  expect(oublierWorkspace(e, ws)[ws]).toBeUndefined()
})

test('rien ne change : même référence', () => {
  const e = ouvrirFichiers({}, ws, ['/p/a'])
  expect(ajouterDossier(ajouterDossier(e, ws, '/d'), ws, '/d')).toEqual(ajouterDossier(e, ws, '/d'))
  expect(retirerAbsents(e, () => true)).toBe(e)
  expect(suivreDeplacement(e, [['/q', '/r']])).toBe(e)
})

test('déplacer un onglet de fichier le met à sa nouvelle place', () => {
  const e = ouvrirFichiers({}, ws, ['/p/a', '/p/b', '/p/c'])
  expect(deWorkspace(deplacerOnglet(e, ws, '/p/a', 2), ws).ouverts).toEqual([
    '/p/b',
    '/p/c',
    '/p/a'
  ])
  expect(deWorkspace(deplacerOnglet(e, ws, '/p/c', 0), ws).ouverts).toEqual([
    '/p/c',
    '/p/a',
    '/p/b'
  ])
})

test('un onglet déplacé reste dans son groupe (épinglés devant, ouverts derrière)', () => {
  let e = ouvrirFichiers({}, ws, ['/p/a', '/p/b', '/p/c', '/p/d'])
  e = epingler(epingler(e, ws, '/p/a'), ws, '/p/b')
  // Un ouvert tiré parmi les épinglés va en tête des ouverts.
  expect(deWorkspace(deplacerOnglet(e, ws, '/p/d', 0), ws).ouverts).toEqual(['/p/d', '/p/c'])
  // Un épinglé tiré parmi les ouverts va à la fin des épinglés.
  const f = deplacerOnglet(e, ws, '/p/a', 3)
  expect(deWorkspace(f, ws).epingles).toEqual(['/p/b', '/p/a'])
  expect(deWorkspace(f, ws).ouverts).toEqual(['/p/c', '/p/d'])
})

test("deplierJusqua déplie la racine la plus proche et les dossiers jusqu'au fichier", () => {
  const ws = 'w'
  let e = toutReplier({}, ws, ['/p', '/p/sous', '/q'])
  e = deplierJusqua(e, ws, ['/p', '/p/sous', '/q'], '/p/sous/a/b/f.ts')
  expect(deWorkspace(e, ws).replies).toEqual(['/p', '/q'])
  expect(deWorkspace(e, ws).deplies).toEqual(['/p/sous/a', '/p/sous/a/b'])
  // Déjà déplié : rien ne change ; hors des racines : rien non plus.
  expect(deplierJusqua(e, ws, ['/p', '/p/sous', '/q'], '/p/sous/a/b/g.ts')).toBe(e)
  expect(deplierJusqua(e, ws, ['/p'], '/pp/f.ts')).toBe(e)
})

test('ouvrir en passage ajoute un onglet de passage à la fin des ouverts', () => {
  const e = ouvrirEnPassage(ouvrirFichiers({}, ws, ['/p/a.ts']), ws, '/p/b.ts')
  expect(deWorkspace(e, ws).ouverts).toEqual(['/p/a.ts', '/p/b.ts'])
  expect(deWorkspace(e, ws).passage).toEqual(['/p/b.ts'])
  expect(deWorkspace(e, ws).recents[0]).toBe('/p/b.ts')
  expect(ongletsFichiers(e, ws).map((o) => o.passage)).toEqual([false, true])
})

test("un nouveau passage prend la place de l'ancien dans la barre", () => {
  let e = ouvrirEnPassage(ouvrirFichiers({}, ws, ['/p/a.ts']), ws, '/p/b.ts')
  e = ouvrirFichiers(e, ws, ['/p/c.ts'])
  e = ouvrirEnPassage(e, ws, '/p/d.ts')
  expect(deWorkspace(e, ws).ouverts).toEqual(['/p/a.ts', '/p/d.ts', '/p/c.ts'])
  expect(deWorkspace(e, ws).passage).toEqual(['/p/d.ts'])
})

test('ouvrir en passage un fichier déjà ouvert ou épinglé ne change pas les onglets', () => {
  let e = ouvrirEnPassage(ouvrirFichiers({}, ws, ['/p/a.ts']), ws, '/p/b.ts')
  e = epingler(ouvrirFichiers(e, ws, ['/p/c.ts']), ws, '/p/c.ts')
  for (const c of ['/p/a.ts', '/p/b.ts', '/p/c.ts']) {
    const apres = ouvrirEnPassage(e, ws, c)
    expect(deWorkspace(apres, ws).ouverts).toEqual(deWorkspace(e, ws).ouverts)
    expect(deWorkspace(apres, ws).epingles).toEqual(['/p/c.ts'])
    expect(deWorkspace(apres, ws).passage).toEqual(['/p/b.ts'])
  }
})

test('ouvrir (gardé) le fichier de passage le garde, sans doublon', () => {
  let e = ouvrirEnPassage({}, ws, '/p/a.ts')
  e = ouvrirFichiers(e, ws, ['/p/a.ts'])
  expect(deWorkspace(e, ws).ouverts).toEqual(['/p/a.ts'])
  expect(deWorkspace(e, ws).passage).toEqual([])
})

test('garder, épingler, déplacer ou fermer met fin au passage', () => {
  const base = ouvrirEnPassage(ouvrirFichiers({}, ws, ['/p/a.ts']), ws, '/p/b.ts')
  expect(deWorkspace(garderFichier(base, ws, '/p/b.ts'), ws).passage).toEqual([])
  expect(deWorkspace(epingler(base, ws, '/p/b.ts'), ws).passage).toEqual([])
  expect(deWorkspace(deplacerOnglet(base, ws, '/p/b.ts', 0), ws).passage).toEqual([])
  const ferme = fermerFichierWs(base, ws, '/p/b.ts')
  expect(deWorkspace(ferme, ws).passage).toEqual([])
  expect(deWorkspace(ferme, ws).ouverts).toEqual(['/p/a.ts'])
  expect(garderFichier(base, ws, '/p/a.ts')).toBe(base)
})

test('le passage suit un renommage et disparaît avec un fichier supprimé', () => {
  const base = ouvrirEnPassage({}, ws, '/p/a.ts')
  expect(deWorkspace(suivreDeplacement(base, [['/p/a.ts', '/q/a.ts']]), ws).passage).toEqual([
    '/q/a.ts'
  ])
  expect(
    deWorkspace(
      retirerAbsents(base, () => false),
      ws
    ).passage
  ).toEqual([])
})

test('un état sans passage, ou au passage hors des ouverts, se relit proprement', () => {
  expect(lireEtatFichiers({ [ws]: { ouverts: ['/p/a.ts'] } })![ws].passage).toEqual([])
  expect(
    lireEtatFichiers({ [ws]: { ouverts: ['/p/a.ts'], passage: ['/p/z.ts'] } })![ws].passage
  ).toEqual([])
  expect(
    lireEtatFichiers({
      [ws]: { ouverts: ['/p/a.ts', '/p/b.ts'], passage: ['/p/a.ts', '/p/b.ts'] }
    })![ws].passage
  ).toEqual(['/p/a.ts'])
})

test("un fichier Sans titre ne s'ouvre jamais en passage", () => {
  const e = ouvrirEnPassage({}, ws, 'sans-titre:/Sans titre-1')
  expect(deWorkspace(e, ws).passage).toEqual([])
})

test("un onglet de passage modifié hors de l'éditeur affiché n'est pas remplacé", () => {
  const base = ouvrirEnPassage(ouvrirFichiers({}, ws, ['/p/a.ts']), ws, '/p/b.ts')
  const e = ouvrirEnPassage(base, ws, '/p/c.ts', (c) => c === '/p/b.ts')
  expect(deWorkspace(e, ws).ouverts).toEqual(['/p/a.ts', '/p/b.ts', '/p/c.ts'])
  expect(deWorkspace(e, ws).passage).toEqual(['/p/c.ts'])
})
