// Règles pures de la mise à jour de Claude Code : la version installée (cible du
// lien `~/.local/bin/claude`) comparée à celle de la session.
const VERSION = /^\d+\.\d+\.\d+$/

// `…/claude/versions/2.1.337` → `2.1.337` ; autre chose → null.
export function versionDuLien(cible: string): string | null {
  const fin = cible.split('/').pop() ?? ''
  return VERSION.test(fin) ? fin : null
}

// La version installée, si elle est strictement plus récente que celle de la session.
export function miseAJourDispo(session: string | null, installee: string | null): string | null {
  if (!session || !installee || !VERSION.test(session) || !VERSION.test(installee)) return null
  const a = session.split('.').map(Number)
  const b = installee.split('.').map(Number)
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return b[i] > a[i] ? installee : null
  return null
}
