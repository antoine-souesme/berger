// Règles pures des réglages de Berger (`reglages.json` du dossier de données,
// écrit par la fenêtre des réglages et modifiable à la main). Une valeur
// absente ou invalide prend sa valeur par défaut ; les autres sont gardées.
import type { ThemeConnu } from './themes'
import { REFLEXIONS, type Reflexion } from './hote'
import { lireNotifications, type SorteNotification } from './notifications'

export type Reglages = {
  apparence: {
    themeApplication: string
    themeEditeur: string
    policeInterface: string
    taillePoliceInterface: number
  }
  editeur: {
    couleurSelection: string | null // null : celle du thème de l'éditeur
    police: string
    taille: number
    retourLigne: boolean
    minicarte: boolean
    tabulations: number
  }
  // Graisses de 100 à 900 (400 : normal) ; interligne en multiple de la
  // taille ; espacement des lettres en pixels. `copierSelection` : le texte
  // sélectionné à la souris part dans le presse-papiers (seulement la sélection
  // de Berger : celle d'un programme qui prend la souris, comme Claude Code en
  // plein écran, reste à ce programme, qui copie déjà de lui-même).
  terminal: {
    police: string
    taille: number
    graisse: number
    graisseGras: number
    interligne: number
    espacement: number
    copierSelection: boolean
  }
  // Vue agent d'un panneau ; `null` : police de l'interface, ou du terminal (code).
  vueAgent: {
    animations: boolean
    largeurLimitee: boolean // la conversation tient dans 760 px, centrée
    police: string | null
    taille: number
    graisse: number
    interligne: number
    espacement: number
    policeCode: string | null
    tailleCode: number
    reflexion: Reflexion // au lancement d'un Claude ; chaque panneau peut en choisir une autre
  }
  // Sons des agents ; `fini` et `attente` : un fichier son à la place de celui
  // de macOS (null : celui de macOS).
  sons: { actifs: boolean; fini: string | null; attente: string | null }
  // Bulles en bas à droite, allumées ou éteintes par sorte (voir notifications.ts).
  notifications: Record<SorteNotification, boolean>
  raccourcis: Record<string, string[]> // id de commande → touches ('cmd-shift-d'), [] = aucun
}

// Ce que la partie Node pousse à la fenêtre : réglages valides, thèmes connus,
// erreur du fichier (null s'il est bien formé), chemins.
export type EtatReglages = {
  reglages: Reglages
  themes: ThemeConnu[]
  erreur: string | null
  chemin: string
  dossierThemes: string
}

export const REGLAGES_PAR_DEFAUT: Reglages = {
  apparence: {
    themeApplication: 'antoine-monokai',
    themeEditeur: 'antoine-monokai',
    policeInterface: "-apple-system, BlinkMacSystemFont, 'Helvetica Neue', sans-serif",
    taillePoliceInterface: 13
  },
  editeur: {
    couleurSelection: null,
    police: "'Fira Code', Menlo, monospace",
    taille: 13,
    retourLigne: false,
    minicarte: true,
    tabulations: 2
  },
  // Le rendu natif de Herdr (Ghostty) est plus épais et ses lignes plus hautes :
  // graisse « SemiBold » et lignes un peu plus hautes s'en approchent.
  terminal: {
    police: "'IBM Plex Mono', Menlo, monospace",
    taille: 12,
    graisse: 600,
    graisseGras: 700,
    interligne: 1.1,
    espacement: 0,
    copierSelection: false
  },
  vueAgent: {
    animations: true,
    largeurLimitee: false,
    police: null,
    taille: 13,
    graisse: 400,
    interligne: 1.55,
    espacement: 0,
    policeCode: null,
    tailleCode: 12,
    reflexion: 'resumee'
  },
  sons: { actifs: true, fini: null, attente: null },
  notifications: lireNotifications(undefined),
  raccourcis: {}
}

const objet = (x: unknown): Record<string, unknown> =>
  x && typeof x === 'object' && !Array.isArray(x) ? (x as Record<string, unknown>) : {}

const COULEUR = /^#([0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i

const texte = (x: unknown, d: string): string => (typeof x === 'string' && x.trim() ? x : d)
const booleen = (x: unknown, d: boolean): boolean => (typeof x === 'boolean' ? x : d)
const entier = (x: unknown, min: number, max: number, d: number): number =>
  typeof x === 'number' && Number.isInteger(x) && x >= min && x <= max ? x : d
const nombre = (x: unknown, min: number, max: number, d: number): number =>
  typeof x === 'number' && Number.isFinite(x) && x >= min && x <= max ? x : d
