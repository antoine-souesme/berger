import { app, dialog, shell, BrowserWindow, ipcMain } from 'electron'
import { basename, join } from 'path'
import { homedir } from 'os'
import { existsSync, realpathSync, unlinkSync, writeFileSync } from 'fs'
import { prewarm, query } from '@anthropic-ai/claude-agent-sdk'
import { electronApp, optimizer, is } from '@electron-toolkit/utils'
import icon from '../../resources/icon.png?asset'
import { Coeur, type EtatConnexion } from './coeur'
import { envoyerA } from './envoi'
import { suivreLaVue } from './vue'
import { Terminaux } from './terminaux'
import { brancherFichiers } from './fichiers'
import { brancherActions } from './actions'
import { brancherAgent, comptesProposes } from './agent'
import { creerAgentsPanneau } from './agents-panneau'
import { creerReserve } from './reserve-claude'
import { ecrireDoc } from './ecriture'
import { brancherEtat } from './etat'
import { poserMenu } from './menu'
import { jouerScenario } from './scenario'
import { lienWeb } from '../shared/liens'
import { brancherMedia, declarerSchemaMedia } from './media'
import { brancherWorkspaces } from './workspaces'
import { brancherEtatFichiers } from './etat-fichiers'
import { brancherLangage } from './services/langage'
import { brancherSchemas } from './services/schemas'
import { brancherReglages, etatReglages, themeApplication } from './reglages'
import type { Reflexion } from '../shared/hote'
import { brancherSons } from './sons'
import { brancherMajCore } from './maj-core'
import { couleursFenetre } from '../shared/themes'
import { completerPath } from './chemin'
import { cadreRetenu, suivreCadre } from './cadre'

// Dossier de données : `Berger` pour la version installée, `Berger-dev` pour le
// développement (jamais l'un dans l'autre). Avant tout `getPath('userData')`.
// En développement, BERGER_DONNEES=<dossier> en donne un autre (captures d'écran
// de démonstration, sans les workspaces d'Antoine).
const donneesEssai = !app.isPackaged ? process.env['BERGER_DONNEES'] : undefined
app.setPath(
  'userData',
  donneesEssai ?? join(app.getPath('appData'), app.isPackaged ? 'Berger' : 'Berger-dev')
)
completerPath()

const coeur = new Coeur()
let fenetre: BrowserWindow | null = null
let etatConnexion: EtatConnexion = 'deconnecte'
// Vrai quand la fenêtre a répondu qu'on peut fermer (fichiers enregistrés ou
// abandonnés) ; `quitter` : la fermeture vient de ⌘Q.
let fermetureAccordee = false
let quitter = false
// Les agents au travail : ⌘Q demande une fois s'il faut les arrêter ; puis tous les
// Claude des panneaux d'agent sont arrêtés avant la fin.
let agentsAccordes = false
let agentsFermes = false

// Le `claude` installé d'Antoine : la cible du lien, relue à chaque lancement pour
// prendre ses mises à jour.
const claudeInstalle = (): string => {
  const lien = join(homedir(), '.local/bin/claude')
  try {
    return realpathSync(lien)
  } catch {
    return lien // absent : le SDK le dira, et l'erreur s'affichera
  }
}

const terminaux = new Terminaux({
  sortie: (adresse, octets) => envoyerA(fenetre, 'berger:sortie', { adresse, octets }),
  fin: (adresse, raison) => envoyerA(fenetre, 'berger:fin-terminal', { adresse, raison })
})

let cadre: { vider: () => void } | null = null

