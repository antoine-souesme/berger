// Les écrans que la vue agent ouvre à la place de ceux de Claude Code : `/resume`
// (reprendre une autre conversation du dossier), `/permissions`, `/mcp`, `/agents`,
// `/context`, `/cost` et `/status`.
import { age, filtrerConversations, type Conversation } from '../../shared/reprise'
import { GENRES, PORTEES, type Genre, type Portee, type Regle } from '../../shared/permissions'
import { icone } from './icones'
import {
  cumulCout,
  jetonsCourts,
  lignesMcp,
  mcpEnAttente,
  partsContexte,
  prixAffiche,
  type ActionMcp,
  type Tour
} from '../../shared/ecrans-agent'
import { nomModele } from '../../shared/ecran-agent'
import { dureeTour } from '../../shared/activite'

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

// --- Écrans remplis par le SDK (`/mcp`, `/agents`, `/context`, `/cost`, `/status`) ------

type Lu<T> = { ok?: true; valeur?: T; erreur?: string }
const lireEcran = <T>(adresse: string, quoi: string): Promise<Lu<T>> =>
  window.berger.demander<Lu<T>>('berger:agent-ecran', { adresse, quoi })

function bouton(texte: string, classe: string, faire: () => void): HTMLButtonElement {
  const b = el('button', classe, texte) as HTMLButtonElement
  b.type = 'button'
  b.addEventListener('click', faire)
  return b
}

// Le cadre et le focus d'un écran sans champ : l'écran lui-même prend le clavier (Échap).
function ecranSansChamp(ecran: HTMLElement): Ecran {
  ecran.tabIndex = -1
  return { el: ecran, focus: () => ecran.focus() }
}

// `/mcp` : un serveur par ligne, son état, d'où il vient, ses outils et ses actions.
// Rafraîchi après chaque action, et toutes les 2 s tant qu'un serveur est en attente.
export function creerMcp(adresse: string, fermer: () => void, lecture: boolean): Ecran {
  const { el: ecran, corps, message } = cadre('Serveurs MCP', fermer)
  ecran.classList.add('mcp')
  const liste = el('div', 'agent-ecran-liste')
  corps.append(liste)
  let occupe = false
  let minuterie = 0
  const LIBELLES: Record<ActionMcp, string> = {
    couper: 'Couper',
    rallumer: 'Rallumer',
    reconnecter: 'Reconnecter'
  }
  const agir = async (action: ActionMcp, serveur: string): Promise<void> => {
    if (occupe || lecture) return
    occupe = true
    ecran.classList.add('occupe')
    message(`${LIBELLES[action]} ${serveur}…`)
    const r = await window.berger.demander<{ erreur?: string }>('berger:agent-mcp', {
      adresse,
      action,
      serveur
    })
    occupe = false
    ecran.classList.remove('occupe')
    message(r.erreur ?? '', !!r.erreur)
    await relire()
  }
  const dessiner = (statuts: unknown[]): void => {
    const lignes = lignesMcp(statuts)
    liste.replaceChildren(
      ...lignes.map((l) => {
        const ligne = el('div', 'agent-mcp')
        ligne.dataset['serveur'] = l.nom
        const tete = el('div', 'agent-mcp-tete')
        const etat = el('span', `agent-mcp-etat ${classeEtat(l.etat)}`, l.etat)
        tete.append(el('span', 'agent-mcp-nom', l.nom), etat)
        if (l.origine) tete.append(el('span', 'agent-mcp-origine', l.origine))
        if (l.outils)
          tete.append(el('span', 'agent-mcp-outils', `${l.outils} outil${l.outils > 1 ? 's' : ''}`))
        const actions = el('span', 'agent-mcp-actions')
        for (const a of l.actions) {
          const b = bouton(LIBELLES[a], 'agent-ecran-bouton', () => void agir(a, l.nom))
          b.dataset['action'] = a
          b.disabled = lecture
          actions.append(b)
        }
        tete.append(actions)
        ligne.append(tete)
        if (l.erreur) ligne.append(el('div', 'agent-mcp-erreur', l.erreur))
        if (l.aConnecter)
          ligne.append(
            el(
              'div',
              'agent-ecran-note',
              'Ce serveur demande une connexion : lance /mcp dans Claude Code, dans un terminal.'
            )
          )
        return ligne
      })
    )
    if (!lignes.length) liste.append(el('div', 'agent-ecran-vide', 'Aucun serveur MCP.'))
  }
  const relire = async (): Promise<void> => {
    clearTimeout(minuterie)
    const r = await lireEcran<unknown[]>(adresse, 'mcp')
    if (r.erreur) return message(r.erreur, true)
    if (!occupe) message('')
    const statuts = Array.isArray(r.valeur) ? r.valeur : []
    dessiner(statuts)
    if (mcpEnAttente(statuts))
      minuterie = window.setTimeout(() => {
        if (ecran.isConnected) void relire()
      }, 2000)
  }
  message('Lecture des serveurs…')
  void relire()
  return ecranSansChamp(ecran)
}