const graisse = (x: unknown, d: number): number =>
  typeof x === 'number' && Number.isInteger(x) && x % 100 === 0 && x >= 100 && x <= 900 ? x : d

function raccourcis(x: unknown): Record<string, string[]> {
  const r: Record<string, string[]> = {}
  for (const [id, v] of Object.entries(objet(x))) {
    if (typeof v === 'string') r[id] = [v]
    else if (Array.isArray(v) && v.every((t) => typeof t === 'string')) r[id] = [...v]
  }
  return r
}

export function lireReglages(brut: unknown): Reglages {
  const o = objet(brut)
  const a = objet(o['apparence'])
  const e = objet(o['editeur'])
  const t = objet(o['terminal'])
  const s = objet(o['sons'])
  const v = objet(o['vueAgent'])
  // Un texte, ou null (absent ou vide).
  const fichier = (x: unknown): string | null => (typeof x === 'string' && x.trim() ? x : null)
  const d = REGLAGES_PAR_DEFAUT
  const sel = e['couleurSelection']
  return {
    apparence: {
      themeApplication: texte(a['themeApplication'], d.apparence.themeApplication),
      themeEditeur: texte(a['themeEditeur'], d.apparence.themeEditeur),
      policeInterface: texte(a['policeInterface'], d.apparence.policeInterface),
      taillePoliceInterface: entier(
        a['taillePoliceInterface'],
        8,
        32,
        d.apparence.taillePoliceInterface
      )
    },
    editeur: {
      couleurSelection: typeof sel === 'string' && COULEUR.test(sel) ? sel : null,
      police: texte(e['police'], d.editeur.police),
      taille: entier(e['taille'], 8, 32, d.editeur.taille),
      retourLigne: booleen(e['retourLigne'], d.editeur.retourLigne),
      minicarte: booleen(e['minicarte'], d.editeur.minicarte),
      tabulations: entier(e['tabulations'], 1, 8, d.editeur.tabulations)
    },
    terminal: {
      police: texte(t['police'], d.terminal.police),
      taille: entier(t['taille'], 8, 32, d.terminal.taille),
      graisse: graisse(t['graisse'], d.terminal.graisse),
      graisseGras: graisse(t['graisseGras'], d.terminal.graisseGras),
      interligne: nombre(t['interligne'], 1, 2, d.terminal.interligne),
      espacement: entier(t['espacement'], -2, 10, d.terminal.espacement),
      copierSelection: booleen(t['copierSelection'], d.terminal.copierSelection)
    },
    vueAgent: {
      animations: booleen(v['animations'], d.vueAgent.animations),
      largeurLimitee: booleen(v['largeurLimitee'], d.vueAgent.largeurLimitee),
      police: fichier(v['police']),
      taille: entier(v['taille'], 8, 32, d.vueAgent.taille),
      graisse: graisse(v['graisse'], d.vueAgent.graisse),
      interligne: nombre(v['interligne'], 1, 2, d.vueAgent.interligne),
      espacement: entier(v['espacement'], -2, 10, d.vueAgent.espacement),
      policeCode: fichier(v['policeCode']),
      tailleCode: entier(v['tailleCode'], 8, 32, d.vueAgent.tailleCode),
      reflexion: REFLEXIONS.includes(v['reflexion'] as Reflexion)
        ? (v['reflexion'] as Reflexion)
        : d.vueAgent.reflexion
    },
    sons: {
      actifs: booleen(s['actifs'], d.sons.actifs),
      fini: fichier(s['fini']),
      attente: fichier(s['attente'])
    },
    notifications: lireNotifications(o['notifications']),
    raccourcis: raccourcis(o['raccourcis'])
  }
}

// Le texte du fichier avec une clé changée (`undefined` la retire), les autres
// clés gardées, même inconnues. `null` si le texte n'est pas un objet JSON : on
// n'écrase pas ce qu'Antoine est en train d'écrire.
export function modifierReglage(
  texteFichier: string,
  chemin: string[],
  valeur: unknown
): string | null {
  let racine: unknown = {}
  if (texteFichier.trim()) {
    try {
      racine = JSON.parse(texteFichier)
    } catch {
      return null
    }
  }
  if (!racine || typeof racine !== 'object' || Array.isArray(racine)) return null
  let o = racine as Record<string, unknown>
  for (const cle of chemin.slice(0, -1)) {
    const suivant = o[cle]
    if (!suivant || typeof suivant !== 'object' || Array.isArray(suivant)) o[cle] = {}
    o = o[cle] as Record<string, unknown>
  }
  const derniere = chemin[chemin.length - 1]
  if (valeur === undefined) delete o[derniere]
  else o[derniere] = valeur
  return JSON.stringify(racine, null, 2) + '\n'
}
