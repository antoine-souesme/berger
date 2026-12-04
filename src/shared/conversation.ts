// Règles pures de la vue agent : du journal d'une session de Claude Code (une
// ligne JSON par entrée) aux éléments affichés, et de l'écran du terminal au
// choix que l'agent attend.
import { diffCreation, diffTextes, lirePatch, type Diff } from './diff-agent'
import { lancement, tacheFinie, type CommandeFond } from './arriere-plan'

// `moment` : l'heure de l'entrée du journal (absente s'il ne la donne pas).
// `msg` et `jetons` : la réponse de Claude d'où vient l'élément, et les tokens
// qu'elle avait écrits à ce moment (une réponse s'étale sur plusieurs lignes).
type Commun = { id: string; moment?: number }
type DeClaude = { msg?: string; jetons?: number }

export type Element =
  | (Commun & { type: 'moi'; texte: string; images: number; commande: string | null })
  | (Commun & DeClaude & { type: 'texte'; texte: string; modele?: string })
  | (Commun & { type: 'note'; texte: string })
  // La réflexion de Claude : son texte (souvent vide dans le journal) et sa durée.
  | (Commun & DeClaude & { type: 'reflexion'; texte: string; duree: number })
  | (Commun &
      DeClaude & {
        type: 'outil'
        nom: string
        resume: string
        detail: string
        fichier: string | null // à ouvrir dans l'éditeur
        diff: Diff | null
        resultat: string | null
        erreur: boolean
        parMoi?: true // lancée par Antoine avec « ! » : montrée dépliée, jamais groupée
        cree?: true // le fichier n'existait pas
        fin?: number // l'heure du résultat
      })

export const TAILLE_MAX = 8000
const couper = (t: string): string => (t.length > TAILLE_MAX ? t.slice(0, TAILLE_MAX) + '\n…' : t)

type Obj = Record<string, unknown>
const estObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v)
const chaine = (v: unknown): string => (typeof v === 'string' ? v : '')

function texteDe(contenu: unknown): string {
  if (typeof contenu === 'string') return contenu
  if (!Array.isArray(contenu)) return ''
  return contenu
    .filter(estObj)
    .map((b) => (b['type'] === 'text' ? chaine(b['text']) : b['type'] === 'image' ? '[image]' : ''))
    .filter(Boolean)
    .join('\n')
}

// Un message : son texte, et le nombre de ses images.
function texteEtImages(contenu: unknown): [string, number] {
  const blocs = Array.isArray(contenu) ? contenu.filter(estObj) : []
  const texte =
    typeof contenu === 'string' ? contenu : texteDe(blocs.filter((b) => b['type'] === 'text'))
  return [texte, blocs.filter((b) => b['type'] === 'image').length]
}

// Ce qu'Antoine a tapé : sans les messages que Claude Code ajoute lui-même.
// Une commande (`/clear`) est montrée par son nom ; null si rien à montrer.
export function texteTape(brut: string): string | null {
  const commande = /<command-name>([^<]*)<\/command-name>/.exec(brut)
  if (commande) {
    const args = /<command-args>([\s\S]*?)<\/command-args>/.exec(brut)?.[1]?.trim()
    return args ? `${commande[1]} ${args}` : commande[1]
  }
  if (/^\s*<(local-command|task-notification|bash-std|user-prompt-submit-hook)/.test(brut))
    return null
  const bash = /<bash-input>([\s\S]*?)<\/bash-input>/.exec(brut)
  if (bash) return `! ${bash[1].trim()}`
  const t = brut
    .replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, '')
    .replace(/<\/?pasted_content[^>]*>/g, '')
    .trim()
  return t || null
}

// `<bash-stdout>…</bash-stdout><bash-stderr>…</bash-stderr>` : ce qu'a écrit
// une commande lancée par « ! », sans les couleurs du terminal.
function sortieBash(brut: string): { texte: string; erreur: boolean } | null {
  const sortie = /<bash-stdout>([\s\S]*?)<\/bash-stdout>/.exec(brut)
  if (!sortie) return null
  const erreurs = /<bash-stderr>([\s\S]*?)<\/bash-stderr>/.exec(brut)?.[1] ?? ''
  // eslint-disable-next-line no-control-regex
  const net = (t: string): string => t.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '').trim()
  const texte = [net(sortie[1]), net(erreurs)].filter(Boolean).join('\n')
  return { texte: texte || '(rien)', erreur: !!net(erreurs) && !net(sortie[1]) }
}

