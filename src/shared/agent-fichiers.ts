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

// Claude glisse tout de suite dans son travail un message en texte seul, mais
// garde pour la fin du tour ceux qui ont une image : un message tapé après une
// image encore en attente attend qu'elle soit prise, sinon il la doublerait.
export const doitAttendre = (avant: { chemins: string[] }[]): boolean =>
  avant.some((a) => a.chemins.some(estImage))
