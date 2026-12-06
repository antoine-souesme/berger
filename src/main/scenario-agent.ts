import {
  appendFileSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  existsSync,
  readFileSync,
  realpathSync,
  utimesSync,
  writeFileSync
} from 'fs'
import { homedir, tmpdir } from 'os'
import { join } from 'path'
import { spawnSync } from 'child_process'
import { app, type BrowserWindow } from 'electron'
import { terminauxDeLArbre } from '../shared/spaces'
import { MOD_AGENT, MOD_NOUVEAU } from '../shared/panneau-agent'
import { ecrireDoc } from './ecriture'
import { Hc } from './hc'

// Un space neuf dont l'écran de choix lance tout de suite un terminal (comme Entrée).
export const SPACE_TERMINAL = `(async () => {
  const r = await window.berger.demander('berger:structure', { type: 'space.nouveau' })
  if (r.erreur) return r
  const c = await window.berger.demander('berger:structure', {
    type: 'panneau.choisir', space: r.space, onglet: r.onglet, panneau: r.panneau,
    dossier: ${JSON.stringify(homedir())}, choix: { genre: 'terminal' }
  })
  return c.erreur ? c : r
})()`

// BERGER_SCENARIO=agent BERGER_DONNEES=<dossier à part> BERGER_SCENARIO_ETAPES=blanc|base|lisibilite,…  (infos : une commande inconnue devient une note)
//   La vue agent, dans un space créé puis fermé et un dossier `berger-essai…`.
//   Le dossier de données à part ouvre un workspace vide : aucun terminal
//   d'Antoine n'est affiché (refusé sinon). `blanc` vérifie l'adresse et
//   l'étiquette sans rien taper. Un peu des limites de Claude est consommé.
//   Par défaut : un panneau d'agent, lancé depuis l'écran de choix (compte
//   ~/.claude-antoine, Haiku, mode manuel). Avec `terminal` : Claude Code lancé dans
//   un terminal, qui doit rester un simple terminal (agent dans la colonne).
//
// Règles : l'adresse vient du document (jamais de la page) ; avant chaque
// touche ou envoi, le terminal porte l'étiquette du space créé (ou le panneau
// d'agent est un bloc du space créé) et l'élément visé est dans son panneau ; au
// premier doute ou à la première attente manquée, tout s'arrête et seul le space
// créé est fermé.
type Outils = {
  t: string
  space: string
  dossier: string
  attendre: (quoi: string, code: string, ms?: number) => Promise<void>
  capture: (nom: string) => Promise<void>
  cliquer: (selecteur: string, i?: number) => Promise<void>
  cliquerTexte: (selecteur: string, texte: string) => Promise<void>
  regler: (quoi: 'modele' | 'effort' | 'mode' | 'reflexion', valeur: string) => Promise<void>
  textes: (selecteur: string) => Promise<string[]>
  ecrire: (texte: string) => Promise<void>
  envoyer: (texte: string) => Promise<void>
  ecran: () => string
  repos: () => Promise<void>
  panneau: <T>(code: string) => Promise<T>
  note: (t: string) => void
  pause: (ms: number) => Promise<void>
  ouvrirReglages: () => void
  cacher: (oui: boolean) => void
  lettre: (c: string) => void
  // Une touche avec ses modificateurs (⌃B…), donnée à la fenêtre d'essai seule.
  touche: (code: string, modificateurs: ('control' | 'shift' | 'alt' | 'meta')[]) => void
  deposer: (type: string, x: number, y: number, files: string[]) => Promise<unknown>
  souris: (
    type: 'mouseDown' | 'mouseMove' | 'mouseUp',
    x: number,
    y: number,
    clics?: number
  ) => void
  // Panneau d'agent : la conversation écrite dans ses props, et son état dans la colonne.
  session: () => Promise<string | null>
  etatColonne: () => Promise<string>
  js: <T>(code: string) => Promise<T>
  lireSpace: () => Promise<SpaceDoc | null>
  hc: (...args: string[]) => string
  garde: () => Promise<void> // le terminal ou le panneau est bien celui du space de test
  changerPanneau: (id: string) => void
}

type BlocDoc = {
  type?: string
  id?: string
  content?: Record<string, unknown>
  children?: BlocDoc[]
}
type SpaceDoc = {
  id: string
  name?: string
  folder?: string
  tabs?: { id: string; root?: BlocDoc }[]
}

const blocsDe = (n: BlocDoc | undefined): BlocDoc[] =>
  !n ? [] : n.type === 'block' ? [n] : (n.children ?? []).flatMap(blocsDe)

export async function jouerAgent(o: {
  w: BrowserWindow
  capture: (nom: string) => Promise<void>
  lireSpace: (id: string) => Promise<unknown>
  reservePrete?: (compte: string) => boolean
}): Promise<void> {
  const { w, capture } = o
  const wc = w.webContents
  const note = (t: string): void => console.log(`[berger] scenario: agent ${t}`)
  const pause = (ms: number): Promise<void> => new Promise((f) => setTimeout(f, ms))
  if (!process.env['BERGER_DONNEES']) return note('refusé : BERGER_DONNEES manque. fin')
  const etapes = (process.env['BERGER_SCENARIO_ETAPES'] ?? 'blanc').split(',')
  // Claude Code lancé dans un terminal : il reste un simple terminal.
  const enTerminal = etapes.includes('terminal')
  const js = <T>(code: string): Promise<T> => wc.executeJavaScript(code)
  const reprendre = process.env['BERGER_SCENARIO_REPRENDRE'] ?? ''
  let space = ''
  let dossier: string
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('HC_')))
  const hc = (...args: string[]): string => {
    const p = spawnSync('hc', args, { encoding: 'utf8', env })
    if (p.status !== 0) throw new Error(`hc ${args[0]} : ${p.stderr.trim()}`)
    return p.stdout
  }
  const lireSpace = async (): Promise<SpaceDoc | null> =>
    ((await o.lireSpace(space)) as SpaceDoc | null) ?? null
  try {
    await pause(3000)
    // BERGER_SCENARIO_FERMER : des spaces laissés par un essai précédent, fermés
    // d'abord ; refusé si l'un a un terminal vivant.
    for (const id of (process.env['BERGER_SCENARIO_FERMER'] ?? '').split(',').filter(Boolean)) {
      if (!/^sp[0-9a-f]{32}$/.test(id)) throw new Error(`space à fermer inattendu « ${id} »`)
      const doc = (await o.lireSpace(id)) as SpaceDoc | null
      const vivants = (doc?.tabs ?? [])
        .flatMap((x) => terminauxDeLArbre(x.root))
        .filter((a) => !a.startsWith('agent:'))
        .filter((a) =>
          spawnSync('hc', ['get', a, '--json'], { encoding: 'utf8' }).stdout.includes(
            '"state":"live"'
          )
        )
      if (vivants.length) throw new Error(`${id} a encore un terminal : ${vivants.join(' ')}`)
      // Un panneau d'agent hors d'un dossier d'essai : ce space n'est pas un space de test.
      const etranger = (doc?.tabs ?? [])
        .flatMap((x) => blocsDe(x.root))
        .some((b) => {
          const mod = b.content?.['mod']
          const props = b.content?.['props'] as { dossier?: string } | undefined
          return (
            mod !== undefined && mod !== MOD_NOUVEAU && !props?.dossier?.includes('/berger-essai')
          )
        })
      if (etranger) throw new Error(`${id} n'est pas un space d'essai`)
      await js(
        `window.berger.demander('berger:structure', { type: 'space.fermer', space: ${JSON.stringify(id)} })`
      )
      note(`space vide fermé : ${id}`)
    }
    // BERGER_SCENARIO_REPRENDRE : le space laissé ouvert par un essai précédent
    // (étape `garder`), pour vérifier ce qui revient au relancement de Berger.
    let choix = '' // l'écran de choix du space créé (panneau d'agent)
    if (reprendre) {
      space = reprendre
      wc.send('berger:scenario-space', { space })
      await pause(2000)
    } else {
      const deja = await js<number>(`document.querySelectorAll('.xterm-hote, .vue-agent').length`)
      if (deja) throw new Error(`${deja} panneau affiché avant le space de test`)
      const r = await js<{ space?: string; panneau?: string; erreur?: string }>(
        enTerminal
          ? SPACE_TERMINAL
          : `window.berger.demander('berger:structure', { type: 'space.nouveau' })`
      )
      space = r.space ?? ''
      choix = r.panneau ?? ''
    }
    if (!/^sp[0-9a-f]{32}$/.test(space)) throw new Error(`space inattendu « ${space} »`)
    // L'adresse : le seul terminal (ou panneau d'agent) du space dans le document.
    let t = ''
    let panneauId = choix
    for (let i = 0; i < 20 && !t && (enTerminal || reprendre); i++, await pause(300)) {
      const doc = await lireSpace()
      const l = (doc?.tabs ?? []).flatMap((x) => terminauxDeLArbre(x.root))
      if (l.length > 1) throw new Error(`plusieurs panneaux dans le space : ${l.join(' ')}`)
      t = l[0] ?? ''
    }
    if (reprendre) panneauId = t.replace(/^agent:/, '')
    if (enTerminal && !t) throw new Error('space absent du document')
    if (!enTerminal && !panneauId) throw new Error('écran de choix absent du document')
    if (!enTerminal && !t) t = `agent:${panneauId}`

    // Le terminal est bien celui du space créé, ou le panneau d'agent un bloc de ce
    // space ; sinon rien ne part.
    const agent = t.startsWith('agent:')
    const garde = async (): Promise<void> => {
      if (agent) {
        const doc = await lireSpace()
        const b = (doc?.tabs ?? []).flatMap((x) => blocsDe(x.root)).find((x) => x.id === panneauId)
        if (!b) throw new Error(`${panneauId} n'est pas un panneau du space de test`)
        return
      }
      const f = JSON.parse(hc('get', t, '--json')) as {
        address: string
        state: string
        labels?: Record<string, string>
      }
      if (f.address !== t || f.state !== 'live' || f.labels?.['herdr.space'] !== space)
        throw new Error(`${t} n'est pas le terminal de test`)
    }
    await garde()
    dossier = realpathSync(mkdtempSync(join(tmpdir(), 'berger-essai-agent-')))
    note(`adresse ${t}, space ${space}, dossier ${dossier}`)
    wc.send('berger:scenario-space', { space })
    // Tout ce qui touche la page passe par le panneau de cette adresse.
    // Le panneau d'agent peut changer (étape `choix`) : relu à chaque usage.
    const P = (): string =>
      agent
        ? `document.querySelector('#zone-terminaux .panneau[data-panneau=${JSON.stringify(panneauId)}]')`
        : `document.querySelector('.xterm-hote[data-adresse=${JSON.stringify(t)}]')?.closest('.panneau')`
    const panneau = <T>(code: string): Promise<T> =>
      js(
        `(() => { const P = ${P()}; if (!P) throw new Error('panneau absent'); return ${code} })()`
      )
    const attendre = async (quoi: string, code: string, ms = 60_000): Promise<void> => {
      for (const fin = Date.now() + ms; Date.now() < fin; await pause(300))
        if (await js<boolean>(`(() => { const P = ${P()}; return !!P && !!(${code}) })()`))
          return note(`vu : ${quoi}`)
      await capture(`pas-vu-${quoi.replace(/[^a-z0-9]+/gi, '-')}`)
      throw new Error(`PAS VU : ${quoi}`)
    }
    // Un seul panneau affiché, le nôtre, et le space de test est celui de la page.
    const gardePage = async (): Promise<void> => {
      await garde()
      const seul = await js<string[]>(
        `[...document.querySelectorAll('#zone-terminaux .panneau')].map((e) => e.dataset.panneau)`
      )
      const ici = await js<string | null>(`${P()}?.dataset.panneau ?? null`)
      if (seul.length !== 1 || !ici || seul[0] !== ici)
        throw new Error(`page inattendue : ${seul.join(' ')}`)
    }
    const cliquer = async (selecteur: string, i = 0): Promise<void> => {
      await gardePage()
      const ok = await panneau<boolean>(
        `(() => { const e = P.querySelectorAll(${JSON.stringify(selecteur)})[${i}]; e?.click(); return !!e })()`
      )
      if (!ok) throw new Error(`introuvable : ${selecteur}`)
    }
    // Le texte et ↵ sont donnés au champ lui-même : même sans le clavier, ils ne
    // peuvent pas arriver ailleurs.
    const ecrire = async (texte: string): Promise<void> => {
      await gardePage()
      const ok = await panneau<boolean>(`(() => {
        const c = P.querySelector('.vue-agent textarea')
        if (!c) return false
        c.focus()
        if (document.hasFocus() && document.activeElement !== c) return false
        c.value = ${JSON.stringify(texte)}
        c.dispatchEvent(new Event('input', { bubbles: true }))
        c.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
        return true
      })()`)
      if (!ok) throw new Error('le champ de message n’a pas le clavier')
    }
    // Le premier élément dont le texte contient `texte`.
    const cliquerTexte = async (selecteur: string, texte: string): Promise<void> => {
      await gardePage()
      const ok = await panneau<boolean>(
        `(() => { const e = (() => { const l = [...P.querySelectorAll(${JSON.stringify(selecteur)})]; return l.find((b) => b.innerText.trim() === ${JSON.stringify(texte)}) ?? l.find((b) => b.innerText.includes(${JSON.stringify(texte)})) })(); e?.click(); return !!e })()`
      )
      if (!ok) throw new Error(`introuvable : ${selecteur} « ${texte} »`)
    }
    // Modèle, effort ou mode de la session.
    const regler = async (quoi: string, valeur: string): Promise<void> => {
      await gardePage()
      const r = await js<{ erreur?: string }>(
        `window.berger.demander('berger:agent-regler', ${JSON.stringify({ adresse: t, quoi, valeur })})`
      )
      if (r.erreur) throw new Error(`réglage ${quoi} : ${r.erreur}`)
      note(`réglé : ${quoi} ${valeur}`)
    }
    const sansTerminal = (): never => {
      throw new Error('un panneau d’agent n’a pas de terminal')
    }
    const outils: Outils = {
      get t() {
        return t
      },
      changerPanneau: (id) => {
        panneauId = id
        t = `agent:${id}`
      },
      space,
      dossier,
      attendre,
      capture,
      cliquer,
      cliquerTexte,
      regler,
      textes: (s) =>
        panneau(`[...P.querySelectorAll(${JSON.stringify(s)})].map((e) => e.innerText)`),
      ecrire,
      envoyer: async (texte) => {
        if (agent) sansTerminal()
        await garde()
        hc('send', t, texte)
      },
      ecran: () => (agent ? '' : hc('read', '--lines', '0', t)),
      repos: () =>
        attendre(
          'tour fini',
          `!P.querySelector('.agent-moi.en-attente') && !P.querySelector('.vue-agent.au-travail')`
        ),
      panneau,
      souris: (type, x, y, clickCount = 1) =>
        wc.sendInputEvent({ type, x, y, button: 'left', clickCount }),
      // Une vraie touche, donnée à la fenêtre d'essai seule.
      lettre: (c) => {
        wc.sendInputEvent({ type: 'keyDown', keyCode: c })
        wc.sendInputEvent({ type: 'char', keyCode: c })
        wc.sendInputEvent({ type: 'keyUp', keyCode: c })
      },
      touche: (code, modifiers) => {
        wc.sendInputEvent({ type: 'keyDown', keyCode: code, modifiers })
        wc.sendInputEvent({ type: 'keyUp', keyCode: code, modifiers })
      },
      deposer: (type, x, y, files) => {
        if (!wc.debugger.isAttached()) wc.debugger.attach('1.3')
        return wc.debugger.sendCommand('Input.dispatchDragEvent', {
          type,
          x,
          y,
          data: { items: [], files, dragOperationsMask: 1 }
        })
      },
      ouvrirReglages: () => wc.send('berger:ouvrir-reglages', { section: 'vue-agent' }),
      cacher: (oui) => (oui ? w.hide() : w.showInactive()),
      note,
      pause,
      session: async () => {
        const doc = await lireSpace()
        const b = (doc?.tabs ?? []).flatMap((x) => blocsDe(x.root)).find((x) => x.id === panneauId)
        const props = b?.content?.['props'] as { session?: string | null } | undefined
        return props?.session ?? null
      },
      etatColonne: () =>
        js<string>(
          `document.querySelector('.ligne-agent[data-cle=${JSON.stringify(t)}] .etat-agent')?.getAttribute('aria-label') ?? 'absent'`
        ),
      js,
      lireSpace,
      hc,
      garde
    }
    if (agent && !reprendre)
      await attendre('écran de choix', `P.querySelector('.panneau-choix button')`, 10_000)
    else if (agent) await attendre('panneau d’agent', `P.querySelector('.vue-agent')`, 10_000)
    else await attendre('terminal de test', `P.querySelector('.xterm-screen')`, 10_000)
    await gardePage()
    if (etapes.includes('blanc')) note('essai à blanc : rien tapé')
    else if (enTerminal) {
      await pause(1500)
      await terminalSimple(outils)
    } else {
      await pause(1000)
      if (reprendre) {
        if (etapes.includes('relance-berger')) await relanceBerger2(outils)
      } else {
        preparerDossier(dossier, etapes.includes('ecrans'))
        if (etapes.includes('choix')) await choixPanneau(outils, choix)
        else await choisirAgent(outils, choix)
        await ouvrir(outils)
      }
      if (etapes.includes('relance-berger') && !reprendre) await relanceBerger1(outils)
      if (etapes.includes('copie')) await copie(outils, process.env['BERGER_DONNEES'])
      if (etapes.includes('reglages')) await reglages(outils, process.env['BERGER_DONNEES'])
      if (etapes.includes('animations')) await animations(outils, process.env['BERGER_DONNEES'])
      if (etapes.includes('base')) await base(outils)
      if (etapes.includes('permission')) await permission(outils)
      if (etapes.includes('question')) await question(outils)
      if (etapes.includes('plan')) await plan(outils)
      if (etapes.includes('pendant')) await pendant(outils)
      if (etapes.includes('reglages-hote')) await reglagesHote(outils)
      if (etapes.includes('jauges')) await jauges(outils)
      if (etapes.includes('infos')) await infos(outils)
      if (etapes.includes('commandes')) await commandes(outils)
      if (etapes.includes('sous-agents')) await sousAgents(outils)
      if (etapes.includes('fonds')) await fonds(outils)
      if (etapes.includes('frappe')) await frappe(outils)
      if (etapes.includes('diffs')) await diffs(outils)
      if (etapes.includes('ajouts')) await ajouts(outils)
      if (etapes.includes('depots')) await depots(outils)
      if (etapes.includes('fichiers')) await fichiers(outils)
      if (etapes.includes('groupes')) await groupes(outils)
      if (etapes.includes('lisibilite')) await lisibilite(outils)
      if (etapes.includes('video-seule')) await videoSeule(outils)
      if (etapes.includes('compact')) await compact(outils)
      if (etapes.includes('image-file')) await imageFile(outils)
      if (etapes.includes('bash')) await bash(outils)
      if (etapes.includes('deroule')) await deroule(outils)
      if (etapes.includes('suit')) await suit(outils)
      if (etapes.includes('artefact')) await artefact(outils)
      if (etapes.includes('suggestion')) await suggestion(outils)
      if (etapes.includes('direct')) await direct(outils)
      if (etapes.includes('arriere-plan')) await arrierePlan(outils)
      if (etapes.includes('image-directe')) await imageDirecte(outils)
      if (etapes.includes('refus')) await refus(outils)
      if (etapes.includes('outils-artefacts')) await outilsArtefacts(outils)
      if (etapes.includes('resume-sous-agent')) await resumeSousAgent(outils)
      if (etapes.includes('retour')) await retour(outils)
      if (etapes.includes('demarrage')) await demarrage(outils, o.reservePrete)
      if (etapes.includes('relance')) await relance(outils)
      if (etapes.includes('reprise')) await reprise(outils)
      if (etapes.includes('permissions')) await permissions(outils)
      if (etapes.includes('ecrans')) await ecrans(outils)
      if (etapes.includes('reflexion')) await reflexion(outils)
      if (etapes.includes('autre-berger')) await autreBerger(outils)
      // En dernier : le panneau devient un terminal.
      if (etapes.includes('aller-retour')) await allerRetour(outils)
    }
  } catch (e) {
    note(`ARRÊT : ${(e as Error).message}`)
  } finally {
    if (space && etapes.includes('garder')) note(`space gardé : ${space}`)
    else if (space)
      await js(
        `window.berger.demander('berger:structure', { type: 'space.fermer', space: ${JSON.stringify(space)} })`
      ).catch((e) => note(`fermeture : ${(e as Error).message}`))
    note('fin')
    // `quitter` : Berger quitte comme par ⌘Q (les Claude des panneaux d'agent s'arrêtent).
    if (etapes.includes('quitter')) setTimeout(() => app.quit(), 500)
  }
}