// La commande lancée (`/clear`), montrée à part du texte ; null pour un message.
export const commandeLancee = (brut: string): string | null =>
  /<command-name>([^<]*)<\/command-name>/.exec(brut)?.[1] ?? null

const diffFait = (resultat: unknown): Diff | null =>
  estObj(resultat) ? lirePatch(resultat['structuredPatch']) : null

function resumeOutil(e: Obj): string {
  for (const cle of ['description', 'file_path', 'command', 'pattern', 'query', 'skill', 'url']) {
    const v = chaine(e[cle]).trim()
    if (v) return v.split('\n')[0].slice(0, 200)
  }
  return ''
}

// Ce qui est gardé d'une lecture à l'autre du même journal (lu par morceaux) :
// le moment de la dernière entrée lue, la dernière commande « ! » tapée (sa
// sortie arrive plus tard) et la note d'un `/compact` qui attend sa commande.
export type SuiviJournal = {
  dernier: number
  bash?: string | null
  resume?: { id: string; texte: string } | null
  // Les jetons écrits par Claude depuis le dernier message tapé, par réponse
  // (une réponse s'étale sur plusieurs lignes qui répètent son décompte).
  jetons?: Record<string, number>
  // Les artefacts publiés dans la conversation, et le dernier touché (lié).
  artefacts?: Record<string, Artefact>
  artefact?: string
  // Les commandes lancées en arrière-plan qui ne sont pas finies, par numéro.
  fonds?: Record<string, CommandeFond>
  // Le dernier élément posé est un outil : une réflexion vide qui le suit n'est
  // pas montrée (elle couperait le groupe d'actions).
  apresOutil?: boolean
}

export const jetonsDuTour = (suivi: SuiviJournal): number =>
  Object.values(suivi.jetons ?? {}).reduce((a, b) => a + b, 0)

// Un artefact sur claude.ai, comme Claude Code le montre sous son champ (« ⧉ titre »).
export type Artefact = { titre: string; url: string }

export const artefactLie = (suivi: SuiviJournal): Artefact | null =>
  (suivi.artefact && suivi.artefacts?.[suivi.artefact]) || null

const OUTIL_ARTEFACT = /artifacts__(publish_files|publish_version|edit_version|create_from_type)$/

// La réponse d'une publication : un bloc JSON avec `slug`, `url` et parfois `title`
// (une republication ne redonne pas le titre).
export function artefactPublie(
  contenu: unknown
): { slug: string; titre: string; url: string } | null {
  const blocs = Array.isArray(contenu) ? contenu : [{ type: 'text', text: contenu }]
  for (const b of blocs) {
    if (!estObj(b)) continue
    let o: unknown
    try {
      o = JSON.parse(chaine(b['text']))
    } catch {
      continue
    }
    if (!estObj(o) || !chaine(o['slug'])) continue
    return { slug: chaine(o['slug']), titre: chaine(o['title']), url: chaine(o['url']) }
  }
  return null
}

function noterArtefact(suivi: SuiviJournal, nom: string, contenu: unknown): void {
  if (!OUTIL_ARTEFACT.test(nom)) return
  const a = artefactPublie(contenu)
  if (!a) return
  const avant = suivi.artefacts?.[a.slug]
  const titre = a.titre || avant?.titre || 'Artefact'
  const url = a.url || avant?.url || `https://claude.ai/artifact/${a.slug}`
  suivi.artefacts = { ...suivi.artefacts, [a.slug]: { titre, url } }
  suivi.artefact = a.slug
}

// Une pause plus longue avant un résumé automatique : Claude l'a fait parce que
// son cache allait expirer (une heure), pas parce que le contexte était plein.
const PAUSE_CACHE = 30 * 60_000

export function noteResume(meta: unknown, pause: number): string {
  if (!estObj(meta) || meta['trigger'] !== 'auto') return 'Conversation résumée'
  if (pause >= PAUSE_CACHE)
    return `Conversation résumée automatiquement : en pause depuis ${Math.round(pause / 60_000)} min, le cache de Claude allait expirer`
  return 'Conversation résumée automatiquement : le contexte était plein'
}

