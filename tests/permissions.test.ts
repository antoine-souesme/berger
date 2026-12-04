import { expect, test } from 'vitest'
import { ajouterRegle, lireRegles, retirerRegle, verifierRegle } from '../src/shared/permissions'

test('lireRegles : chaque fichier, chaque liste ; un fichier mal formé à part', () => {
  const r = lireRegles({
    local: '{"permissions":{"allow":["Bash(ls *)"],"additionalDirectories":["~/x"]}}',
    projet: '{ pas du json',
    compte: '{"permissions":{"deny":["Read(./.env)"],"ask":[3,"WebFetch"]},"model":"opus"}'
  })
  expect(r.malFormes).toEqual(['projet'])
  expect(r.regles).toEqual([
    { genre: 'allow', regle: 'Bash(ls *)', portee: 'local' },
    { genre: 'additionalDirectories', regle: '~/x', portee: 'local' },
    { genre: 'ask', regle: 'WebFetch', portee: 'compte' },
    { genre: 'deny', regle: 'Read(./.env)', portee: 'compte' }
  ])
  expect(lireRegles({ local: null, projet: '', compte: null }).regles).toEqual([])
})

test('ajouterRegle : le reste est gardé, pas de doublon, fichier absent', () => {
  const avant =
    '{\n  "model": "opus",\n  "permissions": {\n    "allow": ["A"],\n    "defaultMode": "auto"\n  }\n}\n'
  const apres = JSON.parse(ajouterRegle(avant, 'allow', ' Bash(npm test *) '))
  expect(apres).toEqual({
    model: 'opus',
    permissions: { allow: ['A', 'Bash(npm test *)'], defaultMode: 'auto' }
  })
  expect(ajouterRegle(avant, 'allow', 'A')).toBe(avant)
  expect(JSON.parse(ajouterRegle(null, 'deny', 'WebFetch'))).toEqual({
    permissions: { deny: ['WebFetch'] }
  })
  expect(ajouterRegle(null, 'ask', 'X').endsWith('}\n')).toBe(true)
})

test('ajouterRegle : mal formé ou règle invalide, rien n’est écrit', () => {
  expect(() => ajouterRegle('{ oups', 'allow', 'A')).toThrow(/mal formé/)
  expect(() => ajouterRegle('[1]', 'allow', 'A')).toThrow(/mal formé/)
  expect(() => ajouterRegle(null, 'allow', 'pas une règle')).toThrow(/Outil/)
  expect(() => ajouterRegle(null, 'allow', '  ')).toThrow(/Écris/)
})

test('retirerRegle : la liste vidée disparaît, règle absente refusée', () => {
  const t = '{"permissions":{"allow":["A","B"],"deny":["C"]},"x":1}'
  expect(JSON.parse(retirerRegle(t, 'allow', 'A'))).toEqual({
    permissions: { allow: ['B'], deny: ['C'] },
    x: 1
  })
  expect(JSON.parse(retirerRegle(t, 'deny', 'C'))).toEqual({
    permissions: { allow: ['A', 'B'] },
    x: 1
  })
  expect(() => retirerRegle(t, 'ask', 'A')).toThrow(/n’y est plus/)
})

test('verifierRegle', () => {
  expect(verifierRegle('allow', 'mcp__computer-use__key')).toBe(null)
  expect(verifierRegle('allow', 'Bash(git log:*)')).toBe(null)
  expect(verifierRegle('allow', 'Skill(antoine:discord)')).toBe(null)
  expect(verifierRegle('additionalDirectories', '../autre dossier')).toBe(null)
  expect(verifierRegle('deny', 'a\nb')).not.toBe(null)
})