// Le texte sélectionné dans la vue agent est copié (presse-papiers remplacé par
// un faux : celui d'Antoine n'est pas touché). Rien tapé.
async function copie(x: Outils, donnees: string): Promise<void> {
  const regler = async (copierSelection: boolean): Promise<void> => {
    writeFileSync(
      join(donnees, 'reglages.json'),
      JSON.stringify({ terminal: { copierSelection }, notifications: { copie: true } })
    )
    await x.pause(1200)
  }
  await regler(true)
  await x.attendre('conversation', `P.querySelector('.vue-agent .agent-fil')`)
  const copies = (): Promise<string> =>
    x.panneau(`JSON.stringify(window.copiesEssai) + ' bulles=' + JSON.stringify(
      [...document.querySelectorAll('.notification')].map((b) => b.innerText))`)
  const r = await x.panneau<{ x: number; y: number }>(`(() => {
    window.copiesEssai = []
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true, value: { writeText: async (t) => { window.copiesEssai.push(t) } } })
    const essai = document.createElement('div')
    essai.textContent = 'Un texte à copier dans la vue'
    P.querySelector('.vue-agent .agent-fil').append(essai)
    const b = essai.getBoundingClientRect()
    return { x: Math.round(b.x), y: Math.round(b.y + b.height / 2) }
  })()`)
  const tirer = async (): Promise<void> => {
    x.souris('mouseDown', r.x + 1, r.y)
    for (let i = 1; i <= 5; i++) x.souris('mouseMove', r.x + i * 15, r.y)
    x.souris('mouseUp', r.x + 75, r.y)
    await x.pause(500)
  }
  await tirer()
  x.note(`tirée : ${await copies()}`)
  x.souris('mouseDown', r.x + 20, r.y)
  x.souris('mouseUp', r.x + 20, r.y)
  await x.pause(700)
  x.note(`clic simple : ${await copies()}`)
  for (const n of [1, 2]) {
    x.souris('mouseDown', r.x + 20, r.y, n)
    x.souris('mouseUp', r.x + 20, r.y, n)
  }
  await x.pause(500)
  x.note(`double clic : ${await copies()}`)
  await regler(false)
  await tirer()
  x.note(`réglage coupé : ${await copies()}`)
}

// Le menu des commandes, une commande de skill lancée, puis `/clear`.
async function commandes(x: Outils): Promise<void> {
  const taper = (t: string): Promise<void> =>
    x.panneau(`(() => {
      const c = P.querySelector('.vue-agent textarea')
      c.focus()
      c.value = ${JSON.stringify(t)}
      c.dispatchEvent(new Event('input', { bubbles: true }))
    })()`)
  const noms = '.agent-commandes button .agent-commande'
  const boite = (): Promise<string> =>
    x.panneau(`['.agent-saisie', 'textarea', '.envoyer', '.agent-icone'].map((s) => {
      const r = P.querySelector('.vue-agent').querySelector(s).getBoundingClientRect()
      return s + ' ' + r.top + ' ' + r.height
    }).join(' | ')`)
  x.note(`vide : ${await boite()}`)
  await taper('a')
  x.note(`une lettre : ${await boite()}`)
  await taper('/')
  await x.attendre('menu', `P.querySelector('.agent-commandes button:nth-child(2)')`, 10_000)
  x.note(`commandes : ${JSON.stringify(await x.textes(noms))}`)
  await x.capture('25-menu')
  await taper('/hand')
  x.note(`/hand : ${JSON.stringify(await x.textes(noms))}`)
  await x.panneau(
    `P.querySelector('.vue-agent textarea').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))`
  )
  x.note(`complété : ${await x.panneau(`P.querySelector('.vue-agent textarea').value`)}`)
  await x.pause(300)
  await taper('/antoine:handoff ' + 'un texte assez long pour passer à la ligne '.repeat(4))
  await x.pause(300)
  x.note(
    `calque : ${await x.panneau(`['textarea', '.agent-calque'].map((s) => {
      const e = P.querySelector('.agent-saisie ' + s)
      return [e.clientWidth, e.clientHeight, e.scrollHeight].join('x')
    }).join(' | ') + ' ' + P.querySelector('.agent-calque span').textContent`)}`
  )
  await x.capture('25b-calque')
  const commande = (await x.textes(noms)).length ? '' : 'fermé'
  x.note(`menu ${commande}`)
  await x.ecrire('/essai-ok tout de suite')
  await x.pause(300)
  await x.capture('26-attente')
  await x.attendre(
    'commande en surbrillance',
    `P.querySelector('.agent-moi.lance:not(.en-attente)')`
  )
  await x.repos()
  await x.capture('27-commande')
  x.note(`éléments : ${JSON.stringify(await x.textes('.agent-fil > *'))}`)
  await x.ecrire('/clear')
  await x.attendre(
    'conversation vidée',
    `P.querySelectorAll('.agent-texte').length === 0 && !P.querySelector('.en-attente')`,
    20_000
  )
  await x.pause(1500)
  x.note(`après /clear : ${JSON.stringify(await x.textes('.agent-fil > *'))}`)
  await x.capture('28-clear')
}

// Claude Code lancé dans le terminal du space de test (compte ~/.claude-antoine, Haiku,
// mode manuel) : le panneau reste un terminal, sans bascule ni vue agent, et l'agent
// est dans la colonne. La confiance du dossier neuf se donne dans le terminal.
async function terminalSimple(x: Outils): Promise<void> {
  await x.envoyer(
    `cd '${x.dossier}' && CLAUDE_CONFIG_DIR='${COMPTE_ESSAI}' claude --model haiku --permission-mode default`
  )
  await x.attendre('Claude Code', `P.querySelector('.programme')?.textContent === 'Claude Code'`)
  for (let i = 0; i < 40; i++, await x.pause(500)) {
    const ecran = x.ecran()
    if (/Yes, I trust this folder/.test(ecran)) {
      x.note('confiance donnée dans le terminal')
      await x.garde()
      x.hc('keys', x.t, 'down', 'enter')
    }
    if (/─{10,}/.test(ecran) && /^❯ /m.test(ecran)) break
  }
  await x.attendre(
    'agent dans la colonne',
    `document.querySelector('.ligne-agent[data-cle=' + JSON.stringify(${JSON.stringify(x.t)}) + ']')`,
    20_000
  )
  await x.pause(1500)
  const panneau = await x.panneau<{
    bascule: number
    vue: number
    xterm: boolean
    bandeau: string
  }>(
    `({ bascule: P.querySelectorAll('.bascule-vue, .bandeau button:not(.fermer-panneau)').length, vue: P.querySelectorAll('.vue-agent').length, xterm: !!P.querySelector('.xterm-screen'), bandeau: P.querySelector('.bandeau').innerText })`
  )
  x.note(`panneau : ${JSON.stringify(panneau)}`)
  x.note(`dans la colonne : ${await x.etatColonne()}`)
  await x.capture('t0-terminal-simple')
  if (panneau.bascule || panneau.vue || !panneau.xterm)
    throw new Error('le terminal de Claude Code n’est pas un simple terminal')
}

// Le dossier d'essai : une skill d'essai pour la liste des commandes.
// `mcp` : un petit serveur MCP d'essai (stdio), déclaré dans `.mcp.json` du dossier d'essai
// et accepté dans ses réglages locaux (jamais dans ceux du compte).
function preparerDossier(dossier: string, mcp = false): void {
  const skill = join(dossier, '.claude', 'skills', 'essai-ok')
  mkdirSync(skill, { recursive: true })
  writeFileSync(
    join(skill, 'SKILL.md'),
    '---\nname: essai-ok\ndescription: Commande d’essai\n---\nRéponds seulement OK, sans outil.\n'
  )
  if (!mcp) return
  const serveur = join(dossier, 'serveur-mcp.cjs')
  writeFileSync(serveur, SERVEUR_MCP)
  writeFileSync(
    join(dossier, '.mcp.json'),
    JSON.stringify({ mcpServers: { [MCP_ESSAI]: { command: 'node', args: [serveur] } } }, null, 2)
  )
  writeFileSync(
    join(dossier, '.claude', 'settings.local.json'),
    JSON.stringify({ enabledMcpjsonServers: [MCP_ESSAI] }, null, 2)
  )
}

const MCP_ESSAI = 'berger-essai'
// Un serveur MCP minimal : un outil `bonjour`.
const SERVEUR_MCP = `const rl = require('readline').createInterface({ input: process.stdin })
const envoyer = (m) => process.stdout.write(JSON.stringify(m) + '\\n')
rl.on('line', (l) => {
  let m
  try { m = JSON.parse(l) } catch { return }
  if (m.id === undefined) return
  const ok = (result) => envoyer({ jsonrpc: '2.0', id: m.id, result })
  if (m.method === 'initialize')
    ok({ protocolVersion: (m.params && m.params.protocolVersion) || '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 'berger-essai', version: '1.0.0' } })
  else if (m.method === 'tools/list')
    ok({ tools: [{ name: 'bonjour', description: 'Dit bonjour', inputSchema: { type: 'object', properties: {} } }] })
  else if (m.method === 'tools/call') ok({ content: [{ type: 'text', text: 'Bonjour' }] })
  else if (m.method === 'ping') ok({})
  else envoyer({ jsonrpc: '2.0', id: m.id, error: { code: -32601, message: 'inconnu' } })
})
`

const COMPTE_ESSAI = join(homedir(), '.claude-antoine')

// L'écran de choix du space de test devient un panneau d'agent (compte ~/.claude-antoine,
// dossier d'essai), par la même demande que son bouton.
async function choisirAgent(x: Outils, choix: string): Promise<void> {
  const onglet = (await x.lireSpace())?.tabs?.[0]?.id
  const r = await x.js<{ erreur?: string }>(
    `window.berger.demander('berger:structure', ${JSON.stringify({
      type: 'panneau.choisir',
      space: x.space,
      onglet,
      panneau: choix,
      dossier: x.dossier,
      choix: { genre: 'agent', compte: COMPTE_ESSAI }
    })})`
  )
  if (r.erreur) throw new Error(`choix : ${r.erreur}`)
}

// Les terminaux vivants du core (adresses).
const terminauxVivants = (x: Outils): string[] =>
  (JSON.parse(x.hc('ls', '--json')) as { terminals: { address: string }[] }).terminals.map(
    (t) => t.address
  )

// L'écran de choix : à côté du premier, un second dans le dossier d'essai. Entrée lance
// un terminal dans le premier ; un clic sur « Agent · ~/.claude-antoine » fait du second
// un panneau d'agent, sans aucun terminal du core en plus. Le terminal est fermé ensuite.
async function choixPanneau(x: Outils, choix: string): Promise<void> {
  const onglet = (await x.lireSpace())?.tabs?.[0]?.id
  const sel = (id: string): string =>
    `document.querySelector('#zone-terminaux .panneau[data-panneau=${JSON.stringify(id)}]')`
  const voir = async (quoi: string, code: string, ms = 20_000): Promise<void> => {
    for (const fin = Date.now() + ms; Date.now() < fin; await x.pause(300))
      if (await x.js<boolean>(`!!(${code})`)) return x.note(`vu : ${quoi}`)
    await x.capture(`pas-vu-${quoi.replace(/[^a-z0-9]+/gi, '-')}`)
    throw new Error(`PAS VU : ${quoi}`)
  }
  const r = await x.js<{ panneau?: string; erreur?: string }>(
    `window.berger.demander('berger:structure', ${JSON.stringify({
      type: 'panneau.diviser',
      space: x.space,
      onglet,
      panneau: choix,
      sens: 'right',
      dossier: x.dossier
    })})`
  )
  const second = r.panneau
  if (!second) throw new Error(`découpage : ${r.erreur}`)
  await voir('deux écrans de choix', `${sel(second)}?.querySelector('.panneau-choix button')`)
  await x.pause(800)
  x.note(
    `écran de choix : ${JSON.stringify(await x.js(`${sel(second)}.querySelector('.panneau-choix').innerText`))}`
  )
  await x.capture('00-choix')
  // Entrée sur le premier : un terminal.
  await x.js(
    `${sel(choix)}.querySelector('.panneau-choix').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))`
  )
  await voir('terminal lancé par Entrée', `${sel(choix)}?.querySelector('.xterm-hote')`)
  const terminal = (await x.lireSpace())?.tabs
    ?.flatMap((o) => blocsDe(o.root))
    .find((b) => b.id === choix)?.content?.['terminal'] as string | undefined
  if (!terminal) throw new Error('le premier panneau n’est pas un terminal')
  const avant = terminauxVivants(x)
  x.note(`terminal ${terminal} vivant : ${avant.includes(terminal)}`)
  // Un clic sur le bouton du compte d'essai : un panneau d'agent.
  const bouton = `[...${sel(second)}.querySelectorAll('.panneau-choix button')].find((b) => b.innerText.includes('~/.claude-antoine'))`
  if (!(await x.js<boolean>(`!!${bouton}`))) throw new Error('bouton du compte d’essai absent')
  await x.js(`${bouton}.click()`)
  await voir(
    'panneau d’agent',
    `${sel(second)}?.querySelector('.vue-agent[data-pilote="hote"]')`,
    30_000
  )
  const apres = terminauxVivants(x)
  const nouveaux = apres.filter((a) => !avant.includes(a))
  x.note(`terminaux du core créés pour le panneau d’agent : ${JSON.stringify(nouveaux)}`)
  if (nouveaux.length) throw new Error('un terminal a été créé pour le panneau d’agent')
  await x.capture('00-choix-fait')
  await x.js(
    `window.berger.demander('berger:structure', ${JSON.stringify({
      type: 'panneau.fermer',
      space: x.space,
      onglet,
      panneau: choix,
      terminal
    })})`
  )
  x.changerPanneau(second)
  await x.attendre('panneau d’agent seul', `!document.querySelector('.xterm-hote')`, 10_000)
}

