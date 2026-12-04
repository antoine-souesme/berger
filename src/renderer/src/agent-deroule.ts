// Une réponse de Claude se déroule mot à mot : chaque mot paraît en fondu et
// la réponse grandit ligne par ligne, comme écrite sous les yeux. Un bloc de
// code paraît d'un coup, à son tour.
import { DUREE_MAX, motsMontres } from '../../shared/deroule'

// Les mots du texte, dans l'ordre, chacun dans son élément.
function decouper(n: HTMLElement): HTMLElement[] {
  const mots: HTMLElement[] = []
  const parcourir = (parent: Node): void => {
    for (const enfant of [...parent.childNodes]) {
      if (enfant instanceof HTMLElement) {
        if (enfant.matches('pre, table, hr, img')) {
          enfant.classList.add('mot')
          mots.push(enfant)
        } else parcourir(enfant)
        continue
      }
      if (!(enfant instanceof Text) || !enfant.data.trim()) continue
      const morceaux = document.createDocumentFragment()
      for (const m of enfant.data.split(/(\s+)/)) {
        if (!m) continue
        if (!m.trim()) {
          morceaux.append(m)
          continue
        }
        const mot = document.createElement('span')
        mot.className = 'mot'
        mot.textContent = m
        morceaux.append(mot)
        mots.push(mot)
      }
      enfant.replaceWith(morceaux)
    }
  }
  parcourir(n)
  return mots
}

// `suivre` est appelé à chaque image : la conversation suit la réponse qui grandit.
export function derouler(n: HTMLElement, suivre: () => void): void {
  const mots = decouper(n)
  if (!mots.length) return
  n.classList.add('deroule')
  n.style.height = '0px'
  const debut = performance.now()
  let montres = 0
  let fini = false
  // Fenêtre cachée : les images ne viennent plus, le texte finit quand même.
  const secours = setTimeout(() => {
    montres = mots.length
    for (const m of mots) m.classList.add('vu')
    finir()
  }, DUREE_MAX + 700)
  const finir = (): void => {
    if (fini) return
    fini = true
    clearTimeout(secours)
    n.style.height = ''
    // Les derniers mots finissent leur fondu avant que la classe parte.
    setTimeout(() => n.classList.remove('deroule'), 400)
    suivre()
  }
  const pas = (): void => {
    if (fini) return
    const voulu = n.isConnected ? motsMontres(mots.length, performance.now() - debut) : mots.length
    for (; montres < voulu; montres++) mots[montres].classList.add('vu')
    if (montres >= mots.length) return finir()
    // Hauteur : jusqu'au bas du dernier mot montré.
    const haut = n.getBoundingClientRect().top
    const bas = mots[montres - 1].getBoundingClientRect().bottom
    n.style.height = `${Math.ceil(bas - haut)}px`
    suivre()
    requestAnimationFrame(pas)
  }
  pas()
}
