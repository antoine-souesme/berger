// Icônes de l'interface, tirées du paquet `lucide` (ISC).
import {
  ArrowUp,
  BellRing,
  Bot,
  Lightbulb,
  Lock,
  Check,
  Circle,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  ChevronsDownUp,
  Clock,
  Columns2,
  File,
  Files,
  Folder,
  FolderPlus,
  GitBranch,
  Maximize2,
  Monitor,
  Pencil,
  RefreshCw,
  Pin,
  PinOff,
  Plus,
  Puzzle,
  Rows2,
  Save,
  Search,
  Smile,
  SquareTerminal,
  Terminal,
  Trash2,
  X,
  Globe,
  Image,
  Paperclip,
  ArrowLeft,
  MessageSquare,
  Square,
  Wrench,
  ClipboardPaste,
  Code,
  Copy,
  FilePlus,
  FolderMinus,
  FolderOpen,
  Link,
  Settings,
  Palette,
  Keyboard,
  Bell,
  FileCog,
  RotateCcw,
  TriangleAlert,
  type IconNode
} from 'lucide'

const ICONES: Record<string, IconNode> = {
  'arrow-up': ArrowUp,
  bot: Bot,
  ampoule: Lightbulb,
  check: Check,
  circle: Circle,
  'chevron-down': ChevronDown,
  'chevron-right': ChevronRight,
  'chevron-up': ChevronUp,
  'chevrons-down-up': ChevronsDownUp,
  clock: Clock,
  'columns-2': Columns2,
  file: File,
  files: Files,
  folder: Folder,
  'folder-plus': FolderPlus,
  'git-branch': GitBranch,
  'maximize-2': Maximize2,
  monitor: Monitor,
  settings: Settings,
  palette: Palette,
  keyboard: Keyboard,
  bell: Bell,
  'bell-ring': BellRing,
  'file-cog': FileCog,
  'rotate-ccw': RotateCcw,
  'refresh-cw': RefreshCw,
  'triangle-alert': TriangleAlert,
  lock: Lock,
  pencil: Pencil,
  pin: Pin,
  'pin-off': PinOff,
  plus: Plus,
  puzzle: Puzzle,
  'rows-2': Rows2,
  save: Save,
  search: Search,
  smile: Smile,
  'square-terminal': SquareTerminal,
  terminal: Terminal,
  'trash-2': Trash2,
  'clipboard-paste': ClipboardPaste,
  code: Code,
  copy: Copy,
  'file-plus': FilePlus,
  'folder-minus': FolderMinus,
  'folder-open': FolderOpen,
  link: Link,
  globe: Globe,
  image: Image,
  paperclip: Paperclip,
  'arrow-left': ArrowLeft,
  'message-square': MessageSquare,
  square: Square,
  wrench: Wrench,
  x: X
}

const SVG = 'http://www.w3.org/2000/svg'

export function icone(
  nom: string,
  couleur = 'currentColor',
  taille = 14,
  epaisseur = 2
): SVGElement {
  const svg = document.createElementNS(SVG, 'svg')
  const attributs: Record<string, string> = {
    width: String(taille),
    height: String(taille),
    viewBox: '0 0 24 24',
    fill: 'none',
    // Une variable CSS ne se lit pas dans un attribut SVG : elle passe par `color`.
    stroke: couleur.startsWith('var(') ? 'currentColor' : couleur,
    'stroke-width': String(epaisseur),
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
    class: 'icone'
  }
  for (const [k, v] of Object.entries(attributs)) svg.setAttribute(k, v)
  if (couleur.startsWith('var(')) svg.style.color = couleur
  for (const [balise, attrs] of ICONES[nom] ?? ICONES['square-terminal']) {
    const el = document.createElementNS(SVG, balise)
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v))
    svg.append(el)
  }
  return svg
}

// Une icône de fichier Material Icon Theme (MIT, voir public/material/LICENSE).
export function iconeMaterial(nom: string, taille = 16): HTMLImageElement {
  const img = document.createElement('img')
  img.className = 'icone-fichier'
  img.src = `./material/${nom}.svg`
  img.width = taille
  img.height = taille
  img.alt = ''
  img.draggable = false
  return img
}

// L'anneau qui tourne d'un agent au travail (comme Herdr), pour la liste des
// agents et la barre des workspaces ; il tourne avec `faireTourner`.
export const ANNEAU_TRAVAIL =
  '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9.4" stroke-opacity="0.24"/><path d="M12 2.6a9.4 9.4 0 0 1 9.4 9.4"/></svg>'

// La roue d'une action en cours : seul son arc tourne, dans le dessin, qui est
// donc retracé net à chaque image (une image tournée serait floue et tremblerait).
export function roue(couleur: string, taille = 14): SVGSVGElement {
  const svg = document.createElementNS(SVG, 'svg')
  const attributs = { viewBox: '0 0 16 16', width: taille, height: taille, class: 'icone roue' }
  for (const [k, v] of Object.entries(attributs)) svg.setAttribute(k, String(v))
  svg.style.color = couleur
  for (const classe of ['piste', 'arc']) {
    const c = document.createElementNS(SVG, 'circle')
    const rond = { cx: 8, cy: 8, r: 6.25, pathLength: 100, class: classe }
    for (const [k, v] of Object.entries(rond)) c.setAttribute(k, String(v))
    svg.append(c)
  }
  return svg
}

// Durée d'un tour de l'anneau, la même que l'animation `tourner` de main.css.
const TOUR_MS = 900

// Fait tourner un élément. La liste est redessinée à chaque changement d'état :
// sans ce décalage, chaque anneau recréé repartirait de zéro et sauterait.
// Calé sur l'horloge de la page, il reprend où en était le précédent.
export function faireTourner(e: HTMLElement): void {
  e.classList.add('tourne')
  e.style.animationDelay = `-${Math.round(performance.now() % TOUR_MS)}ms`
}

// Une classe posée le temps d'une animation : elle ne rejoue pas quand l'élément
// est déplacé dans la page, et rien ne reste invisible si elle est en pause.
export function momentane(e: HTMLElement, classe: string, ms: number): void {
  e.classList.add(classe)
  setTimeout(() => e.classList.remove(classe), ms + 50)
}
