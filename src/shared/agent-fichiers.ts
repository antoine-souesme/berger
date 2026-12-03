// Règles pures des fichiers joints à un message de la vue agent : leurs chemins
// partent devant le texte, échappés comme un dépôt dans le terminal.
import { echapperChemin } from './depot'

export function messageAvecFichiers(texte: string, chemins: string[]): string {
  return [...chemins.map(echapperChemin), texte].filter(Boolean).join(' ')
}

export function ajouterSansDoublon(liste: string[], nouveaux: string[]): string[] {
  return [...new Set([...liste, ...nouveaux.filter(Boolean)])]
}

export const estImage = (chemin: string): boolean =>
  /\.(png|jpe?g|gif|webp|bmp|tiff?|heic)$/i.test(chemin)
