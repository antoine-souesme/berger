// Les panneaux d'agent : Berger pilote lui-même un Claude par panneau, par l'Agent SDK,
// sans terminal. Chaque panneau est un bloc `berger-agent` du document `herdr-app` ;
// son Claude n'est lancé qu'au besoin (premier message, réglage, commande), sauf depuis
// l'écran de choix. Un panneau créé par un autre Berger n'est jamais lancé ici.
import { readFile } from 'fs/promises'
import { join } from 'path'
import { creerHote, type Hote, type QueryFn } from '../hote/hote'
import type { Reserve } from './reserve-claude'
import type { EtatHote, Nouvelle, Ordre, Reflexion } from '../shared/hote'
import { DIRECT_VIDE, type Direct } from '../shared/direct'
import {
  panneauxAgent,
  terminalDePanneau,
  type PlaceAgent,
  type PropsAgent
} from '../shared/panneau-agent'
import type { TerminalCore } from '../shared/spaces'

export type AgentsPanneau = {
  synchroniser(doc: unknown): void // à chaque relecture du document
  terminaux(): TerminalCore[] // pour suivreLaVue
  etat(panneau: string): EtatHote | null
  // Ce que son Claude n'annonce qu'en direct ; null sans Claude lancé ici.
  direct(panneau: string): Direct | null
  surDirect(f: (panneau: string, d: Direct) => void): () => void
  proprietaire(panneau: string): boolean // props.berger === nom de ce Berger
  props(panneau: string): PropsAgent | null
  place(panneau: string): PlaceAgent | null
  ordre(panneau: string, o: Ordre): Promise<Nouvelle> // lance Claude au besoin
  lancer(panneau: string): void // tout de suite (écran de choix)
  arreter(panneau: string): Promise<void>
  auTravail(): number // pour la confirmation de ⌘Q
  // Le réglage de la réflexion a changé : donné aux Claude lancés ici (les autres le
  // liront à leur lancement).
  reglerReflexion(r: Reflexion): void
  fermerTout(): Promise<void>
  surChangement(f: () => void): () => void
}

type Entree = {
  place: PlaceAgent
  hote: Hote | null
  desabonner: (() => void) | null
  etat: EtatHote | null
  etatCore: string
  depuis: number | null // dernier changement d'état (ms)
  tour: number // tours finis depuis le lancement de Berger
  fini: boolean // a fini un tour, pas encore repris
  sessionEcrite: string | null // dernière session écrite avec succès
  ecriture: Promise<void> | null // une écriture à la fois, toujours la dernière session
}

// Les ordres qui ont besoin d'un Claude lancé : sans lui, il est lancé d'abord.
const AVEC_CLAUDE = new Set<Ordre['type']>([
  'envoyer',
  'regler',
  'commandes',
  'apercu-retour',
  'retour-code',
  'retour-conversation',
  'ecran',
  'mcp',
  'recharger'
])

