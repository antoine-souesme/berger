import { affichage } from './reglages'
import { dialog, ipcMain, type BrowserWindow } from 'electron'
import { homedir } from 'os'
import type { Coeur } from './coeur'
import { ecrireDoc } from './ecriture'
import {
  appliquer,
  idHerdr,
  placeDe,
  placeDuPanneau,
  terminauxRetires,
  type Action
} from '../shared/document'
import type { Sens } from '../shared/arbre'
import { MOD_AGENT, MOD_NOUVEAU, type Contenu } from '../shared/panneau-agent'
import type { AgentsPanneau } from './agents-panneau'

type Place = { space: string; onglet: string; panneau: string }

export type DemandeStructure =
  | { type: 'space.nouveau' }
  | { type: 'space.fermer'; space: string }
  | { type: 'onglet.nouveau'; space: string; dossier: string }
  | {
      type: 'panneau.diviser'
      space: string
      onglet: string
      panneau: string
      sens: Sens
      dossier: string
    }
  | { type: 'onglet.fermer'; space: string; onglet: string; terminaux: string[]; dernier: boolean }
  | { type: 'panneau.fermer'; space: string; onglet: string; panneau: string; terminal?: string }
  // L'écran de choix d'un panneau neuf : un terminal, ou un agent avec ce compte.
  | {
      type: 'panneau.choisir'
      space: string
      onglet: string
      panneau: string
      dossier: string
      choix: { genre: 'terminal' } | { genre: 'agent'; compte: string }
    }
  | Extract<
      Action,
      { type: 'onglet.renommer' | 'space.renommer' | 'panneau.echanger' | 'panneau.poids' }
    >

export type ReponseStructure =
  | { ok: true; panneau?: string; onglet?: string; space?: string; terminal?: string }
  | { erreur: string }

const trace = (texte: string): void => {
  if (process.env['BERGER_TRACE']) console.log(`[berger] ${texte}`)
}

