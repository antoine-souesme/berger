import { expect, test } from 'vitest'
import doc from './fixtures/herdr-app.json'
import mods from './fixtures/herdr-app-mods.json'
import {
  appliquer,
  idHerdr,
  placeDe,
  placeDuPanneau,
  terminauxRetires,
  type Action
} from '../src/shared/document'
import { MOD_AGENT, MOD_NOUVEAU } from '../src/shared/panneau-agent'
import { terminauxDeLArbre } from '../src/shared/spaces'

test('onglet.nouveau ajoute un onglet sans nom à la fin du space', () => {
  const d = appliquer(doc, {
    type: 'onglet.nouveau',
    space: 'sp2',
    onglet: 'tbN',
    panneau: 'pN',
    contenu: { terminal: 't7' }
  }) as any
  expect(d.spaces[1].tabs.map((t: any) => t.id)).toEqual(['tb3', 'tbN'])
  expect(d.spaces[1].tabs[1]).toEqual({
    id: 'tbN',
    name: '',
    root: {
      type: 'row',
      id: 'tbN',
      children: [{ type: 'block', id: 'pN', content: { terminal: 't7' }, size: { weight: 1 } }]
    }
  })
})

test('onglet.nouveau ne double pas un terminal que Herdr a déjà rangé', () => {
  expect(
    appliquer(doc, {
      type: 'onglet.nouveau',
      space: 'sp1',
      onglet: 'tbN',
      panneau: 'pN',
      contenu: { terminal: 't2b' }
    })
  ).toBe(doc)
})

test('panneau.diviser déplace un terminal adopté par Herdr au lieu de le doubler', () => {
  const d = appliquer(doc, {
    type: 'panneau.diviser',
    space: 'sp1',
    onglet: 'tb1',
    panneau: 'p1',
    sens: 'down',
    nouveau: 'pN',
    conteneur: 'sN',
    contenu: { terminal: 't2c' }
  }) as any
  expect(terminauxDeLArbre(d.spaces[0].tabs[0].root)).toEqual(['t2b', 't2c'])
})

test('panneau.diviser : terminal déjà juste à droite du panneau, rien ne change', () => {
  expect(
    appliquer(doc, {
      type: 'panneau.diviser',
      space: 'sp1',
      onglet: 'tb1',
      panneau: 'p1',
      sens: 'right',
      nouveau: 'pN',
      conteneur: 'sN',
      contenu: { terminal: 't2c' }
    })
  ).toBe(doc)
})

test('panneau.diviser ajoute un bloc neuf avec son terminal', () => {
  const d = appliquer(doc, {
    type: 'panneau.diviser',
    space: 'sp2',
    onglet: 'tb3',
    panneau: 'p4',
    sens: 'right',
    nouveau: 'pN',
    conteneur: 'sN',
    contenu: { terminal: 't8' }
  }) as any
  expect(d.spaces[1].tabs[0].root.children.map((c: any) => c.id)).toEqual(['p4', 'pN'])
  expect(d.spaces[1].tabs[0].root.children[1].content).toEqual({ terminal: 't8' })
})

test('fermer le dernier onglet ferme le space', () => {
  const d = appliquer(doc, { type: 'onglet.fermer', space: 'sp2', onglet: 'tb3' }) as any
  expect(d.spaces.map((s: any) => s.id)).toEqual(['sp1'])
})

test("fermer le dernier panneau ferme l'onglet", () => {
  const d = appliquer(doc, {
    type: 'panneau.fermer',
    space: 'sp1',
    onglet: 'tb2',
    panneau: 'p3'
  }) as any
  expect(d.spaces[0].tabs.map((t: any) => t.id)).toEqual(['tb1'])
})

test('renommer à vide rend le nom de place', () => {
  const d = appliquer(doc, {
    type: 'onglet.renommer',
    space: 'sp1',
    onglet: 'tb1',
    nom: '  '
  }) as any
  expect(d.spaces[0].tabs[0].name).toBe('')
})

test('renommer garde le nom sans espaces autour', () => {
  const d = appliquer(doc, { type: 'space.renommer', space: 'sp1', nom: ' essai ' }) as any
  expect(d.spaces[0].name).toBe('essai')
})