// Le panneau d'agent lancé (par l'écran de choix) : Haiku et le mode manuel pour la
// session (les limites sont économisées et chaque outil demande une autorisation).
async function ouvrir(x: Outils): Promise<void> {
  await x.attendre('panneau d’agent', `P.querySelector('.vue-agent[data-pilote="hote"]')`, 30_000)
  await x.regler('modele', 'haiku')
  await x.regler('mode', 'default')
  await x.pause(1500)
  x.note(`bandeau : ${JSON.stringify(await x.textes('.bandeau'))}`)
  x.note(`dans la colonne : ${await x.etatColonne()}`)
  await x.capture('01-lance')
}

// Avant de quitter Berger (avec `garder`) : un mot à retenir, et la conversation notée.
async function relanceBerger1(x: Outils): Promise<void> {
  await x.ecrire('Retiens le mot ZÈBRE. Réponds seulement OK, sans outil.')
  await x.attendre('réponse', `P.querySelector('.agent-texte')`, 90_000)
  await x.repos()
  await x.pause(1500)
  x.note(`session avant de quitter : ${await x.session()}`)
  x.note(`relancer avec BERGER_SCENARIO_REPRENDRE=${x.space}`)
  await x.capture('a0-avant-relance')
}

// Un Claude lancé pour cette conversation (processus dont les arguments la nomment).
function claudeLance(session: string): boolean {
  const r = spawnSync('/bin/ps', ['-axo', 'args='], { encoding: 'utf8' })
  return r.stdout.split('\n').some((l) => l.includes('claude') && l.includes(session))
}

// Berger relancé (BERGER_SCENARIO_REPRENDRE) : le panneau d'agent est à sa place, seul
// dans son onglet, avec sa conversation lue dans le journal ; son Claude est relancé dès
// qu'il est affiché, sur la même conversation, que le premier message continue.
async function relanceBerger2(x: Outils): Promise<void> {
  const doc = await x.lireSpace()
  const blocs = (doc?.tabs ?? []).flatMap((o) => blocsDe(o.root))
  x.note(
    `space : nom « ${doc?.name ?? ''} », dossier « ${doc?.folder ?? ''} », ${doc?.tabs?.length} onglet(s), blocs ${JSON.stringify(blocs.map((b) => b.content?.['mod'] ?? 'terminal'))}`
  )
  x.note(
    `dans la barre : ${JSON.stringify(await x.js(`[...document.querySelectorAll('.ligne-space')].map((e) => e.innerText)`))}`
  )
  const session = await x.session()
  await x.attendre('conversation revenue', `P.querySelectorAll('.agent-texte').length`, 20_000)
  x.note(`messages : ${JSON.stringify(await x.textes('.agent-moi'))}`)
  await x.pause(2000)
  const lance = session ? claudeLance(session) : false
  x.note(`session ${session}, Claude relancé à l'affichage : ${lance}`)
  if (!lance) throw new Error('Claude pas relancé à l’affichage')
  await x.capture('a1-apres-relance')
  await x.regler('modele', 'haiku')
  await x.ecrire('Quel mot t’ai-je demandé de retenir ? Réponds en un seul mot, sans outil.')
  await x.attendre(
    'le mot retenu',
    `[...P.querySelectorAll('.agent-texte')].some((e) => /z[èe]bre/i.test(e.innerText))`,
    90_000
  )
  await x.repos()
  const apres = await x.session()
  x.note(`session après : ${apres}`)
  if (apres !== session) throw new Error('conversation changée')
  await x.capture('a2-continue')
}

// Un panneau d'agent qui appartient à un autre Berger (`Berger-essai`) : sa conversation
// se lit, rien ne s'y écrit, aucun Claude n'y est lancé.
async function autreBerger(x: Outils): Promise<void> {
  await x.ecrire('Réponds seulement OK, sans outil.')
  await x.attendre('réponse', `P.querySelector('.agent-texte')`, 90_000)
  await x.repos()
  await x.pause(1000)
  const session = await x.session()
  if (!session) throw new Error('pas de conversation à montrer')
  const onglet = (await x.lireSpace())?.tabs?.[0]?.id ?? ''
  const panneau = x.t.replace(/^agent:/, '')
  const r = await x.js<{ panneau?: string; erreur?: string }>(
    `window.berger.demander('berger:structure', ${JSON.stringify({
      type: 'panneau.diviser',
      space: x.space,
      onglet,
      panneau,
      sens: 'down',
      dossier: x.dossier
    })})`
  )
  const autre = r.panneau
  if (!autre) throw new Error(`découpage : ${r.erreur}`)
  // Écrit dans le document comme le ferait l'autre Berger.
  const hc = await Hc.ouvrir()
  try {
    await ecrireDoc((m, p) => hc.requete(m, p), {
      type: 'panneau.contenu',
      space: x.space,
      onglet,
      panneau: autre,
      contenu: {
        mod: MOD_AGENT,
        props: { compte: COMPTE_ESSAI, dossier: x.dossier, session, berger: 'Berger-essai' }
      }
    })
  } finally {
    hc.fermer()
  }
  const sel = `document.querySelector('#zone-terminaux .panneau[data-panneau=${JSON.stringify(autre)}]')`
  for (let i = 0; ; i++) {
    if (await x.js<boolean>(`!!${sel}?.querySelector('.vue-agent.lecture-seule .agent-texte')`))
      break
    if (i > 40) throw new Error('panneau de l’autre Berger non montré')
    await x.pause(300)
  }
  await x.pause(800)
  const bandeau = await x.js<string>(`${sel}.querySelector('.agent-bandeau').innerText`)
  const champ = await x.js<boolean>(
    `${sel}.querySelector('.agent-saisie').getBoundingClientRect().height > 0`
  )
  const envoi = await x.js<{ erreur?: string }>(
    `window.berger.demander('berger:agent-envoyer', { adresse: ${JSON.stringify(`agent:${autre}`)}, texte: 'x' })`
  )
  x.note(`autre Berger : bandeau « ${bandeau} », champ visible ${champ}, envoi : ${envoi.erreur}`)
  x.note(
    `dans la colonne : ${await x.js(`document.querySelector('.ligne-agent[data-cle="agent:${autre}"] .etat-agent')?.getAttribute('aria-label')`)}`
  )
  await x.capture('b0-autre-berger')
  if (champ || !envoi.erreur?.includes('autre Berger'))
    throw new Error('panneau de l’autre Berger modifiable')
  await x.js(
    `window.berger.demander('berger:structure', ${JSON.stringify({ type: 'panneau.fermer', space: x.space, onglet, panneau: autre })})`
  )
  await x.pause(1000)
}

// Une question à cases à cocher : deux cases cochées, la réponse part dans la carte.
async function question(x: Outils): Promise<void> {
  await x.ecrire(
    'Utilise l’outil AskUserQuestion (multiSelect: true) pour me demander quels fruits j’aime, avec trois options : Pomme, Poire, Prune. Puis répète ma réponse mot pour mot.'
  )
  await x.attendre(
    'question à cases',
    `P.querySelector('.agent-choix.question .agent-option[role="checkbox"]')`,
    90_000
  )
  x.note(`carte : ${JSON.stringify(await x.textes('.agent-choix'))}`)
  await x.cliquerTexte('.agent-choix .agent-option', 'Pomme')
  await x.cliquerTexte('.agent-choix .agent-option', 'Prune')
  await x.capture('20-question')
  await x.cliquerTexte('.agent-choix .agent-option', 'Répondre')
  await x.attendre('carte partie', `!P.querySelector('.agent-choix')`, 20_000)
  await x.repos()
  x.note(`après : ${JSON.stringify((await x.textes('.agent-fil > *')).slice(-2))}`)
  await x.capture('21-question-repondue')
}

// La fin d'un plan : la carte montre le plan et les modes de départ ; « Lancer en
// validant chaque modification » passe en mode manuel et Claude part.
async function plan(x: Outils): Promise<void> {
  await x.regler('mode', 'plan')
  await x.ecrire(
    'Propose un plan très court (deux étapes) pour créer un fichier plan-essai.txt contenant « ok », puis appelle ExitPlanMode.'
  )
  await x.attendre('fin de plan', `P.querySelector('.agent-choix.plan .agent-option')`, 120_000)
  x.note(`carte : ${JSON.stringify(await x.textes('.agent-choix .agent-option'))}`)
  await x.capture('30-plan')
  await x.cliquerTexte('.agent-choix .agent-option', 'validant chaque modification')
  await x.attendre(
    'mode manuel',
    `[...P.querySelectorAll('.agent-modele')].some((e) => e.innerText === 'Manuel')`,
    30_000
  )
  // Le mode manuel demande l'écriture : autorisée dans la carte.
  for (let i = 0; i < 4; i++) {
    const r = await x.panneau<string>(
      `P.querySelector('.agent-choix') ? 'carte' : P.querySelector('.vue-agent.au-travail') ? 'travail' : 'repos'`
    )
    if (r === 'repos') break
    if (r === 'carte') await x.cliquerTexte('.agent-choix .agent-option', 'Autoriser')
    await x.pause(3000)
  }
  await x.repos()
  x.note(`fichier du plan : ${readdirSync(x.dossier).includes('plan-essai.txt')}`)
  await x.capture('31-plan-lance')
}

// Un message envoyé pendant un long tour part tout de suite (bulle grisée), Claude
// le prend au prochain arrêt ; puis le bouton carré arrête un autre long tour.
async function pendant(x: Outils): Promise<void> {
  await x.regler('mode', 'acceptEdits')
  await x.ecrire(
    'Lance avec Bash : sleep 8 ; echo un. Puis lance : sleep 8 ; echo deux. Une commande à la fois.'
  )
  await x.attendre('au travail', `P.querySelector('.vue-agent.au-travail')`)
  await x.pause(3000)
  await x.ecrire('Ajoute aussi : echo trois, à la fin.')
  await x.pause(500)
  x.note(`bulles en attente : ${JSON.stringify(await x.textes('.agent-moi.en-attente'))}`)
  await x.capture('50-pendant')
  await x.attendre('message pris', `!P.querySelector('.agent-moi.en-attente')`, 90_000)
  x.note(
    `travaille encore quand il est pris : ${await x.panneau<boolean>(`!!P.querySelector('.vue-agent.au-travail')`)}`
  )
  await x.repos()
  x.note(`fil : ${JSON.stringify((await x.textes('.agent-fil > *')).slice(-6))}`)
  await x.capture('51-pris')
  await x.ecrire('Lance avec Bash : sleep 30')
  await x.attendre('au travail', `P.querySelector('.vue-agent.au-travail .agent-icone.arret')`)
  await x.pause(4000)
  await x.cliquer('.agent-icone.arret')
  await x.attendre('arrêté', `!P.querySelector('.vue-agent.au-travail')`, 20_000)
  x.note(`arrêté, état dans la colonne : ${await x.etatColonne()}`)
  await x.capture('52-arrete')
}

// Modèle, effort et mode changés pendant que Claude travaille.
async function reglagesHote(x: Outils): Promise<void> {
  await x.ecrire('Lance avec Bash : sleep 6 ; echo fini')
  await x.attendre('au travail', `P.querySelector('.vue-agent.au-travail')`)
  await x.regler('modele', 'sonnet')
  await x.regler('effort', 'low')
  await x.regler('mode', 'auto')
  await x.pause(1500)
  const vus = await x.textes('.agent-jauges .agent-modele')
  x.note(`sous le champ, au travail : ${JSON.stringify(vus)}`)
  await x.capture('70-reglages')
  // Une carte d'autorisation a pu venir avant le mode auto.
  if (await x.panneau<boolean>(`!!P.querySelector('.agent-choix')`))
    await x.cliquerTexte('.agent-choix .agent-option', 'Autoriser')
  await x.repos()
  await x.regler('modele', 'haiku')
  await x.regler('mode', 'default')
  if (!vus.includes('Sonnet') || !vus.includes('low') || !vus.includes('Auto'))
    throw new Error(`réglages non suivis : ${vus.join(' ')}`)
}

// « Ouvrir dans le terminal » : Claude au repos s'arrête, le panneau devient un terminal
// où le vrai Claude Code reprend la même conversation (`claude --resume`).
async function allerRetour(x: Outils): Promise<void> {
  await x.ecrire('Écris exactement le mot ALPHA, et rien d’autre.')
  await x.attendre(
    'ALPHA',
    `[...P.querySelectorAll('.agent-texte')].some((e) => e.innerText.includes('ALPHA'))`,
    90_000
  )
  await x.repos()
  await x.pause(1000)
  const session = await x.session()
  const panneau = x.t.replace(/^agent:/, '')
  await x.cliquer('.vers-terminal')
  let terminal = ''
  for (let i = 0; !terminal; i++) {
    const b = (await x.lireSpace())?.tabs
      ?.flatMap((o) => blocsDe(o.root))
      .find((y) => y.id === panneau)
    terminal = (b?.content?.['terminal'] as string | undefined) ?? ''
    if (i > 40) throw new Error('le panneau n’est pas devenu un terminal')
    await x.pause(300)
  }
  // Le terminal est bien celui du space de test.
  const f = JSON.parse(x.hc('get', terminal, '--json')) as { labels?: Record<string, string> }
  if (f.labels?.['herdr.space'] !== x.space)
    throw new Error(`${terminal} n'est pas du space de test`)
  for (let i = 0; i < 60; i++, await x.pause(500)) {
    const ecran = x.hc('read', '--lines', '0', terminal)
    if (/Yes, I trust this folder/.test(ecran)) x.hc('keys', terminal, 'down', 'enter')
    if (/─{10,}/.test(ecran) && /^❯ /m.test(ecran)) break
  }
  // Claude Code efface l'écran en démarrant : la session se lit dans son fichier de
  // session (`sessions/<pid>.json` du compte), la conversation à l'écran.
  const g = JSON.parse(x.hc('get', terminal, '--json')) as { foreground?: { pid?: number } }
  let reprise = ''
  try {
    reprise = JSON.parse(
      readFileSync(join(COMPTE_ESSAI, 'sessions', `${g.foreground?.pid}.json`), 'utf8')
    ).sessionId
  } catch {
    // pas de session : l'erreur vient ci-dessous
  }
  const tout = x.hc('read', terminal)
  x.note(
    `dans le terminal : session ${reprise} (attendue ${session}), ALPHA ${tout.includes('ALPHA')}`
  )
  // Un simple terminal : ni bascule ni vue agent.
  const simple = await x.panneau<boolean>(
    `!P.querySelector('.bascule-vue, .vue-agent') && !!P.querySelector('.xterm-screen')`
  )
  x.note(`simple terminal : ${simple}`)
  await x.capture('95-terminal')
  if (!session || reprise !== session || !tout.includes('ALPHA'))
    throw new Error('la conversation n’est pas reprise')
  if (!simple) throw new Error('le terminal montre encore une vue agent')
}

// Une autorisation réglée dans la carte, sans jamais ouvrir le terminal.
async function permission(x: Outils): Promise<void> {
  await x.ecrire('Lance exactement cette commande avec l’outil Bash : touch essai-autorisation.txt')
  await x.attendre('carte d’autorisation', `P.querySelector('.agent-choix .agent-option')`, 90_000)
  x.note(`carte : ${JSON.stringify(await x.textes('.agent-choix'))}`)
  x.note(`état dans la colonne : ${await x.etatColonne()}`)
  await x.capture('10-permission')
  await x.cliquerTexte('.agent-choix .agent-option', 'Autoriser')
  await x.attendre('carte partie', `!P.querySelector('.agent-choix')`, 20_000)
  await x.repos()
  x.note(`fichier créé : ${readdirSync(x.dossier).includes('essai-autorisation.txt')}`)
  await x.capture('11-autorise')
}

