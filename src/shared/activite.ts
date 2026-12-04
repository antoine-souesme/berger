// Règles pures de l'activité de l'agent : ce qu'il fait, et depuis quand.
import type { Element } from './conversation'

export function dureeTour(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000))
  if (s < 60) return `${s} s`
  const min = Math.floor(s / 60)
  return min < 60 ? `${min} min ${s % 60} s` : `${Math.floor(min / 60)} h ${min % 60} min`
}

// « 15 jetons », « 1,2 k jetons » ; rien avant le premier.
export function texteJetons(n: number): string {
  if (n <= 0) return ''
  if (n < 1000) return `${n} jeton${n > 1 ? 's' : ''}`
  return `${(n / 1000).toFixed(1).replace('.', ',').replace(/,0$/, '')} k jetons`
}

const ACTIONS: Record<string, string> = {
  Bash: 'Lance une commande',
  Edit: 'Modifie un fichier',
  Write: 'Modifie un fichier',
  Read: 'Lit un fichier',
  Grep: 'Cherche',
  Glob: 'Cherche',
  WebSearch: 'Consulte le web',
  WebFetch: 'Consulte le web',
  Agent: 'Lance un sous-agent',
  Task: 'Lance un sous-agent'
}

// L'action du dernier outil sans résultat.
export function activite(elements: Element[]): string {
  for (let i = elements.length - 1; i >= 0; i--) {
    const e = elements[i]
    if (e.type === 'outil' && e.resultat === null) return ACTIONS[e.nom] ?? 'Utilise un outil'
  }
  return 'Réfléchit'
}