function createWindow(): void {
  const retenu = cadreRetenu()
  const mainWindow = new BrowserWindow({
    // Sans cadre retenu (ou hors des écrans) : taille par défaut, centrée.
    ...(retenu
      ? { x: retenu.x, y: retenu.y, width: retenu.largeur, height: retenu.hauteur }
      : { width: 1440, height: 900, center: true }),
    title: 'Berger',
    backgroundColor: couleursFenetre(themeApplication().theme).fond,
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 14, y: 16 },
    show: false,
    autoHideMenuBar: true,
    ...(process.platform === 'linux' ? { icon } : {}),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false,
      // Fenêtre cachée ou derrière une autre : les conversations continuent
      // d'arriver et de suivre leur bas.
      backgroundThrottling: false
    }
  })

  fenetre = mainWindow
  fermetureAccordee = false
  mainWindow.on('closed', () => {
    if (fenetre === mainWindow) fenetre = null
  })
  mainWindow.on('ready-to-show', () => {
    mainWindow.show()
    // macOS recentre la fenêtre à sa première apparition : on la remet à sa place.
    if (retenu)
      mainWindow.setBounds({
        x: retenu.x,
        y: retenu.y,
        width: retenu.largeur,
        height: retenu.hauteur
      })
    if (retenu?.pleinEcran) mainWindow.setFullScreen(true)
    else if (retenu?.agrandie) mainWindow.maximize()
  })
  cadre = suivreCadre(mainWindow)
  // Avant de fermer : la fenêtre demande quoi faire des fichiers non enregistrés.
  // Une fenêtre dont la page a planté ne répondra pas : on la laisse fermer.
  mainWindow.webContents.on('render-process-gone', () => (fermetureAccordee = true))
  mainWindow.webContents.on('unresponsive', () => (fermetureAccordee = true))
  mainWindow.on('close', (e) => {
    // Une page encore en chargement ne peut pas répondre : on ferme.
    if (fermetureAccordee || mainWindow.webContents.isLoading()) {
      terminaux.detacherTout()
      return
    }
    e.preventDefault()
    envoyerA(mainWindow, 'berger:non-enregistres', {})
  })

  // Pour vérifier l'app sans la regarder à la main : BERGER_CAPTURE=chemin.png
  // enregistre une image de la fenêtre quelques secondes après le chargement.
  const capture = process.env['BERGER_CAPTURE']
  if (capture) {
    mainWindow.webContents.on('did-finish-load', () => {
      setTimeout(
        async () => {
          const image = await mainWindow.webContents.capturePage()
          writeFileSync(capture, image.toPNG())
          console.log(`[berger] capture saved: ${capture}`)
        },
        Number(process.env['BERGER_CAPTURE_DELAI'] ?? 4000)
      )
    })
  }

  mainWindow.webContents.setWindowOpenHandler((details) => {
    const lien = lienWeb(details.url)
    if (lien) void shell.openExternal(lien)
    return { action: 'deny' }
  })

  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

declarerSchemaMedia()

