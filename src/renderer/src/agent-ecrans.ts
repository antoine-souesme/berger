// Les écrans que la vue agent ouvre à la place de ceux de Claude Code :
// `/resume` (reprendre une autre conversation du dossier), et `/permissions`.
import { age, filtrerConversations, type Conversation } from '../../shared/reprise'
import { GENRES, PORTEES, type Genre, type Portee, type Regle } from '../../shared/permissions'
import { icone } from './icones'

export type Ecran = { el: HTMLElement; focus: () => void }

const el = (balise: string, classe = '', texte = ''): HTMLElement => {
  const e = document.createElement(balise)
  if (classe) e.className = classe
  if (texte) e.textContent = texte
  return e
}

function boutonIcone(nom: string, titre: string, faire: () => void): HTMLButtonElement {
  const b = document.createElement('button')
  b.type = 'button'
  b.className = 'agent-icone'
  b.title = titre
  b.setAttribute('aria-label', titre)
  b.append(icone(nom, 'currentColor', 14))
  b.addEventListener('click', faire)
  return b
}

// Le cadre commun : une flèche de retour, un titre, une ligne de message.
function cadre(
  titre: string,
  fermer: () => void
): { el: HTMLElement; corps: HTMLElement; message: (t: string, erreur?: boolean) => void } {
  const ecran = el('div', 'agent-ecran')
  const tete = el('div', 'agent-sous-tete')
  tete.append(
    boutonIcone('arrow-left', 'Retour à la conversation (Échap)', fermer),
    el('span', 'agent-resume', titre)
  )
  const corps = el('div', 'agent-ecran-corps')
  const ligne = el('div', 'agent-ecran-message')
  ligne.hidden = true
  ecran.append(tete, corps, ligne)
  ecran.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Escape' || ev.isComposing) return
    ev.preventDefault()
    ev.stopPropagation()
    fermer()
  })
  return {
    el: ecran,
    corps,
    message: (t, erreur = false) => {
      ligne.hidden = !t
      ligne.textContent = t
      ligne.classList.toggle('erreur', erreur)
    }
  }
}

// `/resume` : la liste des conversations, filtrée par le champ ; un clic (ou ↵)
// demande à `choisir` de la reprendre.
export function creerReprise(
  adresse: string,
  cherche: string,
  fermer: () => void,
  choisir: (id: string) => Promise<string | null> // rend l'erreur
): Ecran {
  const { el: ecran, corps, message } = cadre('Reprendre une conversation', fermer)
  ecran.classList.add('reprise')
  const champ = document.createElement('input')
  champ.type = 'search'
  champ.className = 'agent-ecran-champ'
  champ.placeholder = 'Chercher une conversation'
  champ.value = cherche
  champ.setAttribute('aria-label', 'Chercher une conversation')
  const liste = el('div', 'agent-ecran-liste')
  liste.setAttribute('role', 'listbox')
  corps.append(champ, liste)
  let toutes: Conversation[] = []
  let montrees: Conversation[] = []
  let choisie = 0
  let occupe = false

  const marquer = (): void => {
    ;[...liste.children].forEach((b, i) => {
      b.classList.toggle('actif', i === choisie)
      b.setAttribute('aria-selected', String(i === choisie))
    })
    liste.children[choisie]?.scrollIntoView({ block: 'nearest' })
  }
  const prendre = async (c: Conversation): Promise<void> => {
    if (occupe) return
    occupe = true
    ecran.classList.add('occupe')
    message('Reprise de la conversation…')
    const erreur = await choisir(c.id)
    occupe = false
    ecran.classList.remove('occupe')
    if (erreur) message(erreur, true)
  }
  const dessiner = (): void => {
    montrees = filtrerConversations(toutes, champ.value)
    choisie = Math.min(choisie, Math.max(0, montrees.length - 1))
    const maintenant = Date.now()
    liste.replaceChildren(
      ...montrees.map((c, i) => {
        const b = el('button', 'agent-conversation') as HTMLButtonElement
        b.type = 'button'
        b.setAttribute('role', 'option')
        const details = el('span', 'agent-conversation-details', age(c.date, maintenant))
        if (c.branche) {
          const branche = el('span', 'branche')
          branche.append(icone('git-branch', 'currentColor', 11), c.branche)
          details.append(branche)
        }
        b.append(el('span', 'agent-conversation-titre', c.titre), details)
        b.addEventListener('mousemove', () => {
          if (choisie === i) return
          choisie = i
          marquer()
        })
        b.addEventListener('click', () => void prendre(c))
        return b
      })
    )
    if (!toutes.length)
      liste.append(el('div', 'agent-ecran-vide', 'Aucune autre conversation dans ce dossier.'))
    else if (!montrees.length)
      liste.append(el('div', 'agent-ecran-vide', 'Aucune conversation ne correspond.'))
    marquer()
  }
  champ.addEventListener('input', () => {
    choisie = 0
    dessiner()
  })
  champ.addEventListener('keydown', (ev) => {
    if (ev.isComposing) return
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
      ev.preventDefault()
      const n = montrees.length
      if (!n) return
      choisie = (choisie + (ev.key === 'ArrowDown' ? 1 : n - 1)) % n
      marquer()
    } else if (ev.key === 'Enter') {
      ev.preventDefault()
      const c = montrees[choisie]
      if (c) void prendre(c)
    }
  })
  message('Lecture des conversations…')
  void window.berger
    .demander<{ conversations?: Conversation[]; erreur?: string }>('berger:agent-conversations', {
      adresse
    })
    .then((r) => {
      if (r.erreur) return message(r.erreur, true)
      message('')
      toutes = r.conversations ?? []
      dessiner()
    })
  return { el: ecran, focus: () => champ.focus() }
}