// Lit des lignes du journal et change `elements` en place ; rend ceux qui ont
// changé (un résultat revient à son outil). `sousAgent` : le journal d'un sous-agent.
export function lireEntrees(
  elements: Map<string, Element>,
  lignes: string[],
  option: { sousAgent?: boolean; suivi?: SuiviJournal } = {}
): Element[] {
  const suivi = option.suivi ?? { dernier: 0 }
  const changes = new Map<string, Element>()
  // L'heure de l'entrée en cours, donnée aux éléments qui naissent.
  let heure = 0
  const poser = (e: Element): void => {
    const neuf =
      !elements.has(e.id) && heure && e.moment === undefined ? { ...e, moment: heure } : e
    elements.set(e.id, neuf)
    changes.set(e.id, neuf)
  }
  // Une note restée d'une lecture précédente ne patiente qu'une lecture de plus.
  let resume = suivi.resume ?? null
  const resumeAncien = resume
  let commandeBash = suivi.bash ?? null
  const noterResume = (): void => {
    if (resume) poser({ id: resume.id, type: 'note', texte: resume.texte })
    resume = null
  }
  const poserMoi = (id: string, brut: string, images: number): void => {
    const texte = texteTape(brut)
    const commande = commandeLancee(brut) ?? (/<bash-input>/.test(brut) ? '!' : null)
    if (texte !== null || images) poser({ id, type: 'moi', texte: texte ?? '', images, commande })
    if (commande === '/compact') noterResume()
  }
  const finir = (texte: string): void => {
    const fini = tacheFinie(texte)
    if (fini && suivi.fonds?.[fini]) {
      const { [fini]: _fini, ...reste } = suivi.fonds
      suivi.fonds = reste
    }
  }
  for (const ligne of lignes) {
    let e: unknown
    try {
      e = JSON.parse(ligne)
    } catch {
      continue
    }
    if (!estObj(e) || (e['isSidechain'] === true && !option.sousAgent)) continue
    // La fin d'une commande en arrière-plan, mise en file pour Claude.
    if (e['type'] === 'queue-operation' && e['operation'] === 'enqueue') finir(chaine(e['content']))
    const id = chaine(e['uuid'])
    if (!id) continue
    const avant = suivi.dernier
    const moment = Date.parse(chaine(e['timestamp']))
    if (moment) suivi.dernier = moment
    heure = moment || 0
    if (e['type'] === 'attachment') {
      // Un message envoyé pendant que l'agent travaillait.
      const a = e['attachment']
      if (estObj(a) && a['type'] === 'queued_command') finir(texteEtImages(a['prompt'])[0])
      if (estObj(a) && a['type'] === 'queued_command' && a['isMeta'] !== true)
        poserMoi(id, ...texteEtImages(a['prompt']))
      continue
    }
    if (e['type'] === 'system') {
      // Claude l'écrit avant la commande `/compact` : la note attend qu'elle
      // passe. Un résumé automatique n'a pas de commande : noté tout de suite.
      if (e['subtype'] === 'compact_boundary') {
        noterResume()
        const meta = e['compactMetadata']
        resume = { id, texte: noteResume(meta, avant && moment ? moment - avant : 0) }
        if (estObj(meta) && meta['trigger'] === 'auto') noterResume()
      }
      // Ce que Claude Code écrit en gris dans le terminal (commande inconnue,
      // résumé automatique abandonné…). « Compacted while idle » double la note
      // du résumé, déjà posée.
      if (e['subtype'] === 'informational') {
        const texte = chaine(e['content']).trim()
        // Une commande inconnue n'est pas écrite au journal : posée ici, elle
        // confirme le message envoyé, et sa note vient après.
        const inconnue = /^Unknown command: (\/\S+?)\.?(\s|$)/.exec(texte)?.[1]
        if (inconnue)
          poser({
            id: `${id}-commande`,
            type: 'moi',
            texte: inconnue,
            images: 0,
            commande: inconnue
          })
        if (texte && !/^Compacted while idle\b/.test(texte)) poser({ id, type: 'note', texte })
      }
      continue
    }
    const message = e['message']
    if (!estObj(message)) continue
    const contenu = message['content']
    if (e['type'] === 'user') {
      if (Array.isArray(contenu))
        for (const b of contenu.filter(estObj)) {
          if (b['type'] !== 'tool_result') continue
          const o = elements.get(chaine(b['tool_use_id']))
          if (o?.type === 'outil' && b['is_error'] !== true)
            noterArtefact(suivi, o.nom, b['content'])
          const fond =
            o?.type === 'outil' ? lancement(e['toolUseResult'], o, moment || Date.now()) : null
          if (fond) suivi.fonds = { ...suivi.fonds, [fond.id]: fond }
          if (o?.type === 'outil')
            poser({
              ...o,
              ...(moment ? { fin: moment } : {}),
              // La modification faite, à sa place dans le fichier.
              diff: diffFait(e['toolUseResult']) ?? o.diff,
              ...(estObj(e['toolUseResult']) && e['toolUseResult']['type'] === 'create'
                ? { cree: true as const }
                : {}),
              resultat: couper(texteDe(b['content'])),
              erreur: b['is_error'] === true
            })
        }
      const [textes, images] = texteEtImages(contenu)
      finir(textes)
      if (e['isMeta'] === true || e['isCompactSummary'] === true) continue
      // La sortie d'une commande lancée par « ! » : montrée comme une commande de Claude.
      const sortie = sortieBash(textes)
      if (sortie) {
        poser({
          id,
          type: 'outil',
          nom: 'Bash',
          resume: commandeBash ?? '',
          fichier: null,
          detail: '',
          diff: null,
          resultat: couper(sortie.texte),
          erreur: sortie.erreur,
          parMoi: true
        })
        continue
      }
      // Un message tapé : un nouveau tour commence.
      if (!option.sousAgent && (texteTape(textes) !== null || images)) suivi.jetons = {}
      const bash = /<bash-input>([\s\S]*?)<\/bash-input>/.exec(textes)
      if (bash) commandeBash = bash[1].trim()
      if (textes || images) {
        poserMoi(id, textes, images)
        suivi.apresOutil = false
      }
    } else if (e['type'] === 'assistant' && Array.isArray(contenu)) {
      const usage = message['usage']
      const sortie = estObj(usage) ? usage['output_tokens'] : null
      const cle = chaine(message['id']) || id
      if (typeof sortie === 'number' && sortie > 0)
        suivi.jetons = { ...suivi.jetons, [cle]: Math.max(suivi.jetons?.[cle] ?? 0, sortie) }
      const deClaude: DeClaude = {
        msg: cle,
        ...(typeof sortie === 'number' && sortie > 0 ? { jetons: sortie } : {})
      }
      const modele = chaine(message['model'])
      contenu.filter(estObj).forEach((b, i) => {
        if (b['type'] === 'text') {
          const texte = chaine(b['text'])
          if (!texte.trim()) return
          poser({
            id: `${id}:${i}`,
            type: 'texte',
            texte,
            ...deClaude,
            ...(modele && !modele.startsWith('<') ? { modele } : {})
          })
          suivi.apresOutil = false
        } else if (b['type'] === 'thinking' || b['type'] === 'redacted_thinking') {
          const texte = chaine(b['thinking']).trim()
          if (!texte && suivi.apresOutil) return
          const duree = avant && moment ? Math.max(0, moment - avant) : 0
          poser({ id: `${id}:${i}`, type: 'reflexion', texte, duree, ...deClaude })
        } else if (b['type'] === 'tool_use') {
          suivi.apresOutil = true
          const entree = estObj(b['input']) ? b['input'] : {}
          const nom = chaine(b['name'])
          const diff =
            nom === 'Edit'
              ? diffTextes(chaine(entree['old_string']), chaine(entree['new_string']))
              : nom === 'Write'
                ? diffCreation(chaine(entree['content']))
                : null
          poser({
            id: chaine(b['id']),
            type: 'outil',
            nom,
            resume: resumeOutil(entree),
            fichier: /^\//.test(chaine(entree['file_path'])) ? chaine(entree['file_path']) : null,
            detail: couper(
              chaine(entree['command']) || (diff ? '' : JSON.stringify(entree, null, 2))
            ),
            diff,
            resultat: null,
            erreur: false,
            ...deClaude
          })
        }
      })
    }
  }
  if (resume === resumeAncien || !option.suivi) noterResume()
  suivi.resume = resume
  suivi.bash = commandeBash
  return [...changes.values()]
}