app.whenReady().then(() => {
  brancherMedia()
  electronApp.setAppUserModelId('fr.antoine.berger')
  // En développement, le Dock montre l'icône de Electron : on y met celle de Berger.
  if (process.platform === 'darwin' && !app.isPackaged) app.dock?.setIcon(icon)
  poserMenu(() => fenetre)
  // La réflexion se règle pour tous les panneaux d'agent : donnée aux Claude lancés.
  let reflexion = etatReglages().reglages.vueAgent.reflexion
  let reglerReflexion: ((r: Reflexion) => void) | null = null
  brancherReglages((e) => {
    envoyerA(fenetre, 'berger:reglages', e)
    if (e.reglages.vueAgent.reflexion !== reflexion) {
      reflexion = e.reglages.vueAgent.reflexion
      reglerReflexion?.(reflexion)
    }
    if (fenetre && !fenetre.isDestroyed())
      fenetre.setBackgroundColor(couleursFenetre(themeApplication().theme).fond)
  })

  app.on('browser-window-created', (_, window) => {
    optimizer.watchWindowShortcuts(window)
  })

  coeur.surEtat((etat) => {
    console.log(`[berger] herdr-core: ${etat === 'connecte' ? 'connected' : 'disconnected'}`)
    etatConnexion = etat
    envoyerA(fenetre, 'berger:connexion', { etat })
  })
  brancherFichiers(coeur, () => fenetre)
  // Les panneaux d'agent : Berger pilote leur Claude lui-même, sans terminal.
  const requete = (methode: string, params: object): Promise<unknown> => {
    if (!coeur.requetes) return Promise.reject(new Error('Déconnecté de herdr-core.'))
    return coeur.requetes.requete(methode, params)
  }
  const trace = process.env['BERGER_TRACE']
    ? (l: string): void => console.log(`[berger] ${l}`)
    : undefined
  // BERGER_SANS_RESERVE : sans Claude d'avance (mesure du démarrage habituel).
  const reserve = process.env['BERGER_SANS_RESERVE']
    ? undefined
    : creerReserve({ prewarm, claude: claudeInstalle, maison: homedir(), trace })
  const agents = creerAgentsPanneau({
    berger: basename(app.getPath('userData')),
    maison: homedir(),
    query,
    claude: claudeInstalle,
    reserve,
    reflexion: () => etatReglages().reglages.vueAgent.reflexion,
    // Seulement si le bloc est encore un panneau d'agent de ce Berger (voir document.ts).
    ecrireProps: async (place, props) => {
      await ecrireDoc(requete, {
        type: 'panneau.props',
        panneau: place.panneau,
        berger: basename(app.getPath('userData')),
        props
      })
    },
    trace
  })
  reglerReflexion = (r) => agents.reglerReflexion(r)
  const actions = brancherActions(coeur, () => fenetre, {
    agents,
    berger: basename(app.getPath('userData')),
    comptes: async () => (await comptesProposes()).map((c) => c.dossier)
  })
  brancherAgent(
    coeur,
    (e) => envoyerA(fenetre, 'berger:agent', e),
    agents,
    (panneau, dossier) => actions.placerTerminal(panneau, dossier),
    (d) => envoyerA(fenetre, 'berger:agent-direct', d)
  )
  const workspaces = brancherWorkspaces({
    envoyer: (e) => envoyerA(fenetre, 'berger:workspaces', e),
    fermerSpaces: actions.fermerSpaces
  })
  const suivi = suivreLaVue(
    coeur,
    (vue) => envoyerA(fenetre, 'berger:vue', vue),
    (doc) => {
      agents.synchroniser(doc)
      workspaces.rapprocher(doc)
    },
    () => agents.terminaux()
  )
  agents.surChangement(suivi.publier)
  const vueActuelle = suivi.vue
  // La fenêtre demande l'état courant au chargement (elle a pu rater les envois).
  ipcMain.handle('berger:etat', () => ({
    connexion: etatConnexion,
    vue: vueActuelle(),
    maison: homedir(),
    workspaces: workspaces.actuel()
  }))
  void coeur.demarrer()
  const etat = brancherEtat()
  const etatFichiers = brancherEtatFichiers()
  const langage = brancherLangage(() => fenetre)
  brancherSchemas()
  brancherSons()
  brancherMajCore((e) => envoyerA(fenetre, 'berger:maj-core', e))
  app.on('will-quit', (e) => {
    langage.arreter()
    // Les Claude des panneaux d'agent s'arrêtent avec Berger : leur conversation se
    // reprendra à la réouverture.
    if (agentsFermes) return
    e.preventDefault()
    agentsFermes = true
    // Au tour suivant : rappelé pendant `will-quit` (aucun Claude à arrêter, tout est
    // déjà fini), `app.quit()` serait ignoré et Berger ne quitterait pas.
    void Promise.race([
      Promise.all([agents.fermerTout(), reserve?.fermer()]),
      new Promise((ok) => setTimeout(ok, 3000))
    ]).then(() => setTimeout(() => app.quit(), 0))
  })

  ipcMain.on('berger:attacher', (_e, { adresse, cols, rows, actif }) =>
    terminaux.attacher(adresse, cols, rows, actif !== false)
  )
  ipcMain.on('berger:ouvrir-lien', (_e, { url }: { url: string }) => {
    const lien = lienWeb(url)
    if (!lien) return
    // Un scénario de vérification journalise le lien sans ouvrir le navigateur.
    if (process.env['BERGER_SCENARIO'])
      return console.log(`[berger] lien ouvert : ${lien} ${Date.now() % 100000}`)
    void shell.openExternal(lien)
  })
  ipcMain.on('berger:detacher', (_e, { adresse }) => terminaux.detacher(adresse))
  ipcMain.on('berger:touches', (_e, { adresse, octets }) => terminaux.ecrire(adresse, octets))
  ipcMain.on('berger:taille', (_e, { adresse, cols, rows }) =>
    terminaux.redimensionner(adresse, cols, rows)
  )
  ipcMain.on('berger:focus', (_e, { actif }) => terminaux.focus(actif))
  ipcMain.on('berger:zoom', (e, { pas }) => {
    const wc = e.sender
    wc.setZoomLevel(pas === 0 ? 0 : wc.getZoomLevel() + pas * 0.5)
  })
  ipcMain.on('berger:reponse-quitter', (_e, { quitter: accord }) => {
    if (!accord) {
      quitter = false
      agentsAccordes = false
      return
    }
    // Les terminaux sont détachés, jamais tués : ils continuent dans Herdr.
    terminaux.detacherTout()
    etat.vider()
    workspaces.vider()
    etatFichiers.vider()
    cadre?.vider()
    fermetureAccordee = true
    fenetre?.close()
    if (quitter) app.quit()
  })
  app.on('before-quit', (e) => {
    // `npm run install-app` quitte Berger sans question (fichier posé juste avant).
    const marque = join(app.getPath('userData'), 'quitter-sans-question')
    const sansQuestion = existsSync(marque) || !!process.env['BERGER_SCENARIO']
    if (existsSync(marque)) unlinkSync(marque)
    if (!agentsAccordes && !sansQuestion && agents.auTravail() > 0) {
      const n = agents.auTravail()
      const choix = dialog.showMessageBoxSync({
        type: 'warning',
        message: 'Arrêter les agents au travail ?',
        detail:
          n > 1
            ? `${n} agents travaillent encore : quitter Berger les arrête.`
            : 'Un agent travaille encore : quitter Berger l’arrête.',
        buttons: ['Quitter', 'Annuler'],
        defaultId: 1,
        cancelId: 1
      })
      if (choix !== 0) {
        e.preventDefault()
        return
      }
    }
    agentsAccordes = true
    quitter = true
    cadre?.vider()
    etat.vider()
    workspaces.vider()
    etatFichiers.vider()
  })

  // Vérification sans clic (développement) : BERGER_OUVRIR=<adresse> ouvre ce
  // terminal au chargement, BERGER_TAPER=<texte> y tape ce texte ensuite.
  app.on('browser-window-created', (_e, w) => {
    let joue = false
    w.webContents.on('did-finish-load', () => {
      if (joue) return
      joue = true
      jouerScenario(
        w,
        async (id) => {
          const r = await coeur.requetes?.requete<{ value: { spaces?: { id: string }[] } }>(
            'doc.get',
            { name: 'herdr-app' }
          )
          return r?.value.spaces?.find((s) => s.id === id) ?? null
        },
        reserve ? (c) => reserve.prete(c) : undefined
      )
      // BERGER_REGLAGES=<rubrique> ouvre les réglages sur cette rubrique.
      const rubrique = process.env['BERGER_REGLAGES']
      if (rubrique)
        setTimeout(() => w.webContents.send('berger:ouvrir-reglages', { section: rubrique }), 2500)
      const adresse = process.env['BERGER_OUVRIR']
      if (!adresse) return
      setTimeout(() => w.webContents.send('berger:ouvrir', { adresse }), 1500)
      const texte = process.env['BERGER_TAPER']
      if (texte)
        setTimeout(
          () => terminaux.ecrire(adresse, new TextEncoder().encode(texte.replace(/\\r/g, '\r'))),
          3000
        )
    })
  })

  createWindow()

  app.on('activate', function () {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})