const classeEtat = (etat: string): string =>
  ({
    Connecté: 'connecte',
    'En échec': 'echec',
    'Connexion nécessaire': 'echec',
    'En attente': 'attente',
    Coupé: 'coupe'
  })[etat] ?? ''

type Agent = { name: string; description?: string; model?: string }

// `/agents` : les agents disponibles, filtrés par le champ ; un clic (ou ↵) met
// `@agent-<nom> ` dans le champ du message.
export function creerAgents(
  adresse: string,
  cherche: string,
  fermer: () => void,
  choisir: (nom: string) => void,
  lecture: boolean
): Ecran {
  const { el: ecran, corps, message } = cadre('Agents', fermer)
  ecran.classList.add('agents')
  const champ = document.createElement('input')
  champ.type = 'search'
  champ.className = 'agent-ecran-champ'
  champ.placeholder = 'Chercher un agent'
  champ.value = cherche
  champ.setAttribute('aria-label', 'Chercher un agent')
  const liste = el('div', 'agent-ecran-liste')
  liste.setAttribute('role', 'listbox')
  corps.append(champ, liste)
  let tous: Agent[] = []
  let montres: Agent[] = []
  let choisi = 0
  const marquer = (): void => {
    ;[...liste.children].forEach((b, i) => {
      b.classList.toggle('actif', i === choisi)
      b.setAttribute('aria-selected', String(i === choisi))
    })
    liste.children[choisi]?.scrollIntoView({ block: 'nearest' })
  }
  const prendre = (a: Agent): void => {
    if (!lecture) choisir(a.name)
  }
  const dessiner = (): void => {
    const q = champ.value.trim().toLowerCase()
    montres = tous.filter(
      (a) => !q || a.name.toLowerCase().includes(q) || a.description?.toLowerCase().includes(q)
    )
    choisi = Math.min(choisi, Math.max(0, montres.length - 1))
    liste.replaceChildren(
      ...montres.map((a, i) => {
        const b = el('button', 'agent-conversation agent-agent') as HTMLButtonElement
        b.type = 'button'
        b.disabled = lecture
        b.setAttribute('role', 'option')
        const titre = el('span', 'agent-conversation-titre', a.name)
        if (a.model && a.model !== 'inherit')
          titre.append(el('span', 'agent-agent-modele', nomModele(a.model) ?? a.model))
        b.append(titre, el('span', 'agent-agent-description', a.description ?? ''))
        b.addEventListener('mousemove', () => {
          if (choisi === i) return
          choisi = i
          marquer()
        })
        b.addEventListener('click', () => prendre(a))
        return b
      })
    )
    if (!tous.length) liste.append(el('div', 'agent-ecran-vide', 'Aucun agent.'))
    else if (!montres.length)
      liste.append(el('div', 'agent-ecran-vide', 'Aucun agent ne correspond.'))
    marquer()
  }
  champ.addEventListener('input', () => {
    choisi = 0
    dessiner()
  })
  champ.addEventListener('keydown', (ev) => {
    if (ev.isComposing) return
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
      ev.preventDefault()
      const n = montres.length
      if (!n) return
      choisi = (choisi + (ev.key === 'ArrowDown' ? 1 : n - 1)) % n
      marquer()
    } else if (ev.key === 'Enter') {
      ev.preventDefault()
      const a = montres[choisi]
      if (a) prendre(a)
    }
  })
  message('Lecture des agents…')
  void lireEcran<Agent[]>(adresse, 'agents').then((r) => {
    if (r.erreur) return message(r.erreur, true)
    message('')
    tous = (Array.isArray(r.valeur) ? r.valeur : []).filter((a) => a && typeof a.name === 'string')
    dessiner()
  })
  return { el: ecran, focus: () => champ.focus() }
}