export function creerAgentsPanneau(o: {
  berger: string // basename(app.getPath('userData'))
  maison: string
  query: QueryFn
  claude: () => string
  ecrireProps(place: PlaceAgent, props: PropsAgent): Promise<void> // par ecrireDoc
  trace?: (ligne: string) => void
  // Les Claude d'avance : un par compte des panneaux de ce Berger, pris par un panneau neuf.
  reserve?: Reserve
  // L'affichage de la réflexion par défaut (réglages de Berger), lu quand le Claude d'un
  // panneau est démarré (Berger ouvert ou panneau relancé).
  reflexion?: () => Reflexion
}): AgentsPanneau {
  const entrees = new Map<string, Entree>()
  const comptesVus = new Set<string>() // un Claude d'avance a été demandé pour eux
  const ecouteurs = new Set<() => void>()
  const prevenir = (): void => {
    for (const f of ecouteurs) f()
  }
  const ecouteursDirect = new Set<(panneau: string, d: Direct) => void>()
  const prevenirDirect = (e: Entree, d: Direct): void => {
    for (const f of ecouteursDirect) f(e.place.panneau, d)
  }

  const fermerHote = async (e: Entree): Promise<void> => {
    const h = e.hote
    e.desabonner?.()
    e.desabonner = null
    e.hote = null
    e.etat = null
    e.fini = false
    if (h) prevenirDirect(e, DIRECT_VIDE)
    if (h) await h.fermer()
  }

  const etatCoreDe = (e: Entree): string => {
    if (!e.etat) return 'idle'
    if (e.etat.demande) return 'blocked'
    if (e.etat.erreur) return 'error'
    if (e.etat.travaille) return 'working'
    return e.fini ? 'done' : 'idle'
  }

  const aEcrire = (e: Entree): string | null => {
    const s = e.etat?.session ?? null
    return s && s !== e.place.props.session && s !== e.sessionEcrite ? s : null
  }
  const ecrireSession = (e: Entree): void => {
    if (e.ecriture || !aEcrire(e)) return
    e.ecriture = (async () => {
      for (let session = aEcrire(e); session; session = aEcrire(e)) {
        try {
          await o.ecrireProps(e.place, { ...e.place.props, session })
          e.sessionEcrite = session
        } catch (err) {
          // Refaite au prochain état.
          console.error('[berger] agent panel session not saved:', (err as Error).message)
          return
        }
      }
    })().finally(() => (e.ecriture = null))
  }

  const surEtat = (e: Entree, x: EtatHote): void => {
    const avant = e.etat
    e.etat = x
    if (x.travaille || x.demande) e.fini = false
    else if (avant?.travaille && !x.erreur) {
      e.fini = true
      e.tour++
    }
    const core = etatCoreDe(e)
    if (core !== e.etatCore) {
      e.etatCore = core
      e.depuis = Date.now()
    }
    // La conversation du panneau suit `/clear` et `/resume` : la réouverture la reprend.
    ecrireSession(e)
    prevenir()
  }

  const demarrer = (e: Entree, reprendre: string | null): Hote => {
    const p = e.place.props
    const h = creerHote({
      compte: p.compte,
      maison: o.maison,
      dossier: p.dossier,
      reprendre,
      claude: o.claude,
      query: o.query,
      trace: o.trace,
      ...(o.reflexion ? { reflexion: o.reflexion() } : {}),
      ...(o.reserve ? { prendre: (c, r) => o.reserve!.prendre(p.compte, c, r) } : {}),
      reglages: () =>
        Promise.all(
          [
            join(p.dossier, '.claude', 'settings.local.json'),
            join(p.dossier, '.claude', 'settings.json'),
            join(p.compte, 'settings.json')
          ].map((f) =>
            readFile(f, 'utf8').then(
              (t) => JSON.parse(t) as unknown,
              () => null
            )
          )
        ),
      // `quitter`, ou Claude qui ne se lance pas : le prochain besoin le relance.
      fini: () => {
        if (e.hote !== h) return
        e.desabonner?.()
        e.desabonner = null
        e.hote = null
        prevenirDirect(e, DIRECT_VIDE)
        prevenir()
      }
    })
    e.hote = h
    const sansEtat = h.surEtat((x) => {
      if (e.hote === h || e.hote === null) surEtat(e, x)
    })
    const sansDirect = h.surDirect((d) => {
      if (e.hote === h) prevenirDirect(e, d)
    })
    e.desabonner = () => {
      sansEtat()
      sansDirect()
    }
    o.trace?.(`agent panel started ${e.place.panneau} (${p.compte}, ${reprendre ?? 'new'})`)
    return h
  }

  const entree = (panneau: string): Entree => {
    const e = entrees.get(panneau)
    if (!e) throw new Error('Panneau d’agent inconnu.')
    return e
  }
  const aMoi = (e: Entree): boolean => e.place.props.berger === o.berger
  const verifier = (e: Entree): void => {
    if (!aMoi(e))
      throw new Error(`Ce panneau est piloté par un autre Berger (${e.place.props.berger}).`)
  }

  const ok = (n: number): Nouvelle => ({ type: 'resultat', n, ok: true })

  return {
    synchroniser(doc) {
      const places = panneauxAgent(doc)
      const vus = new Set<string>()
      let change = false
      for (const place of places) {
        vus.add(place.panneau)
        const e = entrees.get(place.panneau)
        if (!e) {
          entrees.set(place.panneau, {
            place,
            hote: null,
            desabonner: null,
            etat: null,
            etatCore: 'idle',
            depuis: null,
            tour: 0,
            fini: false,
            sessionEcrite: null,
            ecriture: null
          })
          change = true
        } else if (JSON.stringify(e.place) !== JSON.stringify(place)) {
          // Un autre compte ou un autre Berger : le Claude lancé n'est plus le bon.
          const autre =
            e.place.props.compte !== place.props.compte ||
            e.place.props.berger !== place.props.berger ||
            e.place.props.dossier !== place.props.dossier
          e.place = place
          if (autre) void fermerHote(e)
          change = true
        }
      }
      // Un Claude d'avance par compte des panneaux de ce Berger (au lancement, puis pour
      // un compte nouveau) ; après chaque prise, la réserve en refait un.
      for (const e of entrees.values())
        if (aMoi(e) && !comptesVus.has(e.place.props.compte)) {
          comptesVus.add(e.place.props.compte)
          o.reserve?.preparer(e.place.props.compte)
        }
      // Panneau fermé (ici ou dans l'app Herdr) : son Claude s'arrête.
      for (const [id, e] of entrees)
        if (!vus.has(id)) {
          entrees.delete(id)
          void fermerHote(e)
          o.trace?.(`agent panel gone ${id}`)
          change = true
        }
      if (change) prevenir()
    },
    terminaux() {
      return [...entrees.values()].map((e) => {
        const t = terminalDePanneau(e.place, aMoi(e) ? e.etat : null, e.depuis, e.tour)
        if (t.status) t.status.state = aMoi(e) ? etatCoreDe(e) : 'idle'
        return t
      })
    },
    etat: (panneau) => {
      const e = entrees.get(panneau)
      return e && aMoi(e) ? e.etat : null
    },
    direct: (panneau) => {
      const e = entrees.get(panneau)
      return e && aMoi(e) && e.hote ? e.hote.direct() : null
    },
    surDirect(f) {
      ecouteursDirect.add(f)
      return () => ecouteursDirect.delete(f)
    },
    proprietaire: (panneau) => {
      const e = entrees.get(panneau)
      return !!e && aMoi(e)
    },
    props: (panneau) => entrees.get(panneau)?.place.props ?? null,
    place: (panneau) => entrees.get(panneau)?.place ?? null,
    async ordre(panneau, x) {
      const e = entree(panneau)
      verifier(e)
      if (!e.hote) {
        if (x.type === 'arreter' || x.type === 'quitter') return ok(x.n)
        if (x.type === 'nouvelle') {
          demarrer(e, null)
          return ok(x.n)
        }
        if (x.type === 'reprendre') {
          demarrer(e, x.session)
          return ok(x.n)
        }
        if (x.type === 'relancer') {
          demarrer(e, e.sessionEcrite ?? e.place.props.session)
          return ok(x.n)
        }
        if (!AVEC_CLAUDE.has(x.type))
          return { type: 'resultat', n: x.n, ok: false, erreur: 'Claude n’est pas lancé.' }
        demarrer(e, e.sessionEcrite ?? e.place.props.session)
      }
      return e.hote!.ordre(x)
    },
    lancer(panneau) {
      const e = entrees.get(panneau)
      if (!e || !aMoi(e) || e.hote) return
      demarrer(e, e.place.props.session)
      prevenir()
    },
    async arreter(panneau) {
      const e = entrees.get(panneau)
      if (e) await fermerHote(e)
      prevenir()
    },
    auTravail: () =>
      [...entrees.values()].filter((e) => !!e.hote && (e.etat?.travaille || !!e.etat?.demande))
        .length,
    reglerReflexion(r) {
      for (const e of entrees.values())
        if (aMoi(e) && e.hote)
          void e.hote.ordre({ n: 0, type: 'regler', quoi: 'reflexion', valeur: r })
    },
    async fermerTout() {
      await Promise.all([...entrees.values()].map(fermerHote))
    },
    surChangement(f) {
      ecouteurs.add(f)
      return () => ecouteurs.delete(f)
    }
  }
}