// `cases` : plusieurs réponses, cochées une à une. `curseur` : des options sans
// numéros, et celle où il est.
export type Choix = {
  texte: string
  // `detail` : la description sous l'option ; `libre` : une réponse à écrire soi-même.
  options: { touche: string; libelle: string; coche?: boolean; detail?: string; libre?: true }[]
  cases?: true
  curseur?: number
}

// Le choix affiché dans le terminal (autorisation, question) : le dernier
// groupe d'options numérotées de 1 à n dont l'une porte le curseur, sinon la
// liste sans numéros du bas. Null quand on ne le reconnaît pas.
export function lireChoix(ecran: string): Choix | null {
  const lignes = ecran.split('\n').map((l) => l.replace(/[│┃]/g, ' ').trimEnd())
  const option = /^\s*(❯)?\s*(\d)\.\s+(.+)$/
  type Groupe = { debut: number; curseur: boolean; options: Choix['options'] }
  let t: Groupe | null = null
  let courant: Groupe | null = null
  let fin = -2
  // La largeur de l'écran : celle de ses traits, sinon de sa plus longue ligne.
  const largeur = Math.max(...lignes.map((l) => l.length))
  for (const [i, l] of lignes.entries()) {
    const m = option.exec(l)
    if (!m) {
      // En retrait juste sous une option : la suite d'une option trop longue,
      // sinon sa description.
      const derniere = courant?.options[courant.options.length - 1]
      if (derniere && i === fin + 1 && /^\s{5,}\S/.test(l)) {
        // Coupée : son premier mot ne tenait plus au bout de la ligne d'avant.
        const coupee = lignes[i - 1].length + 1 + l.trim().split(/\s/)[0].length > largeur
        if (derniere.detail !== undefined) derniere.detail += ` ${l.trim()}`
        else if (coupee) derniere.libelle += ` ${l.trim()}`
        else derniere.detail = l.trim()
        fin = i
      }
      continue
    }
    fin = i
    if (m[2] === '1') courant = { debut: i, curseur: false, options: [] }
    if (!courant || Number(m[2]) !== courant.options.length + 1) {
      courant = null
      continue
    }
    courant.options.push({ touche: m[2], libelle: m[3].trim() })
    if (m[1]) courant.curseur = true
    if (courant.curseur && courant.options.length > 1) t = courant
  }
  if (!t) return lireListe(lignes)
  const CASE = /^\[([ x✓✔]?)\]\s*/i
  const cases = t.options.some((o) => CASE.test(o.libelle))
  let haut = t.debut
  while (haut > 0 && t.debut - haut < 40 && !/[─━]{10,}/.test(lignes[haut - 1])) haut--
  const texte = lignes
    .slice(haut, t.debut)
    .map((l) => l.replace(/╌{10,}/, '').trimEnd())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/^\n+|\s+$/g, '')
  // « Type something. » : une réponse écrite dans la carte.
  if (!cases)
    return {
      texte,
      options: t.options.map((o) =>
        /^type something\.?$/i.test(o.libelle) ? { ...o, libre: true as const } : o
      )
    }
  // Avec des cases, les réponses libres passent par le terminal.
  const options = t.options.flatMap(({ touche, libelle, detail }) => {
    const m = CASE.exec(libelle)
    if (!m || /^type something/i.test(libelle.slice(m[0].length))) return []
    return [
      {
        touche,
        libelle: libelle.slice(m[0].length),
        coche: m[1].trim() !== '',
        ...(detail ? { detail } : {})
      }
    ]
  })
  return options.length ? { texte, options, cases: true } : null
}