// Les couleurs du thème, dans l'ordre des catégories ; le libre et la réserve à part.
const COULEURS = ['--clavier', '--vert', '--jaune', '--rouge', '--gris-clair', '--vif']
const couleurPart = (sorte: string, i: number): string =>
  sorte === 'free'
    ? 'var(--actif)'
    : sorte === 'buffer'
      ? 'var(--gris)'
      : `var(${COULEURS[i % COULEURS.length]})`

// `/context` : le total, une barre découpée par catégorie et la liste des catégories.
export function creerContexte(adresse: string, fermer: () => void): Ecran {
  const { el: ecran, corps, message } = cadre('Contexte', fermer)
  ecran.classList.add('contexte')
  message('Calcul du contexte…')
  void lireEcran<unknown>(adresse, 'contexte').then((r) => {
    if (r.erreur) return message(r.erreur, true)
    const c = partsContexte(r.valeur)
    if (!c) return message('Claude n’a pas donné son contexte.', true)
    message('')
    const total = el(
      'div',
      'agent-contexte-total',
      `${jetonsCourts(c.total)} sur ${jetonsCourts(c.max)} jetons, ${Math.round(c.pct)} %`
    )
    const barre = el('div', 'agent-contexte-barre')
    const liste = el('div', 'agent-ecran-liste agent-contexte-liste')
    let n = 0
    for (const p of c.parts) {
      const couleur = couleurPart(p.sorte, p.sorte === 'used' ? n++ : 0)
      const morceau = el('span')
      morceau.style.width = `${p.pct}%`
      morceau.style.background = couleur
      morceau.title = `${p.nom} : ${jetonsCourts(p.jetons)} jetons`
      barre.append(morceau)
      const ligne = el('div', 'agent-contexte-ligne')
      const pastille = el('span', 'agent-contexte-pastille')
      pastille.style.background = couleur
      ligne.append(
        pastille,
        el('span', 'agent-contexte-nom', p.nom),
        el('span', 'agent-contexte-jetons', jetonsCourts(p.jetons)),
        el('span', 'agent-contexte-pct', `${String(p.pct).replace('.', ',')} %`)
      )
      liste.append(ligne)
    }
    if (!c.parts.length) liste.append(el('div', 'agent-ecran-vide', 'Pas de détail par catégorie.'))
    corps.append(total, barre)
    if (c.seuil !== null)
      corps.append(
        el(
          'div',
          'agent-ecran-aide',
          `Résumé automatique de la conversation à ${jetonsCourts(c.seuil)} jetons.`
        )
      )
    corps.append(liste)
  })
  return ecranSansChamp(ecran)
}

type Cout = {
  tours?: Tour[]
  debut?: number | null
  session?: {
    total_cost_usd?: number
    total_duration_ms?: number
    total_api_duration_ms?: number
    total_lines_added?: number
    total_lines_removed?: number
    model_usage?: unknown
  } | null
}

function lignesInfos(corps: HTMLElement, lignes: [string, string | HTMLElement | null][]): void {
  const table = el('div', 'agent-infos')
  for (const [nom, valeur] of lignes) {
    if (valeur === null || valeur === '') continue
    const v = el('span', 'agent-infos-valeur')
    v.append(valeur)
    table.append(el('span', 'agent-infos-nom', nom), v)
  }
  corps.append(table)
}