test('panneaux de mods et champs inconnus survivent à chaque action', () => {
  const actions: Action[] = [
    {
      type: 'onglet.nouveau',
      space: 'sp1',
      onglet: 'tbN',
      panneau: 'pN',
      contenu: { terminal: 't7' }
    },
    { type: 'onglet.renommer', space: 'sp1', onglet: 'tb1', nom: 'essai' },
    { type: 'onglet.fermer', space: 'sp2', onglet: 'tb3' },
    { type: 'space.renommer', space: 'sp1', nom: 'essai' },
    {
      type: 'panneau.diviser',
      space: 'sp1',
      onglet: 'tb1',
      panneau: 'p1',
      sens: 'down',
      nouveau: 'pN',
      conteneur: 'sN',
      contenu: { terminal: 't7' }
    },
    { type: 'panneau.fermer', space: 'sp1', onglet: 'tb1', panneau: 'p1' },
    { type: 'panneau.echanger', space: 'sp1', onglet: 'tb1', a: 'p1', b: 'pm' },
    { type: 'panneau.poids', space: 'sp1', onglet: 'tb1', conteneur: 'tb1', poids: [1, 2, 3] }
  ]
  for (const action of actions) {
    const d = appliquer(mods, action) as any
    expect(d).not.toBe(mods)
    const json = JSON.stringify(d)
    expect(json).toContain('"mod":"antoine-md"')
    expect(json).toContain('"inconnu":42')
    expect(json).toContain('"settled":true')
    expect(json).toContain('"machine":null')
  }
})

test("le document d'entrée n'est jamais modifié", () => {
  const avant = JSON.stringify(mods)
  appliquer(mods, { type: 'panneau.fermer', space: 'sp1', onglet: 'tb1', panneau: 'p1' })
  appliquer(mods, { type: 'onglet.renommer', space: 'sp1', onglet: 'tb1', nom: 'x' })
  expect(JSON.stringify(mods)).toBe(avant)
})

test('cible introuvable : même document', () => {
  expect(
    appliquer(doc, { type: 'panneau.fermer', space: 'sp1', onglet: 'tb1', panneau: 'zz' })
  ).toBe(doc)
  expect(appliquer(doc, { type: 'onglet.fermer', space: 'spZ', onglet: 'tb1' })).toBe(doc)
  expect(appliquer(doc, { type: 'space.renommer', space: 'spZ', nom: 'a' })).toBe(doc)
})

test('idHerdr', () => {
  expect(idHerdr('p')).toMatch(/^p[0-9a-f]{32}$/)
  expect(idHerdr('tb')).toMatch(/^tb[0-9a-f]{32}$/)
})

test('terminauxRetires : seulement ceux que l’action a vraiment retirés', () => {
  const apres = appliquer(doc, {
    type: 'panneau.fermer',
    space: 'sp1',
    onglet: 'tb1',
    panneau: 'p1'
  })
  expect(terminauxRetires(doc, apres)).toEqual(['t2b'])
  expect(terminauxRetires(doc, doc)).toEqual([])
  const sansOnglet = appliquer(doc, { type: 'onglet.fermer', space: 'sp2', onglet: 'tb3' })
  expect(terminauxRetires(doc, sansOnglet)).toEqual(['t3'])
})

test('placeDe : onglet et panneau qui contiennent un terminal', () => {
  expect(placeDe(doc, 't2c')).toEqual({ space: 'sp1', onglet: 'tb1', panneau: 'p2' })
  expect(placeDe(doc, 'tZ')).toBeNull()
})

test('space.nouveau ajoute un space à la fin, avec un onglet et un panneau', () => {
  const action: Action = {
    type: 'space.nouveau',
    space: 'spN',
    onglet: 'tbN',
    panneau: 'pN',
    contenu: { terminal: 't7' }
  }
  const d = appliquer(mods, action) as any
  expect(d.spaces.map((s: any) => s.id)).toEqual([
    ...(mods as any).spaces.map((s: any) => s.id),
    'spN'
  ])
  expect(d.spaces.at(-1)).toEqual({
    id: 'spN',
    name: '',
    tabs: [
      {
        id: 'tbN',
        name: '',
        root: {
          type: 'row',
          id: 'tbN',
          children: [{ type: 'block', id: 'pN', content: { terminal: 't7' }, size: { weight: 1 } }]
        }
      }
    ]
  })
  // Ce que Berger ne comprend pas est gardé tel quel.
  ;(mods as any).spaces.forEach((s: any, i: number) => expect(d.spaces[i]).toBe(s))
  for (const k of Object.keys(mods)) if (k !== 'spaces') expect(d[k]).toBe((mods as any)[k])
})