// Pendant le tour : les raccourcis dans le champ, les jetons sur la ligne de
// travail. Au repos : la suggestion grisée de Claude, reprise par →.
async function suggestion(x: Outils): Promise<void> {
  const champ = `P.querySelector('.agent-saisie textarea')`
  await x.ecrire('Écris une liste de trois courses, sans outil.')
  await x.repos()
  // Un tour long : la commande attend, les jetons de la première étape se voient.
  await x.ecrire('Lance avec Bash la commande exacte : sleep 6 puis réponds FINI')
  await x.attendre('au travail', `P.querySelector('.vue-agent.au-travail')`)
  x.note(`champ au travail : ${await x.panneau<string>(`${champ}.placeholder`)}`)
  // Claude peut demander l'autorisation, ou lancer la commande tout de suite.
  await x.attendre(
    'autorisation ou jetons',
    `P.querySelector('.agent-option') || /token/.test(P.querySelector('.agent-travail .duree')?.textContent ?? '')`,
    60_000
  )
  if (await x.panneau<boolean>(`!!P.querySelector('.agent-option')`))
    await x.cliquer('.agent-option', 0)
  await x
    .attendre(
      'jetons',
      `/token/.test(P.querySelector('.agent-travail .duree')?.textContent ?? '')`,
      60_000
    )
    .catch(() => x.note('jetons pas vus'))
  x.note(
    `ligne de travail : ${await x.panneau<string>(`P.querySelector('.agent-travail').textContent`)}`
  )
  await x.repos()
  await x.attendre('suggestion', `${champ}.placeholder.endsWith('→')`, 30_000).catch(() =>
    x.note(
      `pas de suggestion ; écran : ${JSON.stringify(
        x
          .ecran()
          .split('\n')
          .filter((l) => l.includes('❯'))
      )}`
    )
  )
  x.note(`champ au repos : ${await x.panneau<string>(`${champ}.placeholder`)}`)
  await x.capture('suggestion')
  await x.panneau(
    `${champ}.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }))`
  )
  x.note(`après → : ${await x.panneau<string>(`${champ}.value`)}`)
  await x.panneau(
    `(() => { const c = ${champ}; c.value = ''; c.dispatchEvent(new Event('input')) })()`
  )
}

// Une longue réponse se déroule mot à mot : des mots montrés de plus en plus
// nombreux, une hauteur qui grandit, puis tout le texte visible.
async function deroule(x: Outils): Promise<void> {
  await x.panneau(`(() => {
    window.__deroule = []
    const debut = performance.now()
    const pas = () => {
      const t = [...P.querySelectorAll('.agent-texte')].at(-1)
      if (t && t.classList.contains('deroule'))
        window.__deroule.push(Math.round(performance.now() - debut) + ':' + t.querySelectorAll('.mot.vu').length + '/' + t.querySelectorAll('.mot').length + 'h' + Math.round(t.getBoundingClientRect().height))
      if (performance.now() - debut < 60000) requestAnimationFrame(pas)
    }
    requestAnimationFrame(pas)
  })()`)
  await x.ecrire('Écris sans outil un paragraphe de 80 mots en lorem ipsum, en trois phrases.')
  await x.attendre('réponse', `P.querySelector('.agent-texte.deroule')`, 60_000)
  await x.pause(500)
  await x.capture('deroule-milieu')
  await x.repos()
  await x.pause(3000)
  await x.capture('deroule-fin')
  const p = JSON.parse(await x.panneau(`JSON.stringify(window.__deroule)`)) as string[]
  x.note(
    `déroulé : ${p.length} images ; ${p.filter((_, i) => i % 10 === 0).join(' ')} … ${p.at(-1)}`
  )
  x.note(
    `après : ${await x.panneau(`(() => { const t = [...P.querySelectorAll('.agent-texte')].at(-1); return t.className + ' | ' + t.style.height + ' | ' + [...t.querySelectorAll('.mot')].filter((m) => getComputedStyle(m).opacity !== '1').length + ' mots pas pleins' })()`)}`
  )
}

// Une longue réponse arrive fenêtre cachée : revenue, la conversation est en bas.
async function suit(x: Outils): Promise<void> {
  const ecart = (): Promise<number> =>
    x.panneau(
      `(() => { const f = P.querySelector('.agent-fil'); return Math.round(f.scrollHeight - f.scrollTop - f.clientHeight) })()`
    )
  await x.ecrire(
    'Écris sans outil une liste à puces Markdown de 40 fruits, un par ligne, sans autre texte.'
  )
  await x.pause(1500)
  x.cacher(true)
  await x.attendre('réponse', `P.querySelector('.agent-texte')`, 90_000)
  await x.repos()
  await x.pause(3500)
  x.note(`cachée, écart au bas : ${await ecart()} px`)
  x.cacher(false)
  await x.pause(1500)
  x.note(`revenue, écart au bas : ${await ecart()} px`)
  await x.capture('suit')
}

// Un artefact publié dans la conversation se montre sous le champ, comme dans
// Claude Code. Pour ne rien publier sur le compte d'Antoine, la publication est
// écrite à la main dans le journal de la session de test.
async function artefact(x: Outils): Promise<void> {
  await x.ecrire('Réponds seulement OK, sans outil.')
  await x.repos()
  // Le Claude du terminal de test n'a pas forcément le même dossier que Berger.
  const nom = x.dossier.split('/').at(-1)!
  const journal = [process.env['CLAUDE_CONFIG_DIR'], join(homedir(), '.claude')]
    .filter((d): d is string => !!d)
    .map((d) => join(d, 'projects'))
    .flatMap((r) => {
      const projet = (() => {
        try {
          return readdirSync(r).find((d) => d.endsWith(nom))
        } catch {
          return undefined
        }
      })()
      return projet
        ? readdirSync(join(r, projet))
            .filter((f) => f.endsWith('.jsonl'))
            .map((f) => join(r, projet, f))
        : []
    })[0]
  if (!journal) throw new Error(`journal de ${nom} introuvable`)
  const quand = new Date().toISOString()
  const ligne = (o: object): string => JSON.stringify({ timestamp: quand, ...o }) + '\n'
  const publier = (n: number, titre: string | null): void =>
    appendFileSync(
      journal,
      ligne({
        type: 'assistant',
        uuid: `essai-artefact-${n}a`,
        message: {
          id: `essai-artefact-${n}`,
          content: [
            {
              type: 'tool_use',
              id: `essai-outil-${n}`,
              name: 'mcp__claude-artifacts__publish_files',
              input: {}
            }
          ]
        }
      }) +
        ligne({
          type: 'user',
          uuid: `essai-artefact-${n}b`,
          message: {
            content: [
              {
                type: 'tool_result',
                tool_use_id: `essai-outil-${n}`,
                content: [
                  {
                    type: 'text',
                    text: JSON.stringify({
                      slug: 'essai',
                      url: 'https://claude.ai/artifact/essai',
                      ...(titre ? { title: titre } : {})
                    })
                  }
                ]
              }
            ]
          }
        })
    )
  publier(1, 'Potager — plan des semis de printemps, version longue')
  await x.attendre('artefact', `P.querySelector('.agent-artefact')`, 15_000)
  x.note(`artefact : ${(await x.textes('.agent-artefact')).join(' | ')}`)
  await x.capture('artefact')
  // Une republication ne redonne pas le titre : il reste.
  publier(2, null)
  await x.pause(2500)
  x.note(`republié : ${(await x.textes('.agent-artefact')).join(' | ')}`)
  await x.cliquer('.agent-artefact')
  await x.pause(500)
}

// « ! commande » : la commande passe par le mode bash de Claude, et sa sortie
// se montre dans la conversation.
async function bash(x: Outils): Promise<void> {
  await x.ecrire('! echo BONJOUR-BASH; ls')
  await x.attendre(
    'sortie de la commande',
    `[...P.querySelectorAll('.agent-fil > *')].some((e) => e.textContent.includes('BONJOUR-BASH') && !e.classList.contains('agent-moi'))`,
    30_000
  )
  await x.repos()
  x.note(`éléments : ${JSON.stringify(await x.textes('.agent-fil > *'))}`)
  await x.capture('bash')
}

// Un message (sa bulle ne saute pas), puis une autorisation donnée dans la carte.
async function base(x: Outils): Promise<void> {
  // Après l'envoi, la bulle ne doit pas sauter : sa position image par image.
  await x.panneau(`(() => {
    const pos = (window.__positions = [])
    const debut = performance.now()
    // Jusqu'à la réponse, qui fait monter la bulle normalement.
    const pas = () => {
      if (P.querySelector('.agent-texte')) return
      const b = [...P.querySelectorAll('.agent-moi')].at(-1)
      const f = P.querySelector('.agent-fil')
      const t = P.querySelector('.agent-travail')
      pos.push(b ? [b, Math.round(b.getBoundingClientRect().bottom), b.className + ',' + getComputedStyle(b).transform + ',' + ',' + (t.classList.contains('fermee') ? 'c' : 'o') + Math.round(t.getBoundingClientRect().height) + '/' + f.clientHeight + '/' + Math.round(f.scrollTop) + '/' + f.scrollHeight] : [null, 0, ''])
      if (performance.now() - debut < 6000) requestAnimationFrame(pas)
    }
    requestAnimationFrame(pas)
  })()`)
  await x.ecrire('Réponds seulement OK')
  await x.pause(300)
  await x.capture('02-en-attente')
  // La bulle d'attente devient le message : le même élément, sans sursaut.
  await x.panneau(`P.querySelector('.agent-moi.en-attente').dataset.essai = '1'`)
  await x.attendre('réponse', `P.querySelector('.agent-texte')`)
  await x.repos()
  x.note(
    `transition travail : ${await x.panneau(`(() => { const t = P.querySelector('.agent-travail'); const c = getComputedStyle(t); return c.transition + ' | ' + c.height + ' | ' + c.display + ' | ' + matchMedia('(prefers-reduced-motion: reduce)').matches + ' | ' + P.querySelector('.vue-agent').className })()`)}`
  )
  x.note(
    `plus grand saut de la bulle : ${await x.panneau(`(() => {
      const p = window.__positions
      let m = 0
      for (let i = 1; i < p.length; i++)
        if (p[i][0] && p[i][0] === p[i - 1][0]) m = Math.max(m, Math.abs(p[i][1] - p[i - 1][1]))
      const d = []
      for (let i = 1; i < p.length; i++)
        if (p[i][1] !== p[i - 1][1] || p[i][2] !== p[i - 1][2]) d.push(i + ':' + (p[i][1] - p[i - 1][1]) + (p[i][0] === p[i - 1][0] ? '' : 'n') + '[' + p[i - 1][2] + '>' + p[i][2] + ']')
      return m + ' px sur ' + p.length + ' images ; ' + d.join(' ')
    })()`)}`
  )
  x.note(
    `bulle gardée : ${await x.panneau(
      `[...P.querySelectorAll('.agent-moi')].map((n) => (n.dataset.essai ?? '-') + n.className).join(' ')`
    )}`
  )
  x.note(`éléments : ${JSON.stringify(await x.textes('.agent-fil > *'))}`)
  await x.capture('03-reponse')
  await x.ecrire('Lance avec Bash la commande exacte : touch essai.txt && sleep 3')
  await x.attendre('autorisation', `P.querySelector('.agent-option')`)
  x.note(`carte : ${JSON.stringify(await x.textes('.agent-choix'))}`)
  await x.capture('04-autorisation')
  await x.cliquer('.agent-option')
  await x.attendre('carte partie', `!P.querySelector('.agent-choix')`)
  await x.repos()
  x.note(`éléments : ${JSON.stringify(await x.textes('.agent-fil > *'))}`)
  await x.capture('05-outil')
}

// Mode, effort et modèle d'un clic, cases à cocher, « @ », ↑, ⌘F, copie d'un
// bloc (faux presse-papiers), fichier ouvert dans l'éditeur.
async function ajouts(x: Outils): Promise<void> {
  const regler = async (quoi: string, libelle: string): Promise<void> => {
    await x.cliquer(`.agent-modele[data-quoi=${quoi}]`)
    await x.pause(200)
    if (quoi === 'modele') await x.capture('60-menu')
    const ok = await x.panneau<boolean>(`(() => {
      const e = [...document.querySelectorAll('.menu .entree')].find((e) => e.querySelector('.libelle').textContent === ${JSON.stringify(libelle)})
      e?.click()
      return !!e })()`)
    if (!ok) throw new Error(`menu : ${libelle} absent`)
    await x
      .attendre(
        `${quoi} ${libelle}`,
        `P.querySelector('.agent-modele[data-quoi=${quoi}]')?.textContent.startsWith(${JSON.stringify(libelle)})`,
        20_000
      )
      .catch(async (e) => {
        x.note(`notes : ${JSON.stringify(await x.textes('.agent-note'))}`)
        throw e
      })
  }
  await x.attendre('modèle', `P.querySelector('.agent-modele[data-quoi=modele]')`, 15_000)
  await regler('mode', 'Plan')
  await regler('mode', 'Manuel')
  await regler('effort', 'high')
  await regler('modele', 'Sonnet')
  await regler('modele', 'Haiku')
  const touche = (key: string): Promise<void> =>
    x.panneau(
      `P.querySelector('.vue-agent textarea').dispatchEvent(new KeyboardEvent('keydown', { key: '${key}', bubbles: true, cancelable: true }))`
    )
  const champ = (t: string): Promise<void> =>
    x.panneau(`(() => {
      const c = P.querySelector('.vue-agent textarea')
      c.focus()
      c.value = ${JSON.stringify(t)}
      c.setSelectionRange(c.value.length, c.value.length)
      c.dispatchEvent(new Event('input', { bubbles: true })) })()`)
  writeFileSync(join(x.dossier, 'notes du jour.txt'), 'bonjour')
  await x.pause(1500)
  await champ('Lis @not')
  await x.attendre('menu @', `P.querySelector('.agent-commandes button')`, 10_000)
  x.note(`@ : ${JSON.stringify(await x.textes('.agent-commandes button'))}`)
  await x.capture('61-mention')
  await touche('Tab')
  const valeur = await x.panneau<string>(`P.querySelector('.vue-agent textarea').value`)
  x.note(`mention : ${valeur}`)
  await x.ecrire(
    `${valeur}avec l'outil Read, puis montre un bloc de code js avec const a = 1 (rien d'autre).`
  )
  await x.attendre('bloc de code', `P.querySelector('.agent-code pre')`, 60_000)
  await x.repos()
  await x.panneau(`(() => {
    window.copiesEssai = []
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true, value: { writeText: async (t) => { window.copiesEssai.push(t) } } }) })()`)
  await x.cliquer('.agent-code button')
  x.note(`copie : ${await x.panneau(`JSON.stringify(window.copiesEssai)`)}`)
  await touche('ArrowUp')
  x.note(`↑ : ${await x.panneau(`P.querySelector('.vue-agent textarea').value`)}`)
  await touche('ArrowDown')
  x.note(`↓ : « ${await x.panneau(`P.querySelector('.vue-agent textarea').value`)} »`)
  await x.panneau(
    `window.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', code: 'KeyF', metaKey: true, bubbles: true, cancelable: true }))`
  )
  await x.panneau(`(() => {
    const c = P.querySelector('.agent-recherche input')
    c.value = 'const'
    c.dispatchEvent(new Event('input', { bubbles: true })) })()`)
  x.note(
    `⌘F : visible ${await x.panneau(`!P.querySelector('.agent-recherche').hidden`)} ${JSON.stringify(await x.textes('.agent-recherche span'))}`
  )
  await x.pause(300)
  await x.capture('62-recherche')
  await x.panneau(
    `P.querySelector('.agent-recherche input').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))`
  )
  await x.ecrire(
    "Utilise l'outil AskUserQuestion avec une seule question à choix multiple (multiSelect true) « Quels fruits ? », options Pomme, Poire, Kiwi. Puis répète seulement mes choix."
  )
  await x.attendre('cases', `P.querySelectorAll('.agent-case').length === 3`, 60_000)
  await x.pause(600)
  await x.cliquer('.agent-option', 0)
  await x.attendre('Pomme', `P.querySelector('.agent-option[aria-checked=true]')`, 8000)
  await x.pause(600)
  await x.cliquer('.agent-option', 2)
  await x.attendre(
    'Kiwi',
    `P.querySelectorAll('.agent-option[aria-checked=true]').length === 2`,
    8000
  )
  await x.capture('63-cases')
  await x.pause(600)
  // « Répondre » envoie les deux cases cochées.
  await x.cliquer('.agent-option.suite')
  await x.attendre('choix rendus', `!P.querySelector('.agent-choix')`, 15_000)
  await x.pause(1500)
  await x.repos()
  x.note(`répétés : ${JSON.stringify((await x.textes('.agent-texte')).slice(-1))}`)
  // En dernier : l'éditeur prend la place du panneau.
  await x.cliquer('.agent-fichier')
  await x.pause(1500)
  await x.capture('64-fichier')
}

// Taper quand la vue a le clavier sans son champ : clic dans la conversation,
// puis bouton disparu (rien n'a le clavier). Rien n'est envoyé.
async function frappe(x: Outils): Promise<void> {
  const lire = async (quand: string): Promise<void> => {
    await x.pause(300)
    x.note(
      `${quand} : « ${await x.panneau(`P.querySelector('.vue-agent textarea').value`)} » champ ${await x.panneau(`document.activeElement === P.querySelector('.vue-agent textarea')`)}`
    )
  }
  const r = await x.panneau<{ x: number; y: number }>(`(() => {
    const b = P.querySelector('.agent-fil').getBoundingClientRect()
    return { x: Math.round(b.x + b.width / 2), y: Math.round(b.y + b.height / 2) } })()`)
  x.souris('mouseDown', r.x, r.y)
  x.souris('mouseUp', r.x, r.y)
  await lire('clic')
  x.lettre('a')
  await x.pause(100)
  x.lettre('b')
  await lire('ab')
  await x.panneau(`document.activeElement.blur()`)
  await lire('sans clavier')
  x.lettre('c')
  await lire('c')
}