// `/cost` : le coût de la session, sa durée et les jetons lus et écrits.
export function creerCout(adresse: string, fermer: () => void, abonnement: boolean): Ecran {
  const { el: ecran, corps, message } = cadre('Coût de la session', fermer)
  ecran.classList.add('cout')
  message('Lecture du coût…')
  void lireEcran<Cout>(adresse, 'cout').then((r) => {
    if (r.erreur) return message(r.erreur, true)
    message('')
    const v = r.valeur ?? {}
    const s = v.session
    // L'API d'usage donne le total de la session ; sinon, les tours depuis le lancement.
    const c =
      s && typeof s.total_cost_usd === 'number'
        ? cumulCout([{ total_cost_usd: s.total_cost_usd, modelUsage: s.model_usage }])
        : cumulCout(v.tours ?? [])
    const duree =
      typeof s?.total_duration_ms === 'number'
        ? s.total_duration_ms
        : v.debut
          ? Date.now() - v.debut
          : null
    const lignes =
      typeof s?.total_lines_added === 'number'
        ? `+${s.total_lines_added} −${s.total_lines_removed ?? 0}`
        : null
    const prix = el('div', 'agent-cout-prix', prixAffiche(c.dollars))
    corps.append(prix)
    if (abonnement)
      corps.append(el('div', 'agent-ecran-aide', 'Équivalent au tarif de l’API, non facturé'))
    lignesInfos(corps, [
      ['Durée', duree !== null ? dureeTour(duree) : null],
      [
        'Temps de l’API',
        typeof s?.total_api_duration_ms === 'number' ? dureeTour(s.total_api_duration_ms) : null
      ],
      ['Jetons lus', `${jetonsCourts(c.lus)}`],
      ['Jetons écrits', `${jetonsCourts(c.ecrits)}`],
      ['Lignes modifiées', lignes],
      ['Tours', String(v.tours?.length ?? 0)]
    ])
  })
  return ecranSansChamp(ecran)
}

const FOURNISSEURS: Record<string, string> = {
  firstParty: 'Anthropic',
  bedrock: 'Amazon Bedrock',
  vertex: 'Google Vertex AI',
  foundry: 'Microsoft Foundry',
  gateway: 'Passerelle d’entreprise'
}
const fournisseur = (p: string | undefined): string | null => (p ? (FOURNISSEURS[p] ?? p) : null)

type Statut = {
  compte?: {
    email?: string
    organization?: string
    subscriptionType?: string
    tokenSource?: string
    apiKeySource?: string
    apiProvider?: string
  } | null
  version?: string | null
  modele?: string | null
  dossier?: string
  compteDossier?: string
  session?: string | null
  mcp?: unknown[]
}

// `/status` : version, modèle, compte, dossiers, conversation et serveurs MCP.
export function creerStatut(adresse: string, fermer: () => void, ouvrirMcp: () => void): Ecran {
  const { el: ecran, corps, message } = cadre('État de Claude', fermer)
  ecran.classList.add('statut')
  message('Lecture de l’état…')
  void lireEcran<Statut>(adresse, 'statut').then((r) => {
    if (r.erreur) return message(r.erreur, true)
    message('')
    const v = r.valeur ?? {}
    const c = v.compte ?? {}
    let session: HTMLElement | null = null
    if (v.session) {
      const id = v.session
      session = el('span', 'agent-infos-session')
      const copie = bouton('Copier', 'agent-ecran-bouton petit', () => {
        void navigator.clipboard.writeText(id).then(() => {
          copie.textContent = 'Copié'
          setTimeout(() => (copie.textContent = 'Copier'), 1500)
        })
      })
      session.append(el('code', '', id), copie)
    }
    const lignes = lignesMcp(v.mcp ?? [])
    const connectes = lignes.filter((l) => l.etat === 'Connecté').length
    const mcp = bouton(
      lignes.length
        ? `${connectes} connecté${connectes > 1 ? 's' : ''} sur ${lignes.length}`
        : 'Aucun',
      'agent-infos-lien',
      ouvrirMcp
    )
    lignesInfos(corps, [
      ['Claude Code', v.version ? `v${v.version}` : null],
      ['Modèle', v.modele ? (nomModele(v.modele) ?? v.modele) : null],
      ['Compte', c.email ?? null],
      ['Organisation', c.organization ?? null],
      ['Abonnement', c.subscriptionType ?? null],
      ['Connexion', c.tokenSource ?? c.apiKeySource ?? fournisseur(c.apiProvider)],
      ['Dossier du compte', v.compteDossier ?? null],
      ['Dossier de travail', v.dossier ?? null],
      ['Conversation', session],
      ['Serveurs MCP', mcp]
    ])
  })
  return ecranSansChamp(ecran)
}
