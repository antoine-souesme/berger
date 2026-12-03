// Règles pures de la vue agent : du journal d'une session de Claude Code (une
// ligne JSON par entrée) aux éléments affichés, et de l'écran du terminal au
// choix que l'agent attend.
export type Element =
  | { id: string; type: 'moi'; texte: string; images: number; commande: string | null }
  | { id: string; type: 'texte'; texte: string }
  | { id: string; type: 'note'; texte: string }
  | {
      id: string
      type: 'outil'
      nom: string
      resume: string
      detail: string
      diff: { avant: string; apres: string } | null
      resultat: string | null
      erreur: boolean
    }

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
  if (bash) return `! ${bash[1]}`
  const t = brut
    .replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, '')
    .replace(/<\/?pasted_content[^>]*>/g, '')
    .trim()
  return t || null
}

// La commande lancée (`/clear`), montrée à part du texte ; null pour un message.
export const commandeLancee = (brut: string): string | null =>
  /<command-name>([^<]*)<\/command-name>/.exec(brut)?.[1] ?? null

function resumeOutil(e: Obj): string {
  for (const cle of ['description', 'file_path', 'command', 'pattern', 'query', 'skill', 'url']) {
    const v = chaine(e[cle]).trim()
    if (v) return v.split('\n')[0].slice(0, 200)
  }
  return ''
}

// Lit des lignes du journal et change `elements` en place ; rend ceux qui ont
// changé (un résultat revient à son outil). `sousAgent` : le journal d'un sous-agent.
export function lireEntrees(
  elements: Map<string, Element>,
  lignes: string[],
  option: { sousAgent: boolean } = { sousAgent: false }
): Element[] {
  const changes = new Map<string, Element>()
  const poser = (e: Element): void => {
    elements.set(e.id, e)
    changes.set(e.id, e)
  }
  const poserMoi = (id: string, brut: string, images: number): void => {
    const texte = texteTape(brut)
    if (texte !== null || images)
      poser({ id, type: 'moi', texte: texte ?? '', images, commande: commandeLancee(brut) })
  }
  for (const ligne of lignes) {
    let e: unknown
    try {
      e = JSON.parse(ligne)
    } catch {
      continue
    }
    if (!estObj(e) || (e['isSidechain'] === true && !option.sousAgent)) continue
    const id = chaine(e['uuid'])
    if (!id) continue
    if (e['type'] === 'attachment') {
      // Un message envoyé pendant que l'agent travaillait.
      const a = e['attachment']
      if (estObj(a) && a['type'] === 'queued_command' && a['isMeta'] !== true)
        poserMoi(id, ...texteEtImages(a['prompt']))
      continue
    }
    if (e['type'] === 'system') {
      if (e['subtype'] === 'compact_boundary')
        poser({ id, type: 'note', texte: 'Conversation résumée' })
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
          if (o?.type === 'outil')
            poser({
              ...o,
              resultat: couper(texteDe(b['content'])),
              erreur: b['is_error'] === true
            })
        }
      if (e['isMeta'] === true || e['isCompactSummary'] === true) continue
      const [textes, images] = texteEtImages(contenu)
      if (textes || images) poserMoi(id, textes, images)
    } else if (e['type'] === 'assistant' && Array.isArray(contenu)) {
      contenu.filter(estObj).forEach((b, i) => {
        if (b['type'] === 'text') {
          const texte = chaine(b['text'])
          if (texte.trim()) poser({ id: `${id}:${i}`, type: 'texte', texte })
        } else if (b['type'] === 'tool_use') {
          const entree = estObj(b['input']) ? b['input'] : {}
          const nom = chaine(b['name'])
          const diff =
            nom === 'Edit'
              ? { avant: chaine(entree['old_string']), apres: chaine(entree['new_string']) }
              : nom === 'Write'
                ? { avant: '', apres: chaine(entree['content']) }
                : null
          poser({
            id: chaine(b['id']),
            type: 'outil',
            nom,
            resume: resumeOutil(entree),
            detail: couper(
              chaine(entree['command']) || (diff ? '' : JSON.stringify(entree, null, 2))
            ),
            diff: diff && { avant: couper(diff.avant), apres: couper(diff.apres) },
            resultat: null,
            erreur: false
          })
        }
      })
    }
  }
  return [...changes.values()]
}

export type Choix = { texte: string; options: { touche: string; libelle: string }[] }

// Le choix affiché dans le terminal (autorisation, question) : le dernier
// groupe d'options numérotées de 1 à n dont l'une porte le curseur. Null quand
// on ne le reconnaît pas, ou qu'il en faut cocher plusieurs : le terminal sert.
export function lireChoix(ecran: string): Choix | null {
  const lignes = ecran.split('\n').map((l) => l.replace(/[│┃]/g, ' ').trimEnd())
  const option = /^\s*(❯)?\s*(\d)\.\s+(.+)$/
  type Groupe = { debut: number; curseur: boolean; options: Choix['options'] }
  let t: Groupe | null = null
  let courant: Groupe | null = null
  let fin = -2
  for (const [i, l] of lignes.entries()) {
    const m = option.exec(l)
    if (!m) {
      // La suite d'une option trop longue, en retrait juste sous elle.
      const derniere = courant?.options[courant.options.length - 1]
      if (derniere && i === fin + 1 && /^\s{5,}\S/.test(l)) {
        derniere.libelle += ` ${l.trim()}`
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
  if (!t || t.options.some((o) => /^(\[[ x✓✔]?\]|[☐☑☒])/i.test(o.libelle))) return null
  let haut = t.debut
  while (haut > 0 && t.debut - haut < 40 && !/[─━]{10,}/.test(lignes[haut - 1])) haut--
  const texte = lignes
    .slice(haut, t.debut)
    .map((l) => l.replace(/╌{10,}/, '').trimEnd())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/^\n+|\s+$/g, '')
  return { texte, options: t.options }
}

export const memeChoix = (a: Choix | null, b: Choix | null): boolean =>
  JSON.stringify(a) === JSON.stringify(b)