// Une modification de deux passages éloignés, puis un long fichier créé ; un clic
// sur une ligne ouvre l'éditeur à cet endroit (en dernier).
// Des lectures à la suite : une seule carte repliée, qui dit combien et de
// quelles sortes, puis qui s'ouvre au clic.
async function groupes(x: Outils): Promise<void> {
  for (const f of ['un', 'deux', 'trois', 'quatre'])
    writeFileSync(join(x.dossier, `${f}.txt`), `${f}\n`)
  await x.ecrire(
    'Avec l’outil Read, lis un.txt, puis deux.txt, puis trois.txt, puis quatre.txt, un appel à la fois. Ensuite réponds seulement FINI.'
  )
  let vu = ''
  for (let i = 0; i < 60 && !vu; i++) {
    await x.pause(500)
    vu = await x.panneau<string>(
      `P.querySelector('.agent-groupe.en-cours > details > summary')?.innerText ?? ''`
    )
  }
  x.note(`groupe au travail : ${JSON.stringify(vu)}`)
  x.note(
    `ouvert au travail : ${await x.panneau(`P.querySelector('.agent-groupe details')?.open`)}, compteur : ${JSON.stringify(await x.textes('.agent-travail .duree'))}`
  )
  await x.attendre(
    'réponse finie',
    `[...P.querySelectorAll('.agent-texte')].some((t) => t.innerText.includes('FINI'))`,
    120_000
  )
  await x.repos()
  x.note(
    `groupes : ${await x.panneau(`JSON.stringify([...P.querySelectorAll('.agent-groupe')].map((g) => [g.querySelector('summary').innerText, g.querySelectorAll('.agent-groupe-liste > .agent-outil').length, g.querySelector('details').open]))`)}`
  )
  x.note(
    `actions seules : ${await x.panneau(`P.querySelectorAll('.agent-fil > .agent-outil:not(.agent-groupe)').length`)}`
  )
  await x.capture('groupe-replie')
  await x.cliquer('.agent-groupe > details > summary')
  await x.pause(400)
  x.note(`ouvert : ${await x.panneau(`P.querySelector('.agent-groupe details').open`)}`)
  await x.capture('groupe-deplie')
}

// Lisibilité (spec, point 13) : pied de la réponse, réponse
// mise en forme, commande échouée ouverte, réflexion, message épinglé.
async function lisibilite(x: Outils): Promise<void> {
  for (const f of ['un', 'deux']) writeFileSync(join(x.dossier, `${f}.txt`), `${f}\n`)
  await x.ecrire(
    'Avec l’outil Read, lis un.txt puis deux.txt. Puis avec l’outil Edit remplace « deux » par « trois » dans deux.txt. Puis lance avec l’outil Bash la commande `ls fichier-absent`. Ensuite réponds avec un titre « Bilan », une liste de deux points, un tableau de deux lignes (fichier, contenu), une citation courte, et le mot `un` en code dans une phrase.'
  )
  await x.attendre('au travail', `P.querySelector('.vue-agent.au-travail')`, 30_000)
  x.note(
    `champ au travail : ${JSON.stringify(await x.panneau(`P.querySelector('.agent-saisie textarea').placeholder`))}`
  )
  // La modification demande l'autorisation : la première option l'accorde.
  for (let i = 0; i < 360; i++) {
    if (
      await x.panneau<boolean>(
        `[...P.querySelectorAll('.agent-texte')].some((t) => t.querySelector('table'))`
      )
    )
      break
    if (await x.panneau<boolean>(`!!P.querySelector('.agent-option:enabled')`)) {
      await x.capture('lisibilite-demande')
      await x.cliquer('.agent-option')
    }
    await x.pause(500)
  }
  await x.repos()
  await x.pause(800)
  const releve = (): Promise<string> =>
    x.panneau<string>(`JSON.stringify({
      pied: P.querySelector('.agent-pied-reponse .agent-pied-infos')?.innerText,
      reflexions: [...P.querySelectorAll('.agent-reflexion')].map((r) => r.innerText),
      groupes: [...P.querySelectorAll('.agent-groupe > details > summary')].map((g) => g.innerText),
      echec: [...P.querySelectorAll('.agent-outil')].filter((o) => o.querySelector('.sortie-echec')).map((o) => [o.querySelector('summary').innerText, o.querySelector('details').open]),
      largeur: P.querySelector('.agent-texte')?.getBoundingClientRect().width
    })`)
  x.note(`fini : ${await releve()}`)
  await x.capture('lisibilite-fini')
  // Le réglage « Largeur limitée », allumé puis remis (dossier de données à part).
  const reglages = join(process.env['BERGER_DONNEES'] ?? '', 'reglages.json')
  const largeur = (): Promise<number> =>
    x.panneau<number>(`Math.round(P.querySelector('.agent-texte').getBoundingClientRect().width)`)
  const libre = await largeur()
  writeFileSync(reglages, JSON.stringify({ vueAgent: { largeurLimitee: true } }))
  await x.pause(1200)
  const limitee = await largeur()
  await x.capture('lisibilite-largeur-limitee')
  writeFileSync(reglages, '{}')
  await x.pause(1200)
  x.note(`largeur : libre ${libre}, limitée ${limitee}, remise ${await largeur()}`)
  await x.panneau(
    `(() => { const t = [...P.querySelectorAll('.agent-texte')].at(-1); t.dispatchEvent(new MouseEvent('mouseover', { bubbles: true })); return 1 })()`
  )
  await x.pause(300)
  x.note(
    `survol : ${await x.panneau(`P.querySelector('.agent-pied-reponse')?.classList.contains('survol')`)}`
  )
  await x.capture('lisibilite-pied')
  // Un deuxième tour, puis le fil remonté : le premier message s'épingle.
  // Image par image, de l'envoi à 4 s après : la place du pied à l'écran ne doit
  // que monter (le fil glisse vers le bas), et le pied ne doit pas partir.
  await x.panneau(`(() => {
    const places = []
    window.__places = places
    const fin = performance.now() + 4000
    const suivre = () => {
      const p = P.querySelector('.agent-pied-reponse')
      places.push(p ? Math.round(p.getBoundingClientRect().top) : null)
      if (performance.now() < fin) requestAnimationFrame(suivre)
    }
    requestAnimationFrame(suivre)
    return 1
  })()`)
  await x.ecrire('Réponds seulement OK')
  await x.pause(4300)
  const places = await x.panneau<(number | null)[]>(`window.__places`)
  const descentes = places.filter(
    (y, i) => i && y !== null && places[i - 1] !== null && y > places[i - 1]!
  )
  x.note(
    `pendant l'envoi : ${places.length} images, pied absent ${places.filter((y) => y === null).length}, descentes ${descentes.length} ; ${[...new Set(places)].join(' ')}`
  )
  await x.attendre(
    'deuxième réponse',
    `[...P.querySelectorAll('.agent-texte')].some((t) => t.innerText.trim() === 'OK')`,
    120_000
  )
  await x.repos()
  // Le pied du premier tour, au survol, au-dessus du message suivant.
  await x.panneau(
    `(() => { const p = P.querySelector('.agent-pied-reponse'); p.scrollIntoView({ block: 'center' }); p.dispatchEvent(new MouseEvent('mouseover', { bubbles: true })); return 1 })()`
  )
  await x.pause(400)
  await x.capture('lisibilite-pied-suivant')
  await x.panneau(
    `(() => { const f = P.querySelector('.agent-fil'); const m = P.querySelector('.agent-fil > .agent-moi'); f.scrollTop = m.offsetTop + m.offsetHeight + 30; return 1 })()`
  )
  await x.pause(500)
  x.note(
    `épinglé : ${await x.panneau(`JSON.stringify({ visible: !P.querySelector('.agent-epingle').hidden, texte: P.querySelector('.agent-epingle-texte')?.innerText })`)}`
  )
  await x.capture('lisibilite-epingle')
  const avant = await x.panneau<number>(`P.querySelector('.agent-fil').scrollTop`)
  await x.cliquer('.agent-epingle-barre .agent-icone', 1)
  await x.pause(900)
  x.note(
    `message suivant : ${avant} → ${await x.panneau(`P.querySelector('.agent-fil').scrollTop`)}`
  )
}

// Une vidéo déposée seule, au nom accentué comme macOS l'écrit (« e » puis
// l'accent), envoyée sans texte : une seule bulle, plus en attente une fois
// que Claude l'a prise.
async function videoSeule(x: Outils): Promise<void> {
  const chemin = join(x.dossier, 'Enregistrement de l’écran à 18.18.34.mov'.normalize('NFD'))
  writeFileSync(chemin, 'x')
  const r = await x.panneau<{ x: number; y: number }>(`(() => {
    const b = P.querySelector('.vue-agent').getBoundingClientRect()
    return { x: Math.round(b.x + b.width / 2), y: Math.round(b.y + b.height / 3) }
  })()`)
  await x.deposer('dragEnter', r.x, r.y, [chemin])
  await x.deposer('dragOver', r.x, r.y, [chemin])
  await x.deposer('drop', r.x, r.y, [chemin])
  await x.attendre('joint', `P.querySelector('.agent-joint')`, 10_000)
  await x.ecrire('')
  await x.attendre('réponse', `P.querySelector('.agent-texte')`, 120_000)
  await x.repos()
  await x.pause(1500)
  x.note(
    `bulles après la réponse : ${await x.panneau<string>(`JSON.stringify([...P.querySelectorAll('.agent-fil > .agent-moi')].map((n) => [n.innerText.trim(), n.classList.contains('en-attente')]))`)}`
  )
  await x.capture('video-seule')
}

// /compact résume la conversation : la vue le montre, puis repart.
async function compact(x: Outils): Promise<void> {
  await x.ecrire('Réponds seulement OK')
  await x.attendre('réponse', `P.querySelector('.agent-texte')`)
  await x.repos()
  await x.ecrire('/compact')
  await x.pause(1500)
  x.note(`pendant : ${JSON.stringify(await x.textes('.agent-travail'))}`)
  for (let i = 0; i < 12; i++) {
    await x.pause(5000)
    x.note(`fil ${i} : ${JSON.stringify(await x.textes('.agent-fil > *'))}`.slice(0, 600))
    x.note(
      `écran ${i} : ${JSON.stringify(
        x
          .ecran()
          .split('\n')
          .filter((l) => l.trim())
          .slice(-8)
          .join('\n')
      )}`
    )
    if (
      await x.panneau<boolean>(
        `!P.querySelector('.agent-moi.en-attente') && !P.querySelector('.vue-agent.au-travail')`
      )
    )
      break
  }
  await x.capture('compact')
  await x.ecrire('Réponds seulement ENCORE')
  await x.attendre('réponse après résumé', `P.querySelectorAll('.agent-texte').length >= 2`, 60_000)
  x.note(`fil final : ${JSON.stringify(await x.textes('.agent-fil > *'))}`.slice(0, 800))
}

async function diffs(x: Outils): Promise<void> {
  const l = Array.from({ length: 60 }, (_, i) => `export const valeur${i} = ${i} // numéro ${i}`)
  l[10] = 'export function saluer(nom: string): string {\n\treturn "Bonjour " + nom\n}'
  writeFileSync(join(x.dossier, 'grand.ts'), l.join('\n') + '\n')
  const accepter = async (n: number): Promise<void> => {
    for (let i = 0; i < 30; i++) {
      await x.pause(2000)
      if (
        await x.panneau<boolean>(
          `P.querySelectorAll('.agent-outil[data-diff] .agent-fin path').length >= ${n} && !P.querySelector('.agent-option')`
        )
      )
        return
      if (await x.panneau<boolean>(`!!P.querySelector('.agent-option:enabled')`)) {
        await x.capture(`70-demande-${n}`)
        await x.cliquer('.agent-option')
      }
    }
    throw new Error('modification pas faite')
  }
  await x.ecrire(
    'Lis grand.ts, puis avec un seul appel à Edit remplace dans grand.ts la ligne return "Bonjour " + nom par return "Bonsoir " + nom + "!". Puis réponds FINI.'
  )
  await accepter(1)
  await x.repos()
  // Les modifications sont repliées dans leur groupe : dépliées pour lire les diffs.
  await x.panneau(`P.querySelectorAll('.agent-fil details').forEach((d) => (d.open = true))`)
  x.note(`groupe : ${JSON.stringify(await x.textes('.agent-groupe > details > summary'))}`)
  x.note(`numéros : ${JSON.stringify(await x.textes('.agent-ligne .numero'))}`)
  x.note(`lignes : ${JSON.stringify(await x.textes('.agent-ligne .code'))}`)
  x.note(
    `mots : ${JSON.stringify(await x.textes('.agent-ligne mark'))} titre ${JSON.stringify(await x.textes('.agent-outil[data-diff] summary'))}`
  )
  await x.ecrire(
    'Crée avec Write le fichier long.ts de 40 lignes : export const a0 = 0 jusqu’à export const a39 = 39. Puis réponds FINI.'
  )
  await accepter(2)
  await x.repos()
  await x.panneau(`P.querySelectorAll('.agent-fil details').forEach((d) => (d.open = true))`)
  x.note(`groupes : ${JSON.stringify(await x.textes('.agent-groupe > details > summary'))}`)
  x.note(`reste : ${JSON.stringify(await x.textes('.agent-reste'))}`)
  await x.pause(800)
  await x.capture('71-diffs')
  await x.cliquer('.agent-reste')
  x.note(`montrées : ${await x.panneau(`P.querySelectorAll('.agent-ligne:not([hidden])').length`)}`)
  await x.panneau(`P.querySelector('.agent-diff').scrollIntoView({ block: 'center' })`)
  await x.pause(800)
  await x.capture('72-diff')
  await x.cliquer('.agent-ligne.plus')
  await x.pause(1500)
  await x.capture('73-ligne')
}

// Un vrai dépôt de fichiers (comme du Finder) sur la vue : PNG, WebP et texte.
// Rien n'est envoyé.
async function depots(x: Outils): Promise<void> {
  const chemins: string[] = []
  for (const type of ['png', 'webp']) {
    const octets = await x.panneau<string>(`(() => {
      const c = document.createElement('canvas')
      c.width = 320
      c.height = 200
      const g = c.getContext('2d')
      g.fillStyle = '${type === 'png' ? '#d33' : '#37c'}'
      g.fillRect(0, 0, 320, 200)
      g.fillStyle = '#fff'
      g.fillRect(40, 40, 120, 80)
      return c.toDataURL('image/${type}').split(',')[1]
    })()`)
    const chemin = join(x.dossier, `été ${type}.${type}`)
    writeFileSync(chemin, Buffer.from(octets, 'base64'))
    chemins.push(chemin)
  }
  const texte = join(x.dossier, 'notes.txt')
  writeFileSync(texte, 'x')
  chemins.push(texte)
  const r = await x.panneau<{ x: number; y: number }>(`(() => {
    const b = P.querySelector('.vue-agent').getBoundingClientRect()
    return { x: Math.round(b.x + b.width / 2), y: Math.round(b.y + b.height / 3) }
  })()`)
  await x.deposer('dragEnter', r.x, r.y, chemins)
  await x.deposer('dragOver', r.x, r.y, chemins)
  await x.pause(400)
  await x.capture('50-survol')
  await x.deposer('drop', r.x, r.y, chemins)
  await x.attendre('vignettes', `P.querySelectorAll('.agent-joint img').length === 2`, 10_000)
  await x.pause(400)
  x.note(`joints : ${JSON.stringify(await x.textes('.agent-joint'))}`)
  await x.capture('51-vignettes')
  await x.cliquer('.agent-joint button')
  x.note(`un retiré : ${JSON.stringify(await x.textes('.agent-joint'))}`)
}

// Une image « été b.png » et un fichier déposés sur la vue, un retiré, puis
// l'image envoyée : Claude doit l'avoir reçue.
async function fichiers(x: Outils): Promise<void> {
  // Une image de 16 × 16 pixels rouges, dessinée par la page elle-même.
  const octets = await x.panneau<string>(`(() => {
    const c = document.createElement('canvas')
    c.width = c.height = 16
    const g = c.getContext('2d')
    g.fillStyle = '#f00'
    g.fillRect(0, 0, 16, 16)
    return c.toDataURL('image/png').split(',')[1]
  })()`)
  const image = join(x.dossier, 'été b.png')
  writeFileSync(image, Buffer.from(octets, 'base64'))
  await x.panneau(`(() => {
    const dt = new DataTransfer()
    dt.setData('application/x-berger-chemins', ${JSON.stringify(JSON.stringify([image, join(x.dossier, 'b.txt')]))})
    P.querySelector('.vue-agent').dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }))
  })()`)
  await x.attendre('vignette', `P.querySelector('.agent-joint img')`, 10_000)
  x.note(`joints : ${JSON.stringify(await x.textes('.agent-joint'))}`)
  await x.capture('10-joints')
  await x.cliquer('.agent-joint button', 1)
  x.note(`joints gardés : ${JSON.stringify(await x.textes('.agent-joint'))}`)
  const avant = (await x.textes('.agent-fil > *')).length
  await x.ecrire('Quelle est la couleur de cette image ? Un seul mot.')
  await x.attendre(
    'réponse sur l’image',
    `P.querySelectorAll('.agent-fil > *').length > ${avant} && [...P.querySelectorAll('.agent-texte')].some((e) => /rouge/i.test(e.innerText))`,
    90_000
  )
  await x.repos()
  x.note(`éléments : ${JSON.stringify(await x.textes('.agent-fil > *'))}`)
  await x.capture('11-image-recue')
}

