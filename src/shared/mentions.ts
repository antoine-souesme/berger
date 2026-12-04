// Règles pures des mentions de fichiers (« @chemin ») dans un message.

// La mention qu'on est en train d'écrire, juste avant le curseur.
export function mentionAvant(avant: string): { place: number; cherche: string } | null {
  const m = /(?:^|\s)@([^\s@]*)$/.exec(avant)
  return m ? { place: avant.length - m[1].length - 1, cherche: m[1] } : null
}

export const texteMention = (relatif: string): string =>
  /\s/.test(relatif) ? `@"${relatif}"` : `@${relatif}`

// ↑ et ↓ dans les messages envoyés : `i` est la place (leur nombre : aucun).
export function rappel(
  messages: string[],
  i: number,
  saisie: string,
  sens: 1 | -1
): { i: number; texte: string } | null {
  const ici = i < messages.length && saisie === messages[i]
  if (saisie && !ici) return null
  const n = (ici ? i : messages.length) + sens
  if (n < 0 || n > messages.length || (!ici && sens > 0)) return null
  return { i: n, texte: messages[n] ?? '' }
}
