// Règle pure du déroulé d'une réponse de Claude : son journal la donne d'un
// bloc, la vue la dévoile mot à mot. Un mot toutes les `PAS` ms, et jamais plus
// de `DUREE_MAX` ms en tout : une longue réponse défile plus vite.
const PAS = 28
export const DUREE_MAX = 1800

// Combien de mots sont montrés `ecoule` ms après le début, sur `total`.
export function motsMontres(total: number, ecoule: number): number {
  if (total <= 0) return 0
  const pas = Math.min(PAS, DUREE_MAX / total)
  return Math.min(total, Math.floor(ecoule / pas) + 1)
}