// Pendant que Claude enchaîne des outils, un message avec image puis un en
// texte seul : Claude prendrait le texte tout de suite et l'image à la fin.
// Berger retient le second : ils arrivent dans l'ordre tapé.
async function imageFile(x: Outils): Promise<void> {
  for (let i = 1; i <= 6; i++) writeFileSync(join(x.dossier, `f${i}.txt`), `${i}\n`)
  const octets = await x.panneau<string>(`(() => {
    const c = document.createElement('canvas')
    c.width = c.height = 16
    const g = c.getContext('2d')
    g.fillStyle = '#00f'
    g.fillRect(0, 0, 16, 16)
    return c.toDataURL('image/png').split(',')[1]
  })()`)
  const image = join(x.dossier, 'bleu.png')
  writeFileSync(image, Buffer.from(octets, 'base64'))
  await x.ecrire(
    'Avec l’outil Read, lis f1.txt, f2.txt, f3.txt, f4.txt, f5.txt puis f6.txt, un appel à la fois, puis réponds seulement FINI.'
  )
  await x.attendre('au travail', `P.querySelector('.vue-agent.au-travail')`)
  await x.panneau(`(() => {
    const dt = new DataTransfer()
    dt.setData('application/x-berger-chemins', ${JSON.stringify(JSON.stringify([image]))})
    P.querySelector('.vue-agent').dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }))
  })()`)
  await x.attendre('vignette', `P.querySelector('.agent-joint img')`, 10_000)
  await x.ecrire('Quelle est la couleur de cette image ? Un seul mot.')
  await x.pause(500)
  await x.ecrire('Réponds seulement TEXTE')
  await x.attendre(
    'tout reçu',
    `!P.querySelector('.agent-moi.en-attente') && !P.querySelector('.vue-agent.au-travail') && P.querySelectorAll('.agent-moi').length >= 3`,
    150_000
  )
  await x.repos()
  x.note(`messages : ${JSON.stringify(await x.textes('.agent-moi'))}`)
}

// Les jauges après un message ; puis le fichier d'état de cette session (lui
// seul) est vieilli, rougi, abîmé.
async function jauges(x: Outils): Promise<void> {
  await x.ecrire('Réponds seulement OK')
  await x.attendre('réponse', `P.querySelector('.agent-texte')`)
  await x.repos()
  await x.attendre('jauges', `P.querySelectorAll('.agent-jauge').length >= 2`, 20_000)
  const lire = async (quoi: string): Promise<void> =>
    x.note(
      `jauges ${quoi} : ${JSON.stringify(await x.panneau(`[...P.querySelectorAll('.agent-jauge')].map((e) => [e.innerText, e.title, e.className])`))}`
    )
  await lire('réelles')
  x.note(
    `jauges trait du seuil : ${JSON.stringify(await x.panneau(`[...P.querySelectorAll('.agent-barre .seuil')].map((e) => e.style.left)`))}`
  )
  await x.capture('30-jauges')
  const racine = join(homedir(), '.cache', 'berger', 'etat')
  const fichier = readdirSync(racine)
    .filter((n) => n.endsWith('.json'))
    .map((n) => join(racine, n))
    .find((f) => readFileSync(f, 'utf8').includes(x.dossier))
  if (!fichier) throw new Error('fichier d’état de la session introuvable')
  const brut = JSON.parse(readFileSync(fichier, 'utf8'))
  // Depuis 2.1.336, la jauge se calcule sur les jetons et la taille du contexte.
  const taille = brut.context_window?.context_window_size ?? 1_000_000
  brut.context_window = {
    ...brut.context_window,
    context_window_size: taille,
    total_input_tokens: Math.round(taille * 0.72),
    used_percentage: 72
  }
  writeFileSync(fichier, JSON.stringify(brut))
  const avant = Date.now() / 1000 - 12 * 60
  utimesSync(fichier, avant, avant)
  await x.pause(2500)
  await lire('vieilles')
  await x.capture('31-vieilles')
  writeFileSync(fichier, '{"abîmé')
  await x.pause(2500)
  await lire('abîmées')
}

// Un message d'information de Claude Code (ici, une commande inconnue) : une note.
async function infos(x: Outils): Promise<void> {
  await x.ecrire('/bergerinconnue')
  await x.attendre(
    'note d’information',
    `[...P.querySelectorAll('.agent-note')].some((n) => n.textContent.includes('bergerinconnue'))`,
    20_000
  )
  x.note(`infos : ${JSON.stringify(await x.textes('.agent-note'))}`)
  await x.capture('infos')
}

// Une commande en arrière-plan : sa ligne, sa sortie relue en direct, son arrêt
// par le bouton, le retour.
async function fonds(x: Outils): Promise<void> {
  await x.ecrire(
    'Lance avec Bash, en arrière-plan (run_in_background), la commande « for i in $(seq 1 120); do echo ligne $i; sleep 1; done », avec la description « Compte jusqu’à 120 », puis réponds LANCÉ sans attendre sa fin.'
  )
  for (let i = 0; i < 2; i++) {
    await x.attendre(
      'commande ou autorisation',
      `P.querySelector('.agent-option') || P.querySelector('.agent-fond')`,
      90_000
    )
    if (!(await x.panneau<boolean>(`!!P.querySelector('.agent-option')`))) break
    await x.cliquer('.agent-option')
    await x.pause(3000)
  }
  await x.attendre('commande en arrière-plan', `P.querySelector('.agent-fond')`)
  await x.cliquer('.agent-fonds summary')
  await x.pause(500)
  x.note(`liste : ${JSON.stringify(await x.textes('.agent-fonds summary, .agent-fond'))}`)
  await x.capture('45-fonds')
  await x.cliquer('.agent-fond')
  await x.attendre(
    'sortie',
    `/ligne \\d/.test(P.querySelector('.agent-fond-sortie')?.textContent ?? '')`
  )
  await x.capture('46-sortie')
  // Arrêtée : la sortie reste ouverte ; sa ligne, elle, s'en va.
  await x.cliquer('.agent-fond-tete .arreter-fond')
  await x.attendre('commande arrêtée', `P.querySelector('.agent-fonds')?.hidden`, 20_000)
  x.note(`fin : ${JSON.stringify(await x.textes('.agent-fond-tete, .agent-fond-sortie'))}`)
  await x.capture('47-finie')
  await x.cliquer('.agent-fond-tete button')
  await x.attendre('retour', `!P.querySelector('.en-fond')`)
  await x.repos()
}

// Un sous-agent court : sa ligne, sa conversation en lecture seule, le retour.
async function sousAgents(x: Outils): Promise<void> {
  await x.ecrire(
    'Lance un seul sous-agent (outil Agent, type general-purpose) avec la consigne « Lance avec Bash la commande sleep 8 puis réponds OK », puis réponds FINI.'
  )
  for (let i = 0; i < 2; i++) {
    await x.attendre(
      'sous-agent ou autorisation',
      `P.querySelector('.agent-option') || P.querySelector('.agent-sous-agent')`,
      90_000
    )
    if (!(await x.panneau<boolean>(`!!P.querySelector('.agent-option')`))) break
    await x.cliquer('.agent-option')
    await x.pause(5000)
  }
  await x.attendre('sous-agent', `P.querySelector('.agent-sous-agent')`)
  await x.cliquer('.agent-sous-agents summary')
  await x.pause(500)
  x.note(`liste : ${JSON.stringify(await x.textes('.agent-sous-agent'))}`)
  await x.capture('40-liste')
  await x.cliquer('.agent-sous-agent')
  // Elle reste ouverte quand il finit ; sa ligne, elle, s'en va.
  await x.attendre('sous-agent fini', `P.querySelector('.agent-sous-agents')?.hidden`, 90_000)
  await x.attendre(
    'conversation du sous-agent',
    `P.querySelector('.agent-sous-ecran .agent-texte')`
  )
  x.note(`conversation : ${JSON.stringify(await x.textes('.agent-sous-ecran .agent-fil > *'))}`)
  await x.capture('41-conversation')
  await x.cliquer('.agent-sous-tete button')
  await x.attendre('retour', `!P.querySelector('.en-sous-agent')`)
  await x.repos()
  await x.capture('42-retour')
}

// Les réglages, écrits dans le dossier de données à part : polices de la vue agent à
// chaud, puis la page des réglages (sans « Vue par défaut »).
async function reglages(x: Outils, donnees: string): Promise<void> {
  writeFileSync(
    join(donnees, 'reglages.json'),
    JSON.stringify({
      vueAgent: {
        vueParDefaut: 'agent',
        taille: 18,
        interligne: 1.8,
        policeCode: 'Menlo',
        tailleCode: 16
      }
    })
  )
  await x.pause(1200)
  await x.ecrire('Réponds exactement : Bonjour avec `du code`')
  await x.attendre('réponse', `P.querySelector('.agent-texte')`)
  await x.repos()
  x.note(
    `style : ${await x.panneau(`(() => { const c = (s) => { const e = P.querySelector(s); const g = e && getComputedStyle(e); return g ? [g.fontSize, g.lineHeight, g.fontFamily] : null }; return JSON.stringify([c('.agent-texte'), c('.agent-texte code')]) })()`)}`
  )
  await x.capture('50-police')
  x.ouvrirReglages()
  await x.pause(1500)
  await x.capture('51-rubrique')
}

// Un outil à trois instants (début, en cours, fini), une modification, puis le
// réglage coupé. La fenêtre peut être en arrière-plan : on lui fait croire
// qu'elle est devant (seul le terminal de test est affiché).
async function animations(x: Outils, donnees: string): Promise<void> {
  const devant = (quoi: 'focus' | 'blur'): Promise<unknown> =>
    x.panneau(`window.dispatchEvent(new Event('${quoi}'))`)
  const lire = async (quoi: string): Promise<void> =>
    x.note(
      `animations ${quoi} : ${await x.panneau(`JSON.stringify({ classe: P.querySelector('.vue-agent').className, ligne: P.querySelector('.agent-travail').classList.contains('fermee') ? null : P.querySelector('.agent-travail').innerText, bord: getComputedStyle(P.querySelector('.agent-saisie')).borderColor, jeu: [...new Set(P.getAnimations({ subtree: true }).map((a) => (a.animationName ?? a.transitionProperty) + ':' + a.playState))] })`)}`
    )
  await devant('focus')
  await x.ecrire('Lance avec Bash la commande exacte : sleep 8 && touch fin.txt')
  await x.attendre('au travail', `P.querySelector('.vue-agent.au-travail')`)
  await lire('début du tour')
  await x.capture('60-reflechit')
  await x.attendre('autorisation', `P.querySelector('.agent-option')`)
  await lire('carte')
  await x.capture('61-carte')
  await x.cliquer('.agent-option')
  await x.attendre(
    'outil en cours',
    `P.querySelector('.au-travail .en-cours') && !P.querySelector('.agent-option')`
  )
  await devant('focus')
  await lire('outil au début')
  await x.capture('62-outil-debut')
  await x.pause(3000)
  await lire('outil en cours')
  await x.capture('63-outil-en-cours')
  await devant('blur')
  await lire('en arrière-plan')
  await devant('focus')
  await x.attendre('outil fini', `P.querySelector('.vient-de-finir')`, 30_000)
  await lire('outil fini')
  await x.capture('64-outil-fini')
  await x.repos()
  await x.pause(600)
  await lire('au repos')
  await x.ecrire('Écris avec Write le fichier a.txt avec trois lignes : un, deux, trois')
  await x.attendre('modification autorisée', `P.querySelector('.agent-option')`)
  await x.cliquer('.agent-option')
  await x.attendre('modification', `P.querySelector('.agent-diff')`)
  await x.repos()
  await x.capture('65-modification')
  writeFileSync(join(donnees, 'reglages.json'), '{ "vueAgent": { "animations": false } }')
  await x.pause(1200)
  await x.ecrire('Compte de 1 à 60 en toutes lettres')
  await x.attendre('au travail', `P.querySelector('.vue-agent.au-travail')`)
  await x.pause(500)
  await lire('coupées')
  await x.capture('66-coupees')
  await x.repos()
}

// La conversation du panneau d'agent de test : celle écrite dans ses props.
const sessionAuPremierPlan = (x: Outils): Promise<string | null> => x.session()

// Avec BERGER_VERSION_CLAUDE=99.0.0 : la pastille de mise à jour se montre ; un
// clic, puis `/restart` tapé, relancent Claude Code dans le terminal de test
// sans perdre la conversation (ni écran de départ, ni « session introuvable »).
async function relance(x: Outils): Promise<void> {
  await x.ecrire('Réponds seulement OK, sans outil.')
  await x.attendre('réponse', `P.querySelector('.agent-texte')`)
  await x.repos()
  await x.attendre('pastille', `P.querySelector('.agent-maj')`, 15_000)
  const texte = (await x.textes('.agent-maj'))[0]
  x.note(`pastille : ${texte}`)
  if (process.env['BERGER_VERSION_CLAUDE'] === '99.0.0' && texte !== 'Mise à jour 99.0.0')
    throw new Error(`pastille inattendue : ${texte}`)
  await x.capture('60-pastille')
  const fil = (): Promise<number> => x.panneau(`P.querySelectorAll('.agent-fil > *').length`)
  for (const [nom, faire] of [
    ['pastille', () => x.cliquer('.agent-maj')],
    ['/restart', () => x.ecrire('/restart')]
  ] as const) {
    const avant = await fil()
    const id = await sessionAuPremierPlan(x)
    x.note(`${nom} : avant, ${avant} éléments, session ${id}`)
    await faire()
    await x.attendre('relance commencée', `P.querySelector('.vue-agent.relance')`, 5000)
    // Pendant : ni écran de départ ni « session introuvable ».
    let vus = 0
    for (const fin = Date.now() + 60_000; Date.now() < fin; await x.pause(250)) {
      const etat = await x.panneau<{ relance: boolean; depart: boolean; perdue: boolean }>(
        `({ relance: !!P.querySelector('.vue-agent.relance'), depart: !!P.querySelector('.agent-depart'), perdue: [...P.querySelectorAll('.agent-note')].some((n) => n.textContent.includes('introuvable')) })`
      )
      if (etat.depart || etat.perdue) {
        await x.capture(`pas-vu-relance-propre`)
        throw new Error(`pendant la relance : ${JSON.stringify(etat)}`)
      }
      if (vus++ === 8) await x.capture(`61-pendant-${nom.replace('/', '')}`)
      if (!etat.relance) break
    }
    await x.attendre('relance finie', `!P.querySelector('.vue-agent.relance')`, 1000)
    await x.attendre(
      'Claude Code revenu',
      `P.querySelector('.programme')?.textContent === 'Claude Code'`,
      10_000
    )
    await x.pause(1500)
    const apres = await fil()
    const erreurs = await x.textes('.agent-note.erreur')
    x.note(
      `${nom} : après, ${apres} éléments, session ${await sessionAuPremierPlan(x)}, erreurs ${JSON.stringify(erreurs)}`
    )
    if (erreurs.length) throw new Error(`erreur : ${erreurs.join(' | ')}`)
    if (apres < avant) throw new Error(`fil raccourci : ${avant} → ${apres}`)
    await x.capture(`62-apres-${nom.replace('/', '')}`)
  }
}

