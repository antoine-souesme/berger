// Une modification de fichier dans la vue agent : ses passages seulement,
// numérotés, coloriés comme dans l'éditeur ; un clic ouvre le fichier à la ligne.
import * as monaco from 'monaco-editor'
import { lignesDe, type Diff, type LigneDiff } from '../../shared/diff-agent'
import { apresThemeEditeur, langageDuFichier } from './coloration'
import { ouvrirFichier } from './terminal'

// Au-delà, un bouton montre le reste.
const VISIBLES = 20

const span = (classe: string, texte = ''): HTMLElement => {
  const e = document.createElement('span')
  if (classe) e.className = classe
  e.textContent = texte
  return e
}

export function comptesDiff(d: Diff): HTMLElement {
  const c = span('agent-comptes-diff')
  if (d.plus) c.append(span('plus', `+${d.plus}`))
  if (d.moins) c.append(span('moins', `−${d.moins}`))
  return c
}

// Entoure les bouts [début, fin[ du texte, même à travers les couleurs.
function marquer(e: HTMLElement, bouts: [number, number][]): void {
  const marche = document.createTreeWalker(e, NodeFilter.SHOW_TEXT)
  const textes: { n: Text; debut: number }[] = []
  let place = 0
  for (let n = marche.nextNode() as Text | null; n; n = marche.nextNode() as Text | null) {
    textes.push({ n, debut: place })
    place += n.length
  }
  for (const { n, debut } of textes) {
    // De la fin au début : couper ne déplace pas les bouts d'avant.
    for (const [a, b] of [...bouts].reverse()) {
      const de = Math.max(0, a - debut)
      const a2 = Math.min(n.length, b - debut)
      if (de >= a2) continue
      const r = new Range()
      r.setStart(n, de)
      r.setEnd(n, a2)
      r.surroundContents(document.createElement('mark'))
    }
  }
}

type Cellule = { code: HTMLElement; ligne: LigneDiff }

// Les couleurs de l'ancien et du nouveau texte, chacun lu de suite.
async function colorier(morceaux: Cellule[][], langage: string): Promise<void> {
  for (const cellules of morceaux)
    for (const cote of ['plus', 'moins'] as const) {
      const ici = cellules.filter(({ ligne: l }) => l.type === cote || l.type === 'egale')
      if (!ici.some(({ ligne: l }) => l.type === cote) && cote === 'moins') continue
      const html = await monaco.editor.colorize(
        ici.map((c) => c.ligne.texte).join('\n'),
        langage,
        {}
      )
      const boite = document.createElement('div')
      boite.innerHTML = html
      const lignes = boite.querySelectorAll(':scope > span')
      ici.forEach(({ code, ligne }, i) => {
        if (!lignes[i] || (ligne.type === 'egale' && cote === 'moins')) return
        // Monaco écrit des espaces insécables : une copie doit rendre les vraies.
        const marche = document.createTreeWalker(lignes[i], NodeFilter.SHOW_TEXT)
        for (let n = marche.nextNode(); n; n = marche.nextNode())
          n.textContent = n.textContent!.replace(/\u00a0/g, ' ')
        // Une ligne vide y est un caractère invisible.
        if (lignes[i].textContent !== ligne.texte) return
        code.replaceChildren(...lignes[i].childNodes)
        marquer(code, ligne.mots)
      })
    }
}

// Coloriés seulement une fois à l'écran, et de nouveau quand le thème change.
const aColorier = new WeakMap<Element, () => void>()
const vus = new IntersectionObserver((entrees) => {
  for (const x of entrees)
    if (x.isIntersecting) {
      vus.unobserve(x.target)
      x.target.classList.add('colorie')
      aColorier.get(x.target)?.()
    }
})
apresThemeEditeur(() => {
  for (const e of document.querySelectorAll('.agent-diff.colorie')) aColorier.get(e)?.()
})

export function creerDiff(d: Diff, fichier: string | null): HTMLElement {
  const el = document.createElement('div')
  el.className = 'agent-diff'
  const morceaux: Cellule[][] = []
  const toutes: HTMLElement[] = []
  const total = d.morceaux.reduce((s, m) => s + m.lignes.length, 0)
  // Un bouton pour deux ou trois lignes ne sert à rien.
  const visibles = total > VISIBLES + 5 ? VISIBLES : total
  // L'une après l'autre, 400 ms au plus en tout (250 de retards et 150 de fondu).
  const pas = Math.min(25, 250 / Math.max(1, visibles))
  let rang = 0
  d.morceaux.forEach((m, i) => {
    if (i > 0) {
      const saut = span('agent-saut', '⋯')
      saut.hidden = rang >= visibles
      toutes.push(saut)
    }
    const cellules: Cellule[] = []
    for (const l of lignesDe(m)) {
      const ligne = span(`agent-ligne ${l.type}`)
      const numero = l.type === 'moins' ? l.ancien : l.nouveau
      const code = span('code', l.texte)
      marquer(code, l.mots)
      ligne.append(
        span('numero', numero === null ? '' : String(numero)),
        span('signe', l.type === 'plus' ? '+' : l.type === 'moins' ? '−' : ''),
        code
      )
      ligne.style.setProperty('--retard', `${Math.round(rang * pas)}ms`)
      ligne.hidden = rang >= visibles
      rang++
      const place = l.nouveau
      if (fichier && place !== null) {
        ligne.classList.add('ouvrable')
        ligne.addEventListener('click', () => {
          // Une sélection à la souris n'ouvre rien.
          if (getSelection()?.isCollapsed !== false)
            ouvrirFichier({ chemin: fichier, ligne: Math.max(1, place) })
        })
      }
      cellules.push({ code, ligne: l })
      toutes.push(ligne)
    }
    morceaux.push(cellules)
  })
  el.append(...toutes)
  if (visibles < total) {
    const b = document.createElement('button')
    b.type = 'button'
    b.className = 'agent-reste'
    const n = total - visibles
    b.textContent = `Voir les ${n} autres lignes`
    b.addEventListener('click', () => {
      for (const l of toutes) l.hidden = false
      b.remove()
    })
    el.append(b)
  }
  const coupees =
    d.plus + d.moins - d.morceaux.flatMap((m) => m.lignes).filter((l) => l[0] !== ' ').length
  if (coupees > 0) toutes.at(-1)?.after(span('agent-saut', `⋯ ${coupees} lignes de plus`))
  if (fichier) {
    aColorier.set(el, () => {
      void colorier(morceaux, langageDuFichier(fichier)).catch(() => {})
    })
    vus.observe(el)
  }
  return el
}
