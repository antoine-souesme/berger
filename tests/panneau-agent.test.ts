import { expect, test } from 'vitest'
import {
  MOD_AGENT,
  MOD_NOUVEAU,
  adresseAgent,
  adresseDuBloc,
  estAdresseAgent,
  lirePanneau,
  panneauDeAdresse,
  panneauxAgent,
  terminalDePanneau,
  type PlaceAgent
} from '../src/shared/panneau-agent'
import { programme } from '../src/shared/libelles'
import type { EtatHote } from '../src/shared/hote'

const props = { compte: '/h/.claude', dossier: '/a', session: null, berger: 'Berger' }

test('lirePanneau : terminal, écran de choix, agent, autre', () => {
  expect(lirePanneau({ terminal: 't1' })).toEqual({ genre: 'terminal', adresse: 't1' })
  expect(lirePanneau({ mod: MOD_NOUVEAU, props: { dossier: '/a' } })).toEqual({
    genre: 'nouveau',
    dossier: '/a'
  })
  expect(lirePanneau({ mod: MOD_AGENT, props })).toEqual({ genre: 'agent', props })
  expect(lirePanneau({ mod: 'files', props: {} })).toEqual({ genre: 'autre' })
  expect(lirePanneau({ mod: MOD_AGENT, props: {} })).toEqual({ genre: 'autre' })
  expect(lirePanneau(null)).toEqual({ genre: 'autre' })
  expect(lirePanneau({ mod: MOD_AGENT, props: { ...props, session: 's1' } })).toEqual({
    genre: 'agent',
    props: { ...props, session: 's1' }
  })
})

test('adresse fictive d’un panneau d’agent', () => {
  expect(adresseAgent('p1')).toBe('agent:p1')
  expect(estAdresseAgent('agent:p1')).toBe(true)
  expect(estAdresseAgent('t1')).toBe(false)
  expect(panneauDeAdresse('agent:p1')).toBe('p1')
  expect(panneauDeAdresse('t1')).toBe(null)
})

test('panneauxAgent trouve un bloc d’agent au fond d’un découpage', () => {
  const doc = {
    spaces: [
      {
        id: 'sp1',
        tabs: [
          {
            id: 'tb1',
            root: {
              type: 'row',
              id: 'r',
              children: [
                { type: 'block', id: 'p0', content: { terminal: 't1' } },
                {
                  type: 'column',
                  id: 'c',
                  children: [
                    { type: 'block', id: 'p1', content: { mod: MOD_AGENT, props } },
                    {
                      type: 'block',
                      id: 'p2',
                      content: { mod: MOD_NOUVEAU, props: { dossier: '/a' } }
                    }
                  ]
                }
              ]
            }
          }
        ]
      }
    ]
  }
  expect(panneauxAgent(doc)).toEqual([{ space: 'sp1', onglet: 'tb1', panneau: 'p1', props }])
  expect(panneauxAgent(null)).toEqual([])
})

const etat = (e: Partial<EtatHote> = {}): EtatHote => ({
  session: null,
  compte: '/h/.claude',
  dossier: '/a',
  travaille: false,
  demande: null,
  mode: null,
  modele: null,
  effort: null,
  contexte: null,
  cinqHeures: null,
  semaine: null,
  suggestion: null,
  erreur: null,
  version: null,
  debut: null,
  abonnement: null,
  coupe: null,
  ...e
})

test('terminalDePanneau : un faux terminal du core pour la colonne', () => {
  const p: PlaceAgent = { space: 'sp1', onglet: 'tb1', panneau: 'p1', props }
  const repos = terminalDePanneau(p, null, null, 0)
  expect(repos.address).toBe('agent:p1')
  expect(repos.state).toBe('live')
  expect(repos.labels).toEqual({ 'herdr.space': 'sp1', 'herdr.tab': 'tb1' })
  expect(repos.cwd).toBe('/a')
  expect(repos.status?.state).toBe('idle')
  expect(repos.status?.title).toBe('.claude')
  expect(programme(repos).nom).toBe('Claude Code')
  expect(programme(repos).icone).toBe('bot')
  const bloque = terminalDePanneau(
    p,
    etat({
      demande: {
        id: 'd1',
        genre: 'permission',
        outil: 'Bash',
        resume: '',
        detail: '',
        toujours: false
      }
    }),
    5,
    2
  )
  expect(bloque.status?.state).toBe('blocked')
  expect(bloque.status_ms).toBe(5)
  expect(bloque.turn).toBe(2)
  expect(terminalDePanneau(p, etat({ travaille: true }), null, 0).status?.state).toBe('working')
  expect(terminalDePanneau(p, etat({ erreur: 'x' }), null, 0).status?.state).toBe('error')
})

test('adresseDuBloc : terminal, agent, rien pour un écran de choix', () => {
  expect(adresseDuBloc({ id: 'p0', content: { terminal: 't1' } })).toBe('t1')
  expect(adresseDuBloc({ id: 'p1', content: { mod: MOD_AGENT, props } })).toBe('agent:p1')
  expect(adresseDuBloc({ id: 'p2', content: { mod: MOD_NOUVEAU, props: { dossier: '/a' } } })).toBe(
    null
  )
  expect(adresseDuBloc({ id: 'p3', content: { mod: 'files', props: {} } })).toBe(null)
})