// `/resume` : deux conversations dans le dossier de test (la seconde après
// `/clear`), puis la première reprise depuis l'écran de la vue ; la vue la
// montre et la session au premier plan est bien elle.
async function reprise(x: Outils): Promise<void> {
  await x.ecrire('Réponds seulement PREMIÈRE, sans outil.')
  await x.attendre('réponse 1', `P.querySelector('.agent-texte')`)
  await x.repos()
  const premiere = await sessionAuPremierPlan(x)
  await x.ecrire('/clear')
  await x.attendre('vidée', `!P.querySelector('.agent-texte')`, 20_000)
  await x.pause(1500)
  await x.ecrire('Réponds seulement SECONDE, sans outil.')
  await x.attendre('réponse 2', `P.querySelector('.agent-texte')`)
  await x.repos()
  const seconde = await sessionAuPremierPlan(x)
  x.note(`sessions : ${premiere} puis ${seconde}`)
  if (!premiere || premiere === seconde) throw new Error('pas de seconde session')
  await x.ecrire('/resume')
  await x.attendre('liste', `P.querySelector('.agent-ecran.reprise .agent-conversation')`, 10_000)
  const lignes = await x.textes('.agent-conversation')
  x.note(`liste : ${JSON.stringify(lignes)}`)
  await x.capture('80-reprise')
  // Un filtre sans réponse, puis la liste revient.
  const filtrer = (t: string): Promise<void> =>
    x.panneau(`(() => { const c = P.querySelector('.agent-ecran-champ'); c.value = ${JSON.stringify(t)};
      c.dispatchEvent(new Event('input', { bubbles: true })) })()`)
  await filtrer('zzzz introuvable')
  await x.attendre('aucune', `P.querySelector('.agent-ecran-vide')`, 3000)
  await filtrer('')
  await x.cliquer('.agent-conversation')
  await x.attendre('écran fermé', `!P.querySelector('.agent-ecran')`, 15_000)
  await x.attendre(
    'première conversation',
    `[...P.querySelectorAll('.agent-texte')].some((e) => e.textContent.includes('PREMIÈRE'))`,
    20_000
  )
  const apres = await sessionAuPremierPlan(x)
  const textes = await x.textes('.agent-texte')
  x.note(`après : session ${apres}, textes ${JSON.stringify(textes)}`)
  if (apres !== premiere) throw new Error(`session ${apres} au lieu de ${premiere}`)
  if (textes.some((t) => t.includes('SECONDE'))) throw new Error('la seconde est encore montrée')
  await x.capture('81-reprise-faite')
  const erreurs = await x.textes('.agent-note.erreur')
  if (erreurs.length) throw new Error(`erreur : ${erreurs.join(' | ')}`)
}

// `/permissions` : une règle ajoutée puis retirée dans `.claude/settings.local.json`
// du dossier de test (le reste du fichier gardé), Échap qui ferme sans couper
// Claude, et un fichier mal formé signalé sans être réécrit. Rien n'est demandé à Claude.
async function permissions(x: Outils): Promise<void> {
  const local = join(x.dossier, '.claude', 'settings.local.json')
  const projet = join(x.dossier, '.claude', 'settings.json')
  writeFileSync(local, '{\n  "model": "haiku"\n}\n')
  await x.ecrire('/permissions')
  await x.attendre(
    'écran',
    `P.querySelector('.agent-ecran.permissions .agent-ecran-onglet')`,
    10_000
  )
  await x.capture('82-permissions')
  const regle = 'Bash(berger-essai *)'
  await x.panneau(`(() => { const c = P.querySelector('.agent-ecran-ajout .agent-ecran-champ');
    c.value = ${JSON.stringify(regle)}; P.querySelector('.agent-ecran-ajout').requestSubmit() })()`)
  await x.attendre(
    'règle ajoutée',
    `[...P.querySelectorAll('.agent-regle-texte')].some((e) => e.textContent === ${JSON.stringify(regle)})`,
    5000
  )
  const ecrit = JSON.parse(readFileSync(local, 'utf8'))
  x.note(`fichier : ${JSON.stringify(ecrit)}`)
  if (ecrit.model !== 'haiku' || ecrit.permissions?.allow?.[0] !== regle)
    throw new Error('fichier mal réécrit')
  await x.capture('83-regle-ajoutee')
  // L'onglet « Refusées » est vide de cette règle.
  await x.cliquer('.agent-ecran-onglet', 2)
  await x.pause(300)
  if ((await x.textes('.agent-regle-texte')).includes(regle)) throw new Error('mauvais onglet')
  await x.cliquer('.agent-ecran-onglet', 0)
  await x.pause(300)
  const i = (await x.textes('.agent-regle-texte')).indexOf(regle)
  await x.cliquer('.agent-regle .agent-icone', i)
  await x.attendre(
    'règle retirée',
    `![...P.querySelectorAll('.agent-regle-texte')].some((e) => e.textContent === ${JSON.stringify(regle)})`,
    5000
  )
  const reste = JSON.parse(readFileSync(local, 'utf8'))
  x.note(`fichier après retrait : ${JSON.stringify(reste)}`)
  if (reste.model !== 'haiku' || reste.permissions?.allow) throw new Error('retrait mal écrit')
  // Mal formé : signalé, jamais réécrit.
  writeFileSync(projet, '{ oups')
  await x.panneau(`P.querySelector('.agent-ecran .agent-sous-tete button').click()`)
  await x.ecrire('/permissions')
  await x.attendre('mal formé', `P.querySelector('.agent-ecran-vide.erreur')`, 5000)
  await x.panneau(`(() => { P.querySelector('.agent-ecran-ajout .agent-ecran-champ').value = 'WebFetch';
    P.querySelector('.agent-ecran-ajout select').value = 'projet';
    P.querySelector('.agent-ecran-ajout').requestSubmit() })()`)
  await x.attendre('refus', `P.querySelector('.agent-ecran-message.erreur')`, 5000)
  x.note(`refus : ${JSON.stringify(await x.textes('.agent-ecran-message'))}`)
  if (readFileSync(projet, 'utf8') !== '{ oups') throw new Error('fichier mal formé réécrit')
  await x.capture('84-mal-forme')
  // Échap ferme l'écran sans toucher à Claude.
  await x.panneau(`P.querySelector('.agent-ecran-champ').dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))`)
  await x.attendre('écran fermé', `!P.querySelector('.agent-ecran')`, 3000)
  await x.pause(800)
  x.note(`état après Échap : ${await x.etatColonne()}`)
}

// Une attente du scénario qui n'est pas tenue : capture, puis arrêt.
async function verifier(x: Outils, quoi: string, ok: boolean, detail = ''): Promise<void> {
  if (ok) return x.note(`vérifié : ${quoi}${detail ? ` (${detail})` : ''}`)
  await x.capture(`rate-${quoi.replace(/[^a-z0-9]+/gi, '-')}`)
  throw new Error(`RATÉ : ${quoi}${detail ? ` (${detail})` : ''}`)
}

// Survole la ligne de l'outil en cours : ses boutons se montrent.
async function survolerOutil(x: Outils): Promise<void> {
  const r = await x.panneau<{ x: number; y: number } | null>(`(() => {
    const s = P.querySelector('.agent-outil.en-cours > details > summary')
    if (!s) return null
    const b = s.getBoundingClientRect()
    return { x: Math.round(b.left + b.width / 2), y: Math.round(b.top + b.height / 2) }
  })()`)
  if (r) x.souris('mouseMove', r.x, r.y)
  await x.pause(300)
}

// Texte au fil de l'eau : au moins deux étapes du texte en cours avant le bloc du journal,
// qui reprend le même nœud ; à la fin, un seul bloc de cette réponse dans le fil.
async function direct(x: Outils): Promise<void> {
  await x.panneau(`(() => {
    const vus = (window.__direct = [])
    const debut = performance.now()
    const pas = () => {
      const t = [...P.querySelectorAll('.agent-fil > .agent-texte')].at(-1)
      const ici = t && t.textContent.includes('MOUTON-')
      if (ici && !t.dataset.id && !t.dataset.essai) t.dataset.essai = '1'
      if (ici) vus.push((t.dataset.id ? 'j' : 'd') + t.textContent.length)
      if (performance.now() - debut < 120000) requestAnimationFrame(pas)
    }
    requestAnimationFrame(pas)
  })()`)
  await x.ecrire(
    'Sans aucun outil, écris vingt lignes numérotées, chacune de la forme « MOUTON-N : » suivie d’une phrase de douze mots sur les moutons. Rien d’autre.'
  )
  await x.attendre(
    'texte en direct',
    `[...P.querySelectorAll('.agent-fil > .agent-texte:not([data-id])')].some((t) => t.textContent.includes('MOUTON-'))`,
    60_000
  )
  await x.pause(400)
  await x.capture('direct-en-cours')
  await x.repos()
  await x.pause(3500)
  await x.capture('direct-fini')
  const vus = JSON.parse(await x.panneau<string>(`JSON.stringify(window.__direct)`)) as string[]
  const enDirect = [...new Set(vus.filter((v) => v.startsWith('d')))]
  const premierJournal = vus.findIndex((v) => v.startsWith('j'))
  x.note(`étapes en direct : ${enDirect.length} (${enDirect.slice(0, 8).join(' ')} …)`)
  await verifier(
    x,
    'au moins deux étapes en direct avant le journal',
    enDirect.length >= 2 && vus.findIndex((v) => v.startsWith('d')) < premierJournal,
    `${enDirect.length} étapes, journal à l’image ${premierJournal}`
  )
  const blocs = await x.panneau<{ n: number; repris: boolean; reste: number }>(`(() => {
    const l = [...P.querySelectorAll('.agent-fil .agent-texte')].filter((t) => t.textContent.includes('MOUTON-'))
    return { n: l.length, repris: l[0]?.dataset.essai === '1' && !!l[0]?.dataset.id, reste: P.querySelectorAll('.agent-fil > .agent-texte:not([data-id])').length }
  })()`)
  await verifier(
    x,
    'un seul bloc de la réponse, celui du direct repris par le journal',
    blocs.n === 1 && blocs.repris && blocs.reste === 0,
    JSON.stringify(blocs)
  )
}

// Une commande qui bloque passe en arrière-plan : par le bouton de sa ligne, puis par ⌃B.
// (`sleep 30` seul est refusé par le Bash de Claude Code, qui propose Monitor.)
async function arrierePlan(x: Outils): Promise<void> {
  for (const n of [1, 2]) {
    const debut = Date.now()
    await x.ecrire(
      `Lance avec Bash la commande exacte « perl -e 'sleep 30' ; echo FIN-${n} », au premier plan (sans run_in_background), puis réponds seulement FINI-${n}.`
    )
    for (let i = 0; i < 2; i++) {
      await x.attendre(
        'commande ou autorisation',
        `P.querySelector('.agent-option') || P.querySelector('.agent-outil.en-cours')`,
        90_000
      )
      if (!(await x.panneau<boolean>(`!!P.querySelector('.agent-option')`))) break
      await x.cliquer('.agent-option')
      await x.pause(1000)
    }
    await x.attendre(
      'temps écoulé de la commande',
      `P.querySelector('.agent-outil.en-cours .agent-ecoule')`,
      20_000
    )
    await x.attendre(
      'bouton Mettre en arrière-plan',
      `P.querySelector('.agent-outil.en-cours .agent-arriere-plan')`,
      10_000
    )
    await survolerOutil(x)
    x.note(`ligne : ${JSON.stringify(await x.textes('.agent-outil.en-cours > details > summary'))}`)
    await x.capture(`arriere-plan-${n}-avant`)
    if (n === 1) await x.cliquer('.agent-outil.en-cours .agent-arriere-plan')
    else {
      await x.panneau(`P.querySelector('.vue-agent textarea').focus()`)
      x.touche('B', ['control'])
    }
    await x.attendre(
      `réponse FINI-${n}`,
      `[...P.querySelectorAll('.agent-texte')].some((t) => t.textContent.includes('FINI-${n}'))`,
      40_000
    )
    await x.repos()
    const duree = Date.now() - debut
    await x.pause(1500)
    const fonds = await x.textes('.agent-fonds summary, .agent-fond')
    x.note(`commandes en arrière-plan : ${JSON.stringify(fonds)}`)
    await x.capture(`arriere-plan-${n}-apres`)
    await verifier(
      x,
      `tour fini avant la commande (${n === 1 ? 'bouton' : '⌃B'})`,
      duree < 30_000 + 15_000 &&
        (await x.panneau<boolean>(
          `[...P.querySelectorAll('.agent-fond')].some((f) => f.textContent.includes('FIN-${n}'))`
        )),
      `${Math.round(duree / 1000)} s depuis l’envoi`
    )
  }
}

// Une image jointe part comme image : Claude dit sa couleur sans outil.
async function imageDirecte(x: Outils): Promise<void> {
  const octets = await x.panneau<string>(`(() => {
    const c = document.createElement('canvas')
    c.width = c.height = 32
    const g = c.getContext('2d')
    g.fillStyle = '#e00000'
    g.fillRect(0, 0, 32, 32)
    return c.toDataURL('image/png').split(',')[1]
  })()`)
  const image = join(x.dossier, 'carre.png')
  writeFileSync(image, Buffer.from(octets, 'base64'))
  await x.panneau(`(() => {
    const dt = new DataTransfer()
    dt.setData('application/x-berger-chemins', ${JSON.stringify(JSON.stringify([image]))})
    P.querySelector('.vue-agent').dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }))
  })()`)
  await x.attendre('vignette', `P.querySelector('.agent-joint img')`, 10_000)
  const outilsAvant = await x.panneau<number>(`P.querySelectorAll('.agent-outil').length`)
  await x.ecrire(
    'Sans utiliser aucun outil (ne lis pas le fichier), de quelle couleur est l’image jointe ? Réponds en un seul mot.'
  )
  await x.attendre('réponse', `!P.querySelector('.agent-moi.en-attente')`, 60_000)
  await x.repos()
  await x.pause(1000)
  await x.capture('image-directe')
  const reponse = (await x.textes('.agent-texte')).at(-1) ?? ''
  const outils =
    (await x.panneau<number>(`P.querySelectorAll('.agent-outil').length`)) - outilsAvant
  x.note(`réponse : ${JSON.stringify(reponse)}, outils utilisés : ${outils}`)
  x.note(`message : ${JSON.stringify((await x.textes('.agent-moi')).at(-1))}`)
  await verifier(x, 'couleur vue sans outil', /rouge|red/i.test(reponse) && outils === 0, reponse)
}

// Une règle `deny` refuse un outil sans rien demander : la ligne le dit.
async function refus(x: Outils): Promise<void> {
  const reglages = join(x.dossier, '.claude', 'settings.local.json')
  mkdirSync(join(x.dossier, '.claude'), { recursive: true })
  writeFileSync(reglages, JSON.stringify({ permissions: { deny: ['Bash(touch:*)'] } }, null, 2))
  await x.pause(2500)
  try {
    await x.ecrire(
      'Lance avec Bash la commande exacte « touch refuse.txt », une seule fois, sans autre essai, puis réponds seulement FINI.'
    )
    await x.attendre(
      'refus ou autorisation',
      `P.querySelector('.agent-refus') || P.querySelector('.agent-option')`,
      90_000
    )
    if (await x.panneau<boolean>(`!!P.querySelector('.agent-option')`)) {
      await x.cliquerTexte('.agent-option', 'Non')
      await verifier(x, 'refus automatique', false, 'une autorisation a été demandée')
    }
    await x.repos()
    await x.pause(1000)
    const r = await x.panneau<{ titre: string; raison: string; ligne: string }>(`(() => {
      const b = P.querySelector('.agent-refus')
      const o = b.closest('.agent-outil')
      o.querySelector('details').open = true
      return { titre: b.title, raison: o.querySelector('.agent-refus-raison')?.textContent ?? '', ligne: o.querySelector('summary').innerText }
    })()`)
    x.note(`refus : ${JSON.stringify(r)}`)
    await x.pause(300)
    await x.capture('refus')
    await verifier(x, 'bandeau « Refusé automatiquement »', /Refusé automatiquement/.test(r.ligne))
  } finally {
    writeFileSync(reglages, JSON.stringify({}, null, 2))
  }
}

// Les outils d'artifacts sont là dans un panneau d'agent (commit 27f8500).
async function outilsArtefacts(x: Outils): Promise<void> {
  await x.ecrire(
    'Sans utiliser d’outil, liste seulement les noms exacts des outils à ta disposition (y compris différés) dont le nom contient « artifacts », un par ligne.'
  )
  await x.attendre('réponse', `!P.querySelector('.agent-moi.en-attente')`, 60_000)
  await x.repos()
  const t = (await x.textes('.agent-texte')).at(-1) ?? ''
  x.note(`outils : ${JSON.stringify(t)}`)
  await verifier(x, 'publish_files présent', t.includes('mcp__claude-artifacts__publish_files'))
}

// Un sous-agent un peu long : son dernier résumé (donné en direct) sous son nom.
async function resumeSousAgent(x: Outils): Promise<void> {
  await x.regler('mode', 'auto')
  await x.ecrire(
    "Lance un seul sous-agent (outil Agent, type general-purpose) avec la consigne « Avec Bash, lance l'une après l'autre les commandes perl -e 'sleep 20' ; echo un, puis perl -e 'sleep 20' ; echo deux, puis perl -e 'sleep 20' ; echo trois, puis réponds OK », puis réponds FINI."
  )
  await x.attendre('sous-agent', `P.querySelector('.agent-sous-agent')`, 90_000)
  await x.cliquer('.agent-sous-agents summary')
  await x.attendre('résumé du sous-agent', `P.querySelector('.agent-sous-resume')`, 90_000)
  x.note(`liste : ${JSON.stringify(await x.textes('.agent-sous-agent'))}`)
  await x.capture('resume-sous-agent')
  await x.attendre('tour fini', `!P.querySelector('.vue-agent.au-travail')`, 180_000)
  await x.regler('mode', 'default')
}