const ONGLETS: Record<Genre, { nom: string; aide: string; exemple: string }> = {
  allow: {
    nom: 'Autorisées',
    aide: 'Claude ne demande pas pour celles-ci.',
    exemple: 'Bash(npm test *)'
  },
  ask: {
    nom: 'Demandées',
    aide: 'Claude demande toujours avant celles-ci.',
    exemple: 'Bash(git push *)'
  },
  deny: {
    nom: 'Refusées',
    aide: 'Claude ne peut jamais faire celles-ci.',
    exemple: 'Read(./.env)'
  },
  additionalDirectories: {
    nom: 'Dossiers',
    aide: 'Dossiers où Claude peut travailler en plus de celui du projet.',
    exemple: '~/dev/autre-projet'
  }
}

export const NOMS_PORTEES: Record<Portee, string> = {
  local: 'ce projet, pour moi',
  projet: 'ce projet',
  compte: 'compte'
}

type Lues = {
  regles?: Regle[]
  malFormes?: Portee[]
  fichiers?: Record<Portee, string>
  erreur?: string
}

// `/permissions` : les règles des fichiers de réglages, par onglet ; une croix
// en retire une, le champ du bas en ajoute une dans l'onglet affiché.
export function creerPermissions(adresse: string, fermer: () => void): Ecran {
  const { el: ecran, corps, message } = cadre('Autorisations', fermer)
  ecran.classList.add('permissions')
  let genre: Genre = 'allow'
  let lues: Lues = {}
  const onglets = el('div', 'agent-ecran-onglets')
  onglets.setAttribute('role', 'tablist')
  const aide = el('div', 'agent-ecran-aide')
  const liste = el('div', 'agent-ecran-liste')
  const note = el(
    'div',
    'agent-ecran-note',
    'Les autorisations données pendant la session ne sont visibles que dans le terminal.'
  )
  const ajout = el('form', 'agent-ecran-ajout') as HTMLFormElement
  const champ = document.createElement('input')
  champ.className = 'agent-ecran-champ'
  champ.setAttribute('aria-label', 'Nouvelle règle')
  champ.spellcheck = false
  const portee = document.createElement('select')
  portee.setAttribute('aria-label', 'Fichier où l’écrire')
  for (const p of PORTEES) portee.append(new Option(NOMS_PORTEES[p], p))
  const ajouter = el('button', 'agent-ecran-bouton', 'Ajouter') as HTMLButtonElement
  ajouter.type = 'submit'
  ajout.append(champ, portee, ajouter)
  corps.append(onglets, aide, liste, ajout, note)

  const changer = async (
    action: 'ajouter' | 'retirer',
    g: Genre,
    regle: string,
    p: Portee
  ): Promise<boolean> => {
    const r = await window.berger.demander<{ erreur?: string }>('berger:agent-permission', {
      adresse,
      action,
      genre: g,
      regle,
      portee: p
    })
    if (r.erreur) message(r.erreur, true)
    else message('')
    await relire()
    return !r.erreur
  }
  const dessiner = (): void => {
    onglets.replaceChildren(
      ...GENRES.map((g) => {
        const b = el('button', 'agent-ecran-onglet', ONGLETS[g].nom) as HTMLButtonElement
        b.type = 'button'
        b.setAttribute('role', 'tab')
        b.setAttribute('aria-selected', String(g === genre))
        b.classList.toggle('actif', g === genre)
        const n = (lues.regles ?? []).filter((r) => r.genre === g).length
        if (n) b.append(el('span', 'nombre', String(n)))
        b.addEventListener('click', () => {
          genre = g
          dessiner()
          champ.focus()
        })
        return b
      })
    )
    aide.textContent = ONGLETS[genre].aide
    champ.placeholder = `Nouvelle règle, par exemple ${ONGLETS[genre].exemple}`
    const regles = (lues.regles ?? []).filter((r) => r.genre === genre)
    liste.replaceChildren(
      ...regles.map((r) => {
        const ligne = el('div', 'agent-regle')
        const source = el('span', `agent-regle-source ${r.portee}`, NOMS_PORTEES[r.portee])
        source.title = lues.fichiers?.[r.portee] ?? ''
        ligne.append(
          el('code', 'agent-regle-texte', r.regle),
          source,
          boutonIcone(
            'x',
            'Retirer cette règle',
            () => void changer('retirer', r.genre, r.regle, r.portee)
          )
        )
        return ligne
      })
    )
    if (!regles.length && lues.regles) liste.append(el('div', 'agent-ecran-vide', 'Aucune règle.'))
    const casses = lues.malFormes ?? []
    if (casses.length)
      liste.append(
        el(
          'div',
          'agent-ecran-vide erreur',
          `Mal formé, non lu : ${casses.map((p) => lues.fichiers?.[p] ?? NOMS_PORTEES[p]).join(', ')}`
        )
      )
  }
  const relire = async (): Promise<void> => {
    const r = await window.berger.demander<Lues>('berger:agent-permissions', { adresse })
    if (r.erreur) message(r.erreur, true)
    lues = r.erreur ? lues : r
    dessiner()
  }
  ajout.addEventListener('submit', async (ev) => {
    ev.preventDefault()
    const regle = champ.value.trim()
    if (!regle) return champ.focus()
    ajouter.disabled = true
    if (await changer('ajouter', genre, regle, portee.value as Portee)) champ.value = ''
    ajouter.disabled = false
    champ.focus()
  })
  dessiner()
  void relire()
  return { el: ecran, focus: () => champ.focus() }
}
