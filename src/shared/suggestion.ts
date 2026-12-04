// Règle pure de la suggestion de Claude Code : après une réponse, il propose
// parfois le message suivant, écrit grisé (estompé) dans son champ, après `❯`.
// Un texte non grisé dans le champ est un vrai texte tapé : pas une suggestion.
export type Morceau = { texte: string; estompe: boolean }

export function suggestionEcran(lignes: Morceau[][]): string | null {
  const texte = (l: Morceau[]): string => l.map((m) => m.texte).join('')
  const i = lignes.findLastIndex((l) => /^❯\s/.test(texte(l)))
  if (i < 0) return null
  const morceaux: Morceau[] = []
  for (let j = i; j < lignes.length; j++) {
    const t = texte(lignes[j])
    // Le champ s'arrête au trait du bas ; une suggestion longue passe à la ligne.
    if (j > i && (!t.trim() || /^[─━]/.test(t))) break
    let reste = j === i ? 2 : 0 // `❯ `
    for (const m of lignes[j]) {
      const coupe = Math.min(reste, m.texte.length)
      reste -= coupe
      morceaux.push({ texte: m.texte.slice(coupe), estompe: m.estompe })
    }
    morceaux.push({ texte: ' ', estompe: true })
  }
  if (morceaux.some((m) => !m.estompe && m.texte.trim())) return null
  const s = texte(morceaux).replace(/\s+/g, ' ').trim()
  return s || null
}
