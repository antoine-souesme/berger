// Les jauges (contexte, 5 h, semaine) sous le champ d'un panneau d'agent, données
// par son Claude.
import type { EtatHote, JaugeHote } from './hote'

// `remise` : ms depuis l'époque.
export type Jauge = { pct: number; remise: number | null }
export type Jauges = {
  modele: string | null
  effort: string | null
  version: string | null
  dossier: string | null
  abonnement: string | null
  contexte: Jauge | null
  cinqHeures: Jauge | null
  semaine: Jauge | null
}

// Les jauges données par l'hôte de la vue agent : relevées à l'instant.
export function jaugesDeHote(e: EtatHote): Jauges {
  const j = (v: JaugeHote | null): Jauge | null => (v ? { pct: v.pct, remise: v.remise } : null)
  return {
    modele: e.modele,
    effort: e.effort,
    version: e.version,
    dossier: e.dossier,
    abonnement: e.abonnement ?? null,
    contexte: j(e.contexte),
    cinqHeures: j(e.cinqHeures),
    semaine: j(e.semaine)
  }
}