// Une liste sans numéros (confiance d'un dossier) : des lignes qui se suivent,
// au même retrait, dont une porte le curseur, et « Enter to confirm » dessous.
function lireListe(lignes: string[]): Choix | null {
  // Le bas passe à la ligne dans un panneau étroit.
  const pied = lignes.findLastIndex((l) => /^\s*Enter to confirm/.test(l))
  if (pied < 0 || lignes.slice(pied + 1).filter((l) => l.trim()).length > 1) return null
  const marque = lignes.slice(0, pied).findLastIndex((l) => /^\s*❯ \S/.test(l))
  if (marque < 0) return null
  const retrait = lignes[marque].indexOf('❯') + 2
  const option = (l: string): boolean => new RegExp(`^[ ]{${retrait}}\\S`).test(l.replace('❯', ' '))
  let haut = marque
  while (haut > 0 && option(lignes[haut - 1])) haut--
  let bas = marque
  while (bas + 1 < pied && option(lignes[bas + 1])) bas++
  if (bas - haut < 1 || bas - haut > 6) return null
  let debut = haut
  while (debut > 0 && haut - debut < 40 && !/[─━]{10,}/.test(lignes[debut - 1])) debut--
  return {
    texte: lignes
      .slice(debut, haut)
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .replace(/^\n+|\s+$/g, ''),
    options: lignes
      .slice(haut, bas + 1)
      .map((l, i) => ({ touche: String(i + 1), libelle: l.slice(retrait).trim() })),
    curseur: marque - haut
  }
}

export const sansCurseur = (c: Choix | null): Choix | null =>
  c && c.curseur !== undefined ? { ...c, curseur: 0 } : c

export const memeChoix = (a: Choix | null, b: Choix | null): boolean =>
  JSON.stringify(a) === JSON.stringify(b)