// Retour en arrière : Claude crée un fichier puis le modifie, en deux messages. Retour au
// second avec « code et conversation » (fichier revenu, conversation coupée avant lui,
// message dans le champ) ; renvoyé, puis « code » seul (double Échap) et « conversation »
// seule.
async function retour(x: Outils): Promise<void> {
  const fichier = join(x.dossier, 'retour.txt')
  const contenu = (): string =>
    existsSync(fichier) ? readFileSync(fichier, 'utf8').trim() : '(absent)'
  const moi = (): Promise<string[]> => x.textes('.agent-fil > .agent-moi:not(.en-attente)')
  const champ = (): Promise<string> => x.panneau(`P.querySelector('.vue-agent textarea').value`)
  const reponses = (): Promise<number> => x.panneau(`P.querySelectorAll('.agent-texte').length`)
  const second =
    'Avec l’outil Edit (pas Bash), remplace « un » par « deux » dans retour.txt. Réponds seulement OK.'
  await x.regler('mode', 'acceptEdits')
  await x.ecrire(
    'Avec l’outil Write (pas Bash), crée le fichier retour.txt contenant exactement la ligne « un ». Réponds seulement OK.'
  )
  await x.attendre('réponse 1', `P.querySelectorAll('.agent-texte').length >= 1`, 90_000)
  await x.repos()
  await x.ecrire(second)
  await x.attendre('réponse 2', `P.querySelectorAll('.agent-texte').length >= 2`, 90_000)
  await x.repos()
  await x.pause(1000)
  const session = await x.session()
  x.note(`fichier : ${contenu()}, messages : ${JSON.stringify(await moi())}, session ${session}`)
  if (contenu() !== 'deux') throw new Error('Claude n’a pas modifié le fichier')
  // Le bouton au survol du second message.
  const r = await x.panneau<{ x: number; y: number }>(
    `(() => { const r = [...P.querySelectorAll('.agent-fil > .agent-moi')].at(-1).getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) } })()`
  )
  x.souris('mouseMove', r.x, r.y)
  await x.pause(400)
  await x.capture('retour-0-survol')
  x.note(
    `bouton : ${await x.panneau(`(() => { const b = [...P.querySelectorAll('.agent-moi .agent-retour-bouton')].at(-1); return b ? b.title + ' / ' + getComputedStyle(b).opacity : 'absent' })()`)}`
  )
  const ouvrirCarte = async (i: number): Promise<string> => {
    await x.cliquer('.agent-moi .agent-retour-bouton', i)
    await x.attendre('carte', `P.querySelector('.agent-choix.retour [data-retour]')`, 30_000)
    const t = (await x.textes('.agent-choix.retour'))[0] ?? ''
    x.note(`carte : ${JSON.stringify(t)}`)
    return t
  }
  // 1. Code et conversation.
  const carte = await ouvrirCarte(1)
  if (!carte.includes('1 fichier modifié depuis (+1 −1)')) throw new Error('aperçu inattendu')
  await x.capture('retour-1-carte')
  await x.cliquer('.agent-choix.retour [data-retour="les-deux"]')
  await x.attendre('carte partie', `!P.querySelector('.agent-choix.retour')`, 30_000)
  await x.attendre(
    'conversation coupée',
    `P.querySelectorAll('.agent-fil > .agent-moi').length === 1`,
    30_000
  )
  await x.pause(1000)
  x.note(`après les deux : fichier ${contenu()}, messages ${JSON.stringify(await moi())}`)
  x.note(`champ : ${JSON.stringify(await champ())}`)
  if (contenu() !== 'un') throw new Error('le fichier n’est pas revenu')
  if ((await champ()) !== second) throw new Error('le message n’est pas revenu dans le champ')
  await x.capture('retour-2-les-deux')
  // Renvoyé : Claude continue la conversation coupée (une nouvelle session).
  await x.panneau(
    `P.querySelector('.vue-agent textarea').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))`
  )
  await x.attendre('réponse renvoyée', `P.querySelectorAll('.agent-texte').length >= 2`, 90_000)
  await x.repos()
  await x.pause(1500)
  const copie = await x.session()
  x.note(`renvoyé : fichier ${contenu()}, session ${copie} (avant ${session})`)
  if (!copie || copie === session) throw new Error('la conversation coupée n’est pas une nouvelle')
  if (contenu() !== 'deux') throw new Error('Claude n’a pas refait la modification')
  // 2. Code seul, par le double Échap dans le champ vide.
  const echap = `P.querySelector('.vue-agent textarea').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))`
  await x.panneau(`P.querySelector('.vue-agent textarea').focus()`)
  await x.panneau(echap)
  await x.pause(150)
  await x.panneau(echap)
  await x.attendre('carte par double Échap', `P.querySelector('.agent-choix.retour [data-retour]')`)
  x.note(`carte : ${JSON.stringify((await x.textes('.agent-choix.retour'))[0])}`)
  await x.cliquer('.agent-choix.retour [data-retour="code"]')
  await x.attendre(
    'note',
    `[...P.querySelectorAll('.agent-note')].some((n) => n.textContent.startsWith('Fichiers restaurés'))`
  )
  const n = await reponses()
  x.note(`code seul : fichier ${contenu()}, messages ${JSON.stringify(await moi())}, réponses ${n}`)
  if (contenu() !== 'un') throw new Error('le fichier n’est pas revenu')
  if ((await moi()).length !== 2) throw new Error('la conversation a changé')
  await x.capture('retour-3-code')
  // Échap ferme la carte sans rien faire.
  await x.panneau(echap)
  await x.pause(150)
  await x.panneau(echap)
  await x.attendre('carte', `P.querySelector('.agent-choix.retour [data-retour]')`)
  await x.panneau(echap)
  await x.attendre('carte fermée par Échap', `!P.querySelector('.agent-choix.retour')`, 5000)
  // 3. Conversation seule : le fichier ne bouge pas.
  const avant = contenu()
  await ouvrirCarte(1)
  await x.cliquer('.agent-choix.retour [data-retour="conversation"]')
  await x.attendre(
    'conversation coupée',
    `P.querySelectorAll('.agent-fil > .agent-moi').length === 1`,
    30_000
  )
  await x.pause(1000)
  x.note(
    `conversation seule : fichier ${contenu()} (avant ${avant}), champ ${JSON.stringify(await champ())}`
  )
  if (contenu() !== avant) throw new Error('le fichier a changé')
  await x.capture('retour-4-conversation')
  await x.panneau(
    `(() => { const c = P.querySelector('.vue-agent textarea'); c.value = ''; c.dispatchEvent(new Event('input', { bubbles: true })) })()`
  )
}

// Démarrage : un panneau d'agent neuf remplace celui du scénario ; temps entre le clic sur
// le compte et la réponse au premier message. Avec un Claude d'avance prêt, ou sans
// (BERGER_SANS_RESERVE=1 : Berger lancé sans réserve).
async function demarrage(x: Outils, prete?: (compte: string) => boolean): Promise<void> {
  if (prete) {
    for (const fin = Date.now() + 60_000; Date.now() < fin && !prete(COMPTE_ESSAI);)
      await x.pause(300)
    x.note(`Claude d’avance prêt : ${prete(COMPTE_ESSAI)}`)
  } else x.note('sans Claude d’avance')
  const onglet = (await x.lireSpace())?.tabs?.[0]?.id
  const ancien = x.t.replace(/^agent:/, '')
  const r = await x.js<{ panneau?: string; erreur?: string }>(
    `window.berger.demander('berger:structure', ${JSON.stringify({
      type: 'panneau.diviser',
      space: x.space,
      onglet,
      panneau: ancien,
      sens: 'right',
      dossier: x.dossier
    })})`
  )
  if (!r.panneau) throw new Error(`découpage : ${r.erreur}`)
  await x.js(
    `window.berger.demander('berger:structure', ${JSON.stringify({
      type: 'panneau.fermer',
      space: x.space,
      onglet,
      panneau: ancien
    })})`
  )
  x.changerPanneau(r.panneau)
  await x.attendre('écran de choix', `P.querySelector('.panneau-choix button')`, 10_000)
  await x.attendre(
    'panneau seul',
    `document.querySelectorAll('#zone-terminaux .panneau').length === 1`,
    10_000
  )
  await x.pause(500)
  const debut = Date.now()
  await x.panneau(
    `[...P.querySelectorAll('.panneau-choix button')].find((b) => b.innerText.includes('~/.claude-antoine')).click()`
  )
  await x.attendre('panneau d’agent', `P.querySelector('.vue-agent[data-pilote="hote"]')`, 30_000)
  const affiche = Date.now() - debut
  await x.regler('modele', 'haiku')
  await x.ecrire('Réponds seulement OK, sans outil.')
  await x.attendre('réponse', `P.querySelector('.agent-texte')`, 90_000)
  const total = Date.now() - debut
  x.note(
    `démarrage ${prete ? 'avec' : 'sans'} Claude d’avance : panneau en ${affiche} ms, réponse en ${total} ms`
  )
  await x.repos()
  await x.capture(`demarrage-${prete ? 'avec' : 'sans'}`)
}

// Ferme l'écran ouvert par Échap, sans toucher à Claude.
async function fermerEcran(x: Outils): Promise<void> {
  await x.panneau(`P.querySelector('.agent-ecran').dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))`)
  await x.attendre('écran fermé', `!P.querySelector('.agent-ecran')`, 3000)
}

// `/mcp`, `/agents`, `/context`, `/cost`, `/status` et `/reload` : les écrans de la vue,
// jamais envoyés à Claude. Le serveur MCP d'essai est coupé puis rallumé.
async function ecrans(x: Outils): Promise<void> {
  await x.ecrire('Réponds seulement OK, sans outil.')
  await x.attendre('réponse', `P.querySelector('.agent-texte')`, 90_000)
  await x.repos()
  await x.pause(1500)
  const etatMcp = (): Promise<string> =>
    x.panneau(
      `P.querySelector('.agent-mcp[data-serveur=${JSON.stringify(MCP_ESSAI)}] .agent-mcp-etat')?.textContent ?? ''`
    )
  // /mcp
  await x.ecrire('/mcp')
  await x.attendre(
    'serveur d’essai',
    `P.querySelector('.agent-mcp[data-serveur=${JSON.stringify(MCP_ESSAI)}]')`,
    20_000
  )
  await x.attendre(
    'serveur connecté',
    `P.querySelector('.agent-mcp[data-serveur=${JSON.stringify(MCP_ESSAI)}] .agent-mcp-etat.connecte')`,
    30_000
  )
  x.note(`serveurs : ${JSON.stringify(await x.textes('.agent-mcp-tete'))}`)
  await x.capture('90-mcp')
  const action = (a: string): string =>
    `.agent-mcp[data-serveur=${JSON.stringify(MCP_ESSAI)}] button[data-action=${JSON.stringify(a)}]`
  await x.cliquer(action('couper'))
  await x.attendre(
    'serveur coupé',
    `P.querySelector('.agent-mcp[data-serveur=${JSON.stringify(MCP_ESSAI)}] .agent-mcp-etat.coupe')`,
    20_000
  )
  await x.capture('91-mcp-coupe')
  await x.cliquer(action('rallumer'))
  await x.attendre(
    'serveur rallumé',
    `P.querySelector('.agent-mcp[data-serveur=${JSON.stringify(MCP_ESSAI)}] .agent-mcp-etat.connecte')`,
    30_000
  )
  x.note(`état après rallumage : ${await etatMcp()}`)
  await fermerEcran(x)
  // /agents : un clic met @agent-<nom> dans le champ.
  await x.ecrire('/agents')
  await x.attendre('agents', `P.querySelector('.agent-ecran.agents .agent-agent')`, 20_000)
  x.note(
    `agents : ${JSON.stringify((await x.textes('.agent-agent .agent-conversation-titre')).slice(0, 8))}`
  )
  await x.capture('92-agents')
  await x.panneau(`(() => { const c = P.querySelector('.agent-ecran.agents .agent-ecran-champ');
    c.value = 'general'; c.dispatchEvent(new Event('input', { bubbles: true })) })()`)
  await x.pause(300)
  await x.cliquer('.agent-agent')
  await x.attendre('écran fermé', `!P.querySelector('.agent-ecran')`, 3000)
  const champ = await x.panneau<string>(`P.querySelector('.vue-agent textarea').value`)
  await verifier(x, '@agent- dans le champ', /^@agent-\S+ $/.test(champ), champ)
  await x.capture('93-agent-choisi')
  await x.panneau(`(() => { const c = P.querySelector('.vue-agent textarea'); c.value = '';
    c.dispatchEvent(new Event('input', { bubbles: true })) })()`)
  // /context, puis la jauge du contexte.
  await x.ecrire('/context')
  await x.attendre('contexte', `P.querySelector('.agent-contexte-total')`, 30_000)
  x.note(
    `contexte : ${JSON.stringify(await x.textes('.agent-contexte-total, .agent-contexte-ligne'))}`
  )
  await x.capture('94-context')
  await fermerEcran(x)
  if (await x.panneau<boolean>(`!!P.querySelector('.agent-jauge.ouvre')`)) {
    await x.cliquer('.agent-jauge.ouvre')
    await x.attendre('contexte par la jauge', `P.querySelector('.agent-contexte-total')`, 30_000)
    await fermerEcran(x)
  } else x.note('pas de jauge du contexte')
  // /cost
  await x.ecrire('/cost')
  await x.attendre('coût', `P.querySelector('.agent-cout-prix')`, 20_000)
  x.note(`coût : ${JSON.stringify(await x.textes('.agent-ecran.cout .agent-ecran-corps'))}`)
  await x.capture('95-cost')
  await fermerEcran(x)
  // /status, et son lien vers /mcp.
  await x.ecrire('/status')
  await x.attendre('état', `P.querySelector('.agent-ecran.statut .agent-infos')`, 20_000)
  x.note(`état : ${JSON.stringify(await x.textes('.agent-infos'))}`)
  await x.capture('96-status')
  await x.cliquer('.agent-infos-lien')
  await x.attendre('/mcp par le lien', `P.querySelector('.agent-ecran.mcp')`, 5000)
  await fermerEcran(x)
  // /reload : une bulle.
  await x.ecrire('/reload')
  await x.attendre(
    'bulle du rechargement',
    `[...document.querySelectorAll('.notification')].some((b) => /recharg/i.test(b.innerText))`,
    30_000
  )
  await x.pause(600)
  x.note(
    `bulles : ${JSON.stringify(await x.js(`[...document.querySelectorAll('.notification')].map((b) => b.innerText)`))}`
  )
  await x.capture('97-reload')
  const envoyes = (await x.textes('.agent-moi')).filter((t) =>
    /^\/(mcp|agents|context|cost|status|reload)\b/.test(t.trim())
  )
  await verifier(x, 'aucune commande envoyée à Claude', !envoyes.length, envoyes.join(', '))
}

// Le choix « Réflexion » sous le champ : résumée (le texte de la réflexion se déplie),
// masquée, coupée.
async function reflexion(x: Outils): Promise<void> {
  await x.attendre(
    'choix de la réflexion',
    `P.querySelector('.agent-modele[data-quoi="reflexion"]')`,
    10_000
  )
  x.note(
    `choix : ${await x.panneau<string>(`P.querySelector('.agent-modele[data-quoi="reflexion"]').textContent`)}`
  )
  await x.cliquer('.agent-modele[data-quoi="reflexion"]')
  await x.pause(400)
  await x.capture('98-reflexion-menu')
  await x.js(
    `document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`
  )
  await x.pause(300)
  // Un calcul neuf à chaque fois : sinon Claude reprend le résultat sans réfléchir.
  const question = (a: number, b: number): string =>
    `Réfléchis soigneusement avant de répondre : combien font ${a} × ${b} ? Réponds seulement le nombre, sans outil.`
  for (const [valeur, nom, a, b] of [
    ['resumee', 'résumée', 1234, 5678],
    ['masquee', 'masquée', 4321, 8765],
    ['coupee', 'coupée', 2468, 1357]
  ] as const) {
    await x.regler('reflexion', valeur)
    await x.attendre(
      `réflexion ${nom}`,
      `P.querySelector('.agent-modele[data-quoi="reflexion"]')?.textContent === ${JSON.stringify(`réflexion ${nom}`)}`,
      5000
    )
    const avant = await x.panneau<number>(`P.querySelectorAll('.agent-reflexion').length`)
    await x.ecrire(question(a, b))
    await x.attendre('réponse', `!P.querySelector('.agent-moi.en-attente')`, 90_000)
    await x.repos()
    await x.pause(2000)
    const r = await x.panneau<{ n: number; texte: string }>(`(() => {
      const l = [...P.querySelectorAll('.agent-reflexion')].slice(${avant})
      const d = l.at(-1)?.querySelector('details')
      if (d) d.open = true
      return { n: l.length, texte: l.at(-1)?.querySelector('.agent-reflexion-texte')?.textContent ?? '' }
    })()`)
    x.note(`réflexion ${nom} : ${r.n} bloc(s), texte ${JSON.stringify(r.texte.slice(0, 160))}`)
    await x.pause(300)
    await x.capture(`99-reflexion-${valeur}`)
  }
}
