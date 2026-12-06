// Berger se branche à l'hôte d'un terminal par sa prise Unix, et s'y rebranche tant
// qu'on ne le ferme pas (hôte pas encore prêt, relancé, ou Berger relancé).
import { createConnection, type Socket } from 'net'
import { decoupeur, encoder, lireNouvelle, type EtatHote, type Ordre } from '../shared/hote'

// Un ordre sans son numéro : le branchement le pose.
type SansN<T> = T extends unknown ? Omit<T, 'n'> : never
export type Resultat = { ok: true; valeur?: unknown } | { ok: false; erreur: string }
export type Branchement = {
  etat(): EtatHote | null // null tant que rien n'est reçu
  ordre(o: SansN<Ordre>): Promise<Resultat>
  fermer(): void
}

const SANS_REPONSE = 'L’hôte ne répond pas.'

export function brancher(
  prise: string,
  surEtat: (e: EtatHote) => void,
  surFin: () => void,
  delai = 10_000
): Branchement {
  let etat: EtatHote | null = null
  let prise_: Socket | null = null
  let branche = false
  let ferme = false
  let n = 0
  let minuterie: ReturnType<typeof setTimeout> | null = null
  const attentes = new Map<number, (r: Resultat) => void>()

  function connecter(): void {
    if (ferme) return
    const c = createConnection(prise)
    prise_ = c
    c.setEncoding('utf8')
    const d = decoupeur()
    c.on('connect', () => (branche = true))
    c.on('data', (morceau: string) => {
      for (const v of d(morceau)) {
        const m = lireNouvelle(v)
        if (!m) continue
        if (m.type === 'etat') {
          etat = m.etat
          surEtat(m.etat)
        } else {
          const f = attentes.get(m.n)
          attentes.delete(m.n)
          f?.(
            m.ok
              ? m.valeur === undefined
                ? { ok: true }
                : { ok: true, valeur: m.valeur }
              : { ok: false, erreur: m.erreur }
          )
        }
      }
    })
    c.on('error', () => {})
    c.on('close', () => {
      if (prise_ === c) prise_ = null
      if (branche) {
        branche = false
        surFin()
      }
      if (!ferme) minuterie = setTimeout(connecter, 500)
    })
  }
  connecter()

  return {
    etat: () => etat,
    ordre(o) {
      const numero = ++n
      return new Promise<Resultat>((ok) => {
        const fin = setTimeout(() => {
          attentes.delete(numero)
          ok({ ok: false, erreur: SANS_REPONSE })
        }, delai)
        attentes.set(numero, (r) => {
          clearTimeout(fin)
          ok(r)
        })
        if (prise_ && branche) prise_.write(encoder({ ...o, n: numero } as Ordre))
      })
    },
    fermer() {
      ferme = true
      if (minuterie) clearTimeout(minuterie)
      prise_?.destroy()
      for (const f of attentes.values()) f({ ok: false, erreur: SANS_REPONSE })
      attentes.clear()
    }
  }
}
