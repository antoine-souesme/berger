import { expect, test } from 'vitest'
import { demandeDe, resultatDe, resumeOutil } from '../src/shared/demandes'

const QUESTION = {
  questions: [
    {
      question: 'Quelles couleurs ?',
      header: 'Couleurs',
      options: [
        { label: 'Rouge', description: 'chaud' },
        { label: 'Bleu', description: 'froid' }
      ],
      multiSelect: true
    }
  ]
}

test('question devient une carte à cases', () => {
  expect(demandeDe('q1', 'AskUserQuestion', QUESTION, undefined)).toEqual({
    id: 'q1',
    genre: 'question',
    questions: [
      {
        question: 'Quelles couleurs ?',
        entete: 'Couleurs',
        options: [
          { libelle: 'Rouge', detail: 'chaud' },
          { libelle: 'Bleu', detail: 'froid' }
        ],
        plusieurs: true
      }
    ]
  })
})

test('réponse à une question', () => {
  const d = demandeDe('q1', 'AskUserQuestion', QUESTION, undefined)
  const r = resultatDe(
    d,
    { genre: 'question', reponses: { 'Quelles couleurs ?': 'Rouge, Bleu' } },
    QUESTION,
    undefined
  )
  expect(r).toEqual({
    behavior: 'allow',
    updatedInput: { ...QUESTION, answers: { 'Quelles couleurs ?': 'Rouge, Bleu' } }
  })
})

test('plan : mode choisi', () => {
  const entree = { plan: '# Plan\n1. faire' }
  const d = demandeDe('p1', 'ExitPlanMode', entree, undefined)
  expect(d).toEqual({
    id: 'p1',
    genre: 'plan',
    plan: '# Plan\n1. faire',
    modes: ['auto', 'acceptEdits', 'default']
  })
  expect(resultatDe(d, { genre: 'plan', choix: 'acceptEdits' }, entree, undefined)).toEqual({
    behavior: 'allow',
    updatedInput: entree,
    updatedPermissions: [{ type: 'setMode', mode: 'acceptEdits', destination: 'session' }]
  })
})

test('plan : continuer avec un mot', () => {
  const entree = { plan: 'x' }
  const d = demandeDe('p1', 'ExitPlanMode', entree, undefined)
  expect(
    resultatDe(
      d,
      { genre: 'plan', choix: 'continuer', mot: 'Ajoute des tests.' },
      entree,
      undefined
    )
  ).toEqual({
    behavior: 'deny',
    message: 'Ajoute des tests.'
  })
  expect(resultatDe(d, { genre: 'plan', choix: 'continuer' }, entree, undefined)).toEqual({
    behavior: 'deny',
    message: 'Continue à planifier.'
  })
})

test('permission sans suggestion : pas de toujours', () => {
  const d = demandeDe(
    'a1',
    'Bash',
    { command: 'npm test', description: 'Lance les tests' },
    undefined
  )
  expect(d).toEqual({
    id: 'a1',
    genre: 'permission',
    outil: 'Bash',
    resume: 'Bash : npm test',
    detail: 'npm test',
    toujours: false
  })
  expect(
    demandeDe('a1', 'Bash', { command: 'ls' }, []).genre === 'permission' &&
      (demandeDe('a1', 'Bash', { command: 'ls' }, []) as { toujours: boolean }).toujours
  ).toBe(false)
  expect(
    resultatDe(d, { genre: 'permission', choix: 'oui' }, { command: 'npm test' }, undefined)
  ).toEqual({
    behavior: 'allow',
    updatedInput: { command: 'npm test' }
  })
})

test('toujours rend les suggestions', () => {
  const sugg = [
    {
      type: 'addRules',
      rules: [{ toolName: 'Bash', ruleContent: 'npm test' }],
      behavior: 'allow',
      destination: 'localSettings'
    }
  ]
  const d = demandeDe('a1', 'Bash', { command: 'npm test' }, sugg)
  expect(d.genre === 'permission' && d.toujours).toBe(true)
  expect(
    resultatDe(d, { genre: 'permission', choix: 'toujours' }, { command: 'npm test' }, sugg)
  ).toEqual({
    behavior: 'allow',
    updatedInput: { command: 'npm test' },
    updatedPermissions: sugg
  })
})

test('refus avec un mot', () => {
  const d = demandeDe('a1', 'Bash', { command: 'rm x' }, undefined)
  expect(
    resultatDe(d, { genre: 'permission', choix: 'non', mot: 'Pas ça.' }, {}, undefined)
  ).toEqual({
    behavior: 'deny',
    message: 'Pas ça.'
  })
  expect(resultatDe(d, { genre: 'permission', choix: 'non' }, {}, undefined)).toEqual({
    behavior: 'deny',
    message: 'Refusé par Antoine.'
  })
})

test('resumeOutil Bash et Edit', () => {
  expect(resumeOutil('Bash', { command: 'npm test' })).toBe('Bash : npm test')
  expect(resumeOutil('Edit', { file_path: 'src/a.ts' })).toBe('Edit : src/a.ts')
  expect(resumeOutil('WebFetch', { url: 'https://x.fr' })).toBe('WebFetch : https://x.fr')
  expect(resumeOutil('Truc', {})).toBe('Truc')
  expect(resumeOutil('Bash', { command: 'a\nb' })).toBe('Bash : a b')
})