// Les actions de structure demandées par la fenêtre : créer, renommer,
// découper, échanger, fermer. Berger fait le travail des commandes de Herdr
// lui-même : il lance les terminaux et écrit le document `herdr-app`. Un panneau
// neuf est d'abord un écran de choix (bloc `berger-nouveau`) : il devient un
// terminal ou un panneau d'agent quand on choisit.
export function brancherActions(
  coeur: Coeur,
  fenetre: () => BrowserWindow | null,
  o: { agents: AgentsPanneau; berger: string; comptes: () => Promise<string[]> }
): {
  fermerSpaces: (ids: string[]) => Promise<void>
  lancerTerminal: (space: string, onglet: string, dossier: string) => Promise<string>
  placerTerminal: (panneau: string, dossier: string) => Promise<string>
} {
  const requete = (methode: string, params: object): Promise<unknown> => {
    if (!coeur.requetes) return Promise.reject(new Error('Déconnecté de herdr-core.'))
    return coeur.requetes.requete(methode, params)
  }

  // Un terminal neuf, rangé par ses étiquettes dans le space et l'onglet.
  const lancer = async (space: string, onglet: string, dossier: string): Promise<string> => {
    const r = (await requete('terminal.run', {
      argv: [],
      ...(dossier ? { cwd: dossier } : {}),
      keep: true,
      no_parent: true,
      die_with_parent: false,
      display: affichage(),
      labels: { 'herdr.space': space, 'herdr.tab': onglet }
    })) as { address: string }
    trace(`terminal started ${r.address} (${space}/${onglet})`)
    return r.address
  }

  const tuer = async (adresse: string): Promise<void> => {
    try {
      await requete('terminal.kill', { terminal: adresse })
      trace(`terminal closed ${adresse}`)
    } catch (e) {
      console.error(`[berger] cannot close ${adresse}:`, (e as Error).message)
    }
  }

  const lireDoc = async (): Promise<unknown> =>
    ((await requete('doc.get', { name: 'herdr-app' })) as { value: unknown }).value

  // Un terminal neuf à la place d'un panneau (écran de choix, panneau d'agent), dans
  // son onglet. Si l'écriture échoue pour de bon, ou s'il n'a pas trouvé sa place, le
  // terminal est fermé : jamais de terminal sans place.
  const placerTerminal = async (panneau: string, dossier: string): Promise<string> => {
    const place = placeDuPanneau(await lireDoc(), panneau)
    if (!place) throw new Error('Ce panneau n’est plus là.')
    const adresse = await lancer(place.space, place.onglet, dossier)
    try {
      await ecrireDoc(requete, {
        type: 'panneau.contenu',
        ...place,
        contenu: { terminal: adresse }
      })
      if (!placeDe(await lireDoc(), adresse))
        throw new Error("le terminal n'a pas trouvé sa place (onglet ou panneau disparu)")
      return adresse
    } catch (e) {
      await tuer(adresse)
      throw e
    }
  }

  // Écrit un bloc neuf (écran de choix) et rend sa place ; aucun terminal n'est lancé.
  const ecrireNeuf = async (
    action: Action & { contenu: Contenu },
    panneau: string
  ): Promise<Place> => {
    await ecrireDoc(requete, action)
    const place = placeDuPanneau(await lireDoc(), panneau)
    if (!place) throw new Error("le panneau n'a pas trouvé sa place (onglet ou panneau disparu)")
    return place
  }
  const choix = (dossier: string): Contenu => ({ mod: MOD_NOUVEAU, props: { dossier } })

  // Fermer : on tue d'abord les terminaux que l'action retire vraiment du
  // document tel qu'il est maintenant (pas ceux que Herdr aurait déplacés),
  // pour que Herdr ne les réadopte pas entre l'écriture et la fin ; puis on
  // écrit (Herdr a pu fermer leurs panneaux entre-temps : rien à écrire alors).
  const fermer = async (action: Action, demandes: string[]): Promise<void> => {
    const doc = await lireDoc()
    const retires = new Set(terminauxRetires(doc, appliquer(doc, action)))
    for (const adresse of demandes) if (retires.has(adresse)) await tuer(adresse)
    await ecrireDoc(requete, action)
  }

  // Les spaces créés par ce lancement de Berger (seuls fermables pendant un scénario),
  // et ceux qu'un essai précédent a laissés, nommés par le scénario agent
  // (BERGER_SCENARIO_REPRENDRE, BERGER_SCENARIO_FERMER).
  const crees = new Set<string>(
    process.env['BERGER_SCENARIO'] === 'agent'
      ? [
          process.env['BERGER_SCENARIO_REPRENDRE'],
          ...(process.env['BERGER_SCENARIO_FERMER'] ?? '').split(',')
        ].filter((x): x is string => !!x && /^sp[0-9a-f]{32}$/.test(x))
      : []
  )

  // Fermer des spaces (suppression d'un workspace) : pour chacun, les terminaux
  // que sa fermeture retire vraiment, tués avant l'écriture, comme `fermer`.
  const fermerSpaces = async (ids: string[]): Promise<void> => {
    for (const space of ids) {
      if (
        process.env['BERGER_SCENARIO'] &&
        !crees.has(space) &&
        !space.startsWith('spbergertest')
      ) {
        console.log(`[berger] close refused: ${space} (scenario)`)
        continue
      }
      try {
        const action: Action = { type: 'space.fermer', space }
        const doc = await lireDoc()
        for (const adresse of terminauxRetires(doc, appliquer(doc, action))) await tuer(adresse)
        await ecrireDoc(requete, action)
        trace(`space closed ${space}`)
      } catch (e) {
        console.error(`[berger] cannot close space ${space}:`, (e as Error).message)
      }
    }
  }

  const traiter = async (d: DemandeStructure): Promise<ReponseStructure> => {
    switch (d.type) {
      case 'space.nouveau': {
        // Un écran de choix dans le dossier personnel, comme Herdr.
        const space = idHerdr('sp')
        const onglet = idHerdr('tb')
        const panneau = idHerdr('p')
        crees.add(space)
        const place = await ecrireNeuf(
          { type: 'space.nouveau', space, onglet, panneau, contenu: choix(homedir()) },
          panneau
        )
        return { ok: true, ...place }
      }
      case 'space.fermer':
        await fermerSpaces([d.space])
        return { ok: true }
      case 'onglet.nouveau': {
        const onglet = idHerdr('tb')
        const panneau = idHerdr('p')
        const place = await ecrireNeuf(
          { type: 'onglet.nouveau', space: d.space, onglet, panneau, contenu: choix(d.dossier) },
          panneau
        )
        return { ok: true, ...place }
      }
      case 'panneau.diviser': {
        const nouveau = idHerdr('p')
        const place = await ecrireNeuf(
          {
            type: 'panneau.diviser',
            space: d.space,
            onglet: d.onglet,
            panneau: d.panneau,
            sens: d.sens,
            nouveau,
            conteneur: idHerdr('s'),
            contenu: choix(d.dossier)
          },
          nouveau
        )
        return { ok: true, ...place }
      }
      case 'panneau.choisir': {
        if (d.choix.genre === 'terminal') {
          const terminal = await placerTerminal(d.panneau, d.dossier)
          return { ok: true, terminal, ...placeDuPanneau(await lireDoc(), d.panneau) }
        }
        // Le compte doit être un de ceux qu'on propose : rien d'autre n'est lancé.
        const compte = d.choix.compte
        if (!(await o.comptes()).includes(compte)) throw new Error('Compte inconnu.')
        const place = placeDuPanneau(await lireDoc(), d.panneau)
        if (!place) throw new Error('Ce panneau n’est plus là.')
        await ecrireDoc(requete, {
          type: 'panneau.contenu',
          ...place,
          contenu: {
            mod: MOD_AGENT,
            props: { compte, dossier: d.dossier, session: null, berger: o.berger }
          }
        })
        // Lancé tout de suite, sans attendre que le document revienne par le core.
        o.agents.synchroniser(await lireDoc())
        o.agents.lancer(d.panneau)
        trace(`agent panel ${d.panneau} (${compte})`)
        return { ok: true, ...place }
      }
      case 'onglet.fermer':
        await fermer({ type: 'onglet.fermer', space: d.space, onglet: d.onglet }, d.terminaux)
        return { ok: true }
      case 'panneau.fermer':
        await fermer(
          { type: 'panneau.fermer', space: d.space, onglet: d.onglet, panneau: d.panneau },
          d.terminal ? [d.terminal] : []
        )
        return { ok: true }
      default:
        await ecrireDoc(requete, d)
        return { ok: true }
    }
  }

  ipcMain.handle('berger:structure', async (_e, d: DemandeStructure) => {
    try {
      return await traiter(d)
    } catch (e) {
      console.error(`[berger] ${d.type} failed:`, (e as Error).message)
      return { erreur: (e as Error).message }
    }
  })

  ipcMain.handle('berger:clics-droits', async (_e, { adresse, auProgramme }) => {
    try {
      await requete('terminal.label', {
        terminal: adresse,
        labels: { 'herdr.right-click': auProgramme ? 'program' : '' }
      })
      return { ok: true }
    } catch (e) {
      return { erreur: (e as Error).message }
    }
  })

  // Une question native posée sur la fenêtre ; rend l'index du bouton choisi.
  ipcMain.handle('berger:question', async (_e, q) => {
    const options = {
      type: 'warning' as const,
      message: q.message,
      detail: q.detail,
      buttons: q.boutons,
      defaultId: q.defaut,
      cancelId: q.annuler
    }
    trace(`question asked: ${q.message}`)
    // Scénarios (développement) : BERGER_SCENARIO_REPONSE=<n> répond le bouton n sans montrer la question.
    const reponse = process.env['BERGER_SCENARIO_REPONSE']
    if (process.env['BERGER_SCENARIO'] && reponse !== undefined) return Number(reponse)
    const w = fenetre()
    const { response } = w
      ? await dialog.showMessageBox(w, options)
      : await dialog.showMessageBox(options)
    return response
  })

  return { fermerSpaces, lancerTerminal: lancer, placerTerminal }
}