test('space.nouveau ne change rien si le terminal est déjà rangé ou le space existe', () => {
  const base = { type: 'space.nouveau', onglet: 'tbN', panneau: 'pN' } as const
  expect(appliquer(doc, { ...base, space: 'spN', contenu: { terminal: 't2b' } })).toBe(doc)
  expect(appliquer(doc, { ...base, space: 'sp1', contenu: { terminal: 't7' } })).toBe(doc)
})

test('space.fermer retire le space et rend tous ses terminaux', () => {
  const d = appliquer(doc, { type: 'space.fermer', space: 'sp1' }) as any
  expect(d.spaces.map((s: any) => s.id)).toEqual(['sp2'])
  expect(d.spaces[0]).toBe(doc.spaces[1])
  expect(terminauxRetires(doc, d)).toEqual(['t2b', 't2c', 't99'])
  expect(appliquer(doc, { type: 'space.fermer', space: 'inconnu' })).toBe(doc)
})

test('idHerdr accepte sp', () => expect(idHerdr('sp')).toMatch(/^sp[0-9a-f]{32}$/))

test('panneau.diviser pose un écran de choix', () => {
  const d = appliquer(doc, {
    type: 'panneau.diviser',
    space: 'sp1',
    onglet: 'tb2',
    panneau: 'p3',
    sens: 'right',
    nouveau: 'pN',
    conteneur: 'sN',
    contenu: { mod: MOD_NOUVEAU, props: { dossier: '/a' } }
  }) as any
  const blocs = d.spaces[0].tabs[1].root.children
  expect(blocs.map((b: any) => b.id)).toEqual(['p3', 'pN'])
  expect(blocs[1].content).toEqual({ mod: MOD_NOUVEAU, props: { dossier: '/a' } })
})

test('panneau.contenu remplace un écran de choix par un terminal, garde id et taille', () => {
  const avec = appliquer(doc, {
    type: 'panneau.diviser',
    space: 'sp1',
    onglet: 'tb2',
    panneau: 'p3',
    sens: 'right',
    nouveau: 'pN',
    conteneur: 'sN',
    contenu: { mod: MOD_NOUVEAU, props: { dossier: '/a' } }
  }) as any
  const d = appliquer(avec, {
    type: 'panneau.contenu',
    space: 'sp1',
    onglet: 'tb2',
    panneau: 'pN',
    contenu: { terminal: 't9' }
  }) as any
  const bloc = d.spaces[0].tabs[1].root.children[1]
  expect(bloc).toEqual({ ...avec.spaces[0].tabs[1].root.children[1], content: { terminal: 't9' } })
  expect(placeDuPanneau(d, 'pN')).toEqual({ space: 'sp1', onglet: 'tb2', panneau: 'pN' })
  expect(placeDuPanneau(d, 'inconnu')).toBeNull()
  // Panneau inconnu : rien ne change.
  expect(
    appliquer(d, {
      type: 'panneau.contenu',
      space: 'sp1',
      onglet: 'tb2',
      panneau: 'pZ',
      contenu: { terminal: 't9' }
    })
  ).toBe(d)
})

test('fermer un écran de choix ne retire aucun terminal', () => {
  const avant = appliquer(doc, {
    type: 'panneau.diviser',
    space: 'sp1',
    onglet: 'tb2',
    panneau: 'p3',
    sens: 'right',
    nouveau: 'pN',
    conteneur: 'sN',
    contenu: { mod: MOD_NOUVEAU, props: { dossier: '/a' } }
  })
  const apres = appliquer(avant, {
    type: 'panneau.fermer',
    space: 'sp1',
    onglet: 'tb2',
    panneau: 'pN'
  })
  expect(terminauxRetires(avant, apres)).toEqual([])
})

test('onglet.nouveau et space.nouveau avec un écran de choix', () => {
  const contenu = { mod: MOD_NOUVEAU, props: { dossier: '/a' } }
  const o = appliquer(doc, {
    type: 'onglet.nouveau',
    space: 'sp2',
    onglet: 'tbN',
    panneau: 'pN',
    contenu
  }) as any
  expect(o.spaces[1].tabs[1].root.children[0].content).toEqual(contenu)
  const s = appliquer(doc, {
    type: 'space.nouveau',
    space: 'spN',
    onglet: 'tbN',
    panneau: 'pN',
    contenu
  }) as any
  expect(s.spaces.at(-1).tabs[0].root.children[0].content).toEqual(contenu)
})

