// Règles pures des panneaux d'agent (Claude piloté par Berger, sans terminal) et des
// écrans de choix d'un panneau neuf : leur place dans le document `herdr-app` (des
// blocs de mod), et le faux terminal du core qui les fait voir dans la colonne.
import type { EtatHote } from './hote'
import type { TerminalCore } from './spaces'

export const MOD_AGENT = 'berger-agent'
export const MOD_NOUVEAU = 'berger-nouveau'

// `compte` : dossier du compte (`~/.claude`…) ; `berger` : nom du dossier de données
// du Berger qui le pilote (`Berger`, `Berger-dev`).
export type PropsAgent = { compte: string; dossier: string; session: string | null; berger: string }
export type Contenu = { terminal: string } | { mod: string; props: unknown }
export type Panneau =
  | { genre: 'terminal'; adresse: string }
  | { genre: 'nouveau'; dossier: string }
  | { genre: 'agent'; props: PropsAgent }
  | { genre: 'autre' } // mod de l'app Herdr, contenu illisible

const objet = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)
const texte = (v: unknown): v is string => typeof v === 'string' && v.length > 0

function lireProps(v: unknown): PropsAgent | null {
  if (!objet(v)) return null
  const { compte, dossier, session, berger } = v
  if (!texte(compte) || !texte(dossier) || !texte(berger)) return null
  if (session !== null && !(texte(session) && /^[\w-]+$/.test(session))) return null
  return { compte, dossier, session, berger }
}

export function lirePanneau(content: unknown): Panneau {
  if (!objet(content)) return { genre: 'autre' }
  if (texte(content.terminal)) return { genre: 'terminal', adresse: content.terminal }
  if (content.mod === MOD_NOUVEAU && objet(content.props) && texte(content.props.dossier))
    return { genre: 'nouveau', dossier: content.props.dossier }
  if (content.mod === MOD_AGENT) {
    const props = lireProps(content.props)
    if (props) return { genre: 'agent', props }
  }
  return { genre: 'autre' }
}

const PREFIXE = 'agent:'
export const adresseAgent = (panneau: string): string => `${PREFIXE}${panneau}`
export const estAdresseAgent = (adresse: string): boolean => adresse.startsWith(PREFIXE)
export const panneauDeAdresse = (adresse: string): string | null =>
  estAdresseAgent(adresse) ? adresse.slice(PREFIXE.length) : null

export type PlaceAgent = { space: string; onglet: string; panneau: string; props: PropsAgent }

type NoeudBrut = { type?: string; id?: string; content?: unknown; children?: unknown[] }

function blocs(n: unknown): NoeudBrut[] {
  if (!objet(n)) return []
  const x = n as NoeudBrut
  if (x.type === 'block') return [x]
  return (x.children ?? []).flatMap(blocs)
}

export function panneauxAgent(doc: unknown): PlaceAgent[] {
  if (!objet(doc) || !Array.isArray(doc.spaces)) return []
  const places: PlaceAgent[] = []
  for (const s of doc.spaces as { id?: string; tabs?: { id?: string; root?: unknown }[] }[])
    for (const o of s?.tabs ?? [])
      for (const b of blocs(o?.root)) {
        const p = lirePanneau(b.content)
        if (p.genre === 'agent' && s.id && o.id && b.id)
          places.push({ space: s.id, onglet: o.id, panneau: b.id, props: p.props })
      }
  return places
}

export type EtatCore = 'idle' | 'working' | 'blocked' | 'done' | 'error'

export function etatCoreDe(e: EtatHote): EtatCore {
  if (e.demande) return 'blocked'
  if (e.erreur) return 'error'
  if (e.travaille) return 'working'
  return 'idle'
}

const dernierSegment = (chemin: string): string => chemin.split('/').filter(Boolean).pop() ?? chemin

// Le panneau d'agent vu comme un terminal du core : la colonne, les sons, les
// notifications et les « vus », tous rangés par adresse, le traitent comme les autres.
export function terminalDePanneau(
  p: PlaceAgent,
  etat: EtatHote | null, // null : Claude pas lancé, ou panneau d'un autre Berger
  depuis: number | null, // ms du dernier changement d'état
  tour: number,
  sujet: string | null = null // le sujet de la conversation, s'il est connu
): TerminalCore {
  return {
    address: adresseAgent(p.panneau),
    name: null,
    title: '',
    cwd: p.props.dossier,
    state: 'live',
    status: {
      state: etat ? etatCoreDe(etat) : 'idle',
      app: 'claude',
      title: sujet || dernierSegment(p.props.compte)
    },
    status_ms: depuis,
    turn: tour,
    parent: null,
    foreground: { cwd: p.props.dossier, name: 'claude', argv: ['claude'] },
    labels: { 'herdr.space': p.space, 'herdr.tab': p.onglet },
    argv: ['claude']
  }
}

// L'adresse d'un bloc : son terminal, ou l'adresse fictive de son panneau d'agent ;
// null pour un écran de choix ou un mod de l'app Herdr.
export function adresseDuBloc(bloc: { id: string; content?: unknown }): string | null {
  const p = lirePanneau(bloc.content)
  if (p.genre === 'terminal') return p.adresse
  if (p.genre === 'agent') return adresseAgent(bloc.id)
  return null
}
