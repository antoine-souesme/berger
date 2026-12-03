// Règles pures de la vue d'un panneau : terminal ou agent.
export type VuePanneau = 'terminal' | 'agent'

// Le choix fait à la main, sinon le réglage (qui ne touche pas les shells).
export function vueDe(
  choisie: VuePanneau | undefined,
  defaut: VuePanneau,
  estShell: boolean
): VuePanneau {
  return choisie ?? (estShell ? 'terminal' : defaut)
}

// Les choix retenus par terminal (`localStorage`).
export function lireChoixVues(texte: string | null): Record<string, VuePanneau> {
  let brut: unknown
  try {
    brut = JSON.parse(texte ?? '')
  } catch {
    return {}
  }
  if (!brut || typeof brut !== 'object' || Array.isArray(brut)) return {}
  return Object.fromEntries(
    Object.entries(brut).filter(([, v]) => v === 'terminal' || v === 'agent')
  ) as Record<string, VuePanneau>
}