test('panneau.contenu : un terminal déjà rangé par Herdr ailleurs est déplacé, pas doublé', () => {
  const avec = appliquer(doc, {
    type: 'panneau.diviser',
    space: 'sp1',
    onglet: 'tb2',
    panneau: 'p3',
    sens: 'right',
    nouveau: 'pN',
    conteneur: 'sN',
    contenu: { mod: MOD_NOUVEAU, props: { dossier: '/a' } }
  })
  // Herdr a adopté t2c (déjà dans tb1) : il quitte tb1 et prend la place de l'écran de choix.
  const d = appliquer(avec, {
    type: 'panneau.contenu',
    space: 'sp1',
    onglet: 'tb2',
    panneau: 'pN',
    contenu: { terminal: 't2c' }
  }) as any
  expect(terminauxDeLArbre(d.spaces[0].tabs[0].root)).toEqual(['t2b'])
  expect(terminauxDeLArbre(d.spaces[0].tabs[1].root)).toEqual(['t99', 't2c'])
})

test('panneau.contenu : le bloc est retrouvé même déplacé dans un autre onglet', () => {
  const avec = appliquer(doc, {
    type: 'panneau.diviser',
    space: 'sp1',
    onglet: 'tb2',
    panneau: 'p3',
    sens: 'right',
    nouveau: 'pN',
    conteneur: 'sN',
    contenu: { mod: MOD_NOUVEAU, props: { dossier: '/a' } }
  })
  const d = appliquer(avec, {
    type: 'panneau.contenu',
    space: 'sp1',
    onglet: 'tb1',
    panneau: 'pN',
    contenu: { terminal: 't9' }
  }) as any
  expect(terminauxDeLArbre(d.spaces[0].tabs[1].root)).toEqual(['t99', 't9'])
})

test('panneau.contenu : un panneau d’agent donne son dossier au space qui n’en a pas', () => {
  const props = { compte: '/h/.claude', dossier: '/a/projet', session: null, berger: 'Berger' }
  const neuf = appliquer(doc, {
    type: 'space.nouveau',
    space: 'spN',
    onglet: 'tbN',
    panneau: 'pN',
    contenu: { terminal: 'tX' }
  }) as any
  expect(neuf.spaces.find((s: any) => s.id === 'spN').folder).toBeUndefined()
  const d = appliquer(neuf, {
    type: 'panneau.contenu',
    space: 'spN',
    onglet: 'tbN',
    panneau: 'pN',
    contenu: { mod: MOD_AGENT, props }
  }) as any
  expect(d.spaces.find((s: any) => s.id === 'spN').folder).toBe('/a/projet')
  // Un space qui a déjà son dossier le garde.
  const autre = appliquer(doc, {
    type: 'panneau.contenu',
    space: 'sp1',
    onglet: 'tb2',
    panneau: 'p3',
    contenu: { mod: MOD_AGENT, props }
  }) as any
  expect(autre.spaces[0].folder).toBe('/x/oovrage')
})

test('space.nouveau : le space prend le dossier de son écran de choix', () => {
  const d = appliquer(doc, {
    type: 'space.nouveau',
    space: 'spN',
    onglet: 'tbN',
    panneau: 'pN',
    contenu: { mod: MOD_NOUVEAU, props: { dossier: '/h/projet' } }
  }) as any
  expect(d.spaces.find((s: any) => s.id === 'spN').folder).toBe('/h/projet')
})

test('panneau.props : seulement sur un panneau d’agent de ce Berger', () => {
  const props = { compte: '/h/.claude', dossier: '/a', session: null, berger: 'Berger' }
  const agent = appliquer(doc, {
    type: 'panneau.contenu',
    space: 'sp1',
    onglet: 'tb2',
    panneau: 'p3',
    contenu: { mod: MOD_AGENT, props }
  }) as any
  const d = appliquer(agent, {
    type: 'panneau.props',
    panneau: 'p3',
    berger: 'Berger',
    props: { ...props, session: 's2' }
  }) as any
  expect(d.spaces[0].tabs[1].root.children[0].content.props.session).toBe('s2')
  // Devenu un terminal entre-temps, ou à un autre Berger : rien ne change.
  const terminal = appliquer(agent, {
    type: 'panneau.contenu',
    space: 'sp1',
    onglet: 'tb2',
    panneau: 'p3',
    contenu: { terminal: 't9' }
  })
  const p = { type: 'panneau.props', panneau: 'p3', berger: 'Berger', props } as const
  expect(appliquer(terminal, p)).toBe(terminal)
  expect(appliquer(agent, { ...p, berger: 'Berger-dev' })).toBe(agent)
})
