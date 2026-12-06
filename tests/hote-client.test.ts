import { mkdtempSync } from 'fs'
import { createServer, type Server, type Socket } from 'net'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, expect, test, vi } from 'vitest'
import { brancher, type Branchement } from '../src/main/hote-client'
import { decoupeur, encoder, PROTOCOLE, type EtatHote } from '../src/shared/hote'

const ETAT: EtatHote = {
  protocole: PROTOCOLE,
  session: 's1',
  compte: '/m/.claude',
  dossier: '/m/x',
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

const aFermer: { serveurs: Server[]; branchements: Branchement[] } = {
  serveurs: [],
  branchements: []
}
afterEach(() => {
  for (const b of aFermer.branchements.splice(0)) b.fermer()
  for (const s of aFermer.serveurs.splice(0)) s.close()
})

// Un faux hôte : envoie son état à chaque branchement, répond aux ordres avec `repondre`.
function fauxHote(
  prise: string,
  o: { etat?: EtatHote; repondre?: (v: { n: number; type: string }) => unknown } = {}
): Promise<{ serveur: Server; clients: Socket[] }> {
  const clients: Socket[] = []
  const serveur = createServer((c) => {
    clients.push(c)
    c.setEncoding('utf8')
    c.write(encoder({ type: 'etat', etat: o.etat ?? ETAT }))
    const d = decoupeur()
    c.on('data', (m: string) => {
      for (const v of d(m) as { n: number; type: string }[]) {
        const r = o.repondre
          ? o.repondre(v)
          : { type: 'resultat', n: v.n, ok: true, valeur: v.type }
        if (r) c.write((typeof r === 'string' ? r : JSON.stringify(r)) + '\n')
      }
    })
    c.on('error', () => {})
  })
  aFermer.serveurs.push(serveur)
  return new Promise((ok) => serveur.listen(prise, () => ok({ serveur, clients })))
}

const priseNeuve = (): string => join(mkdtempSync(join(tmpdir(), 'hc-')), 'h.sock')

test('premier état reçu', async () => {
  const prise = priseNeuve()
  await fauxHote(prise)
  const vus: EtatHote[] = []
  const b = brancher(
    prise,
    (e) => vus.push(e),
    () => {}
  )
  aFermer.branchements.push(b)
  await vi.waitFor(() => expect(vus).toHaveLength(1))
  expect(b.etat()).toEqual(ETAT)
})

test('ordre et réponse appariés par n', async () => {
  const prise = priseNeuve()
  // répond dans le désordre : le second avant le premier
  let premier: { n: number } | null = null
  await fauxHote(prise, {
    repondre: (v) => {
      if (!premier) {
        premier = v
        return null
      }
      return [
        { type: 'resultat', n: v.n, ok: true, valeur: 'deux' },
        { type: 'resultat', n: premier.n, ok: false, erreur: 'un' }
      ]
        .map((x) => JSON.stringify(x))
        .join('\n')
    }
  })
  const b = brancher(
    prise,
    () => {},
    () => {}
  )
  aFermer.branchements.push(b)
  await vi.waitFor(() => expect(b.etat()).not.toBeNull())
  const p1 = b.ordre({ type: 'arreter' })
  await new Promise((ok) => setTimeout(ok, 20))
  const p2 = b.ordre({ type: 'commandes' })
  expect(await p2).toEqual({ ok: true, valeur: 'deux' })
  expect(await p1).toEqual({ ok: false, erreur: 'un' })
})

test('rebranchement après fermeture du serveur', async () => {
  const prise = priseNeuve()
  const h = await fauxHote(prise)
  let fins = 0
  const vus: EtatHote[] = []
  const b = brancher(
    prise,
    (e) => vus.push(e),
    () => fins++
  )
  aFermer.branchements.push(b)
  await vi.waitFor(() => expect(vus).toHaveLength(1))
  h.serveur.close()
  for (const c of h.clients) c.destroy()
  await vi.waitFor(() => expect(fins).toBe(1))
  await fauxHote(prise, { etat: { ...ETAT, session: 's2' } })
  await vi.waitFor(() => expect(b.etat()?.session).toBe('s2'), { timeout: 3000 })
})

test('ordre sans réponse rejeté', async () => {
  const prise = priseNeuve()
  await fauxHote(prise, { repondre: () => null })
  const b = brancher(
    prise,
    () => {},
    () => {},
    50
  )
  aFermer.branchements.push(b)
  await vi.waitFor(() => expect(b.etat()).not.toBeNull())
  expect(await b.ordre({ type: 'commandes' })).toEqual({
    ok: false,
    erreur: 'L’hôte ne répond pas.'
  })
})

test('ordre sans hôte branché', async () => {
  const b = brancher(
    priseNeuve(),
    () => {},
    () => {},
    50
  )
  aFermer.branchements.push(b)
  expect(await b.ordre({ type: 'commandes' })).toEqual({
    ok: false,
    erreur: 'L’hôte ne répond pas.'
  })
})

test('version différente', async () => {
  const prise = priseNeuve()
  await fauxHote(prise, { etat: { ...ETAT, protocole: 0 } })
  const vus: EtatHote[] = []
  const b = brancher(
    prise,
    (e) => vus.push(e),
    () => {}
  )
  aFermer.branchements.push(b)
  await vi.waitFor(() => expect(vus).toHaveLength(1))
  expect(vus[0].protocole).toBe(0)
})
