// Point d'entrée de l'hôte : lancé dans le shell d'un terminal du core par le Node d'Electron
// (`ELECTRON_RUN_AS_NODE=1 <Berger> hote.js --berger-hote --compte <dossier> [--reprendre <id>]`).
// Branche l'hôte au terminal (entrée, sortie, état pour le core) et à la prise de Berger.
import { query } from '@anthropic-ai/claude-agent-sdk'
import { appendFileSync, chmodSync, mkdirSync, realpathSync, unlinkSync } from 'fs'
import { createServer, type Socket } from 'net'
import { homedir } from 'os'
import { dirname, join } from 'path'
import { cheminPrise, decoupeur, encoder, lireOrdre } from '../shared/hote'
import { lecteurSaisie, ligneTitre, rapport7501 } from '../shared/terminal-hote'
import { creerHote } from './hote'

const args = process.argv.slice(2)
const valeur = (nom: string): string | null => {
  const i = args.indexOf(nom)
  return i >= 0 && args[i + 1] ? args[i + 1] : null
}
const maison = homedir()
const compte = valeur('--compte') ?? join(maison, '.claude')
const reprendre = valeur('--reprendre')
const sortie = (s: string): void => {
  process.stdout.write(s)
}

if (!args.includes('--berger-hote') || (reprendre && !/^[\w-]+$/.test(reprendre))) {
  sortie('Usage : hote.js --berger-hote --compte <dossier> [--reprendre <session>]\r\n')
  process.exit(2)
}

// Le `claude` installé d'Antoine : la cible du lien, relue à chaque lancement pour
// prendre ses mises à jour.
const lien = join(maison, '.local/bin/claude')
const claude = (): string => {
  try {
    return realpathSync(lien)
  } catch {
    return lien // absent : le SDK le dira, et l'erreur s'affichera
  }
}

const terminal = process.env.HC_TERMINAL_ID ?? ''
let prise: string | null = null
const clients = new Set<Socket>()
let fini = false

function finir(code: number): void {
  if (fini) return
  fini = true
  // La sortie d'abord : le terminal a pu disparaître, et chaque pas ci-dessous échouer.
  setTimeout(() => process.exit(code), 100)
  // `end` et non `destroy` : la réponse à `quitter` part avant la fermeture.
  for (const c of clients) c.end()
  try {
    if (prise) unlinkSync(prise)
  } catch {
    // déjà partie
  }
  try {
    sortie(rapport7501('clear'))
    sortie('\x1b[?2004l')
    if (process.stdin.isTTY) process.stdin.setRawMode(false)
  } catch {
    // terminal fermé
  }
}
// Terminal fermé : écrire échoue, sans que l'hôte doive planter pour autant.
process.stdout.on('error', () => {})

const hote = creerHote({
  compte,
  maison,
  dossier: process.cwd(),
  reprendre,
  claude,
  query,
  ecrire: sortie,
  sortir: finir,
  // BERGER_HOTE_TRACE=<fichier> : chaque message du SDK y est noté.
  trace: process.env.BERGER_HOTE_TRACE
    ? (l) => appendFileSync(process.env.BERGER_HOTE_TRACE!, `${new Date().toISOString()} ${l}\n`)
    : undefined
})

// Collage encadré (ESC[200~ … ESC[201~) : les `hc send` arrivent entiers.
sortie('\x1b[?2004h')
// Le titre du terminal : sinon le shell y laisse la longue commande de lancement.
sortie('\x1b]0;Claude Code\x07')
sortie(ligneTitre(hote.etat(), maison) + '\r\n')
let derniereSession = hote.etat().session
let derniereDemande: string | null = null
hote.surEtat((e) => {
  if (e.session && e.session !== derniereSession) {
    derniereSession = e.session
    sortie(ligneTitre(e, maison) + '\r\n')
  }
  if (e.demande && e.demande.id !== derniereDemande)
    sortie('Autorisation en attente : ouvrir Berger pour répondre\r\n')
  derniereDemande = e.demande?.id ?? null
})

// Entrée du terminal : Ctrl-C arrête le tour, il ne tue pas l'hôte.
const lire = lecteurSaisie()
if (process.stdin.isTTY) process.stdin.setRawMode(true)
process.stdin.setEncoding('utf8')
process.stdin.on('data', (morceau: string) => {
  for (const s of lire(morceau)) hote.saisie(s)
})
// Terminal fermé : l'entrée se termine ou casse ; l'hôte s'arrête proprement.
for (const evenement of ['end', 'error'] as const)
  process.stdin.on(evenement, () => void hote.fermer().then(() => finir(0)))

// La prise de Berger.
if (/^[\w-]+$/.test(terminal)) {
  prise = cheminPrise(join(maison, '.cache'), terminal)
  mkdirSync(dirname(prise), { recursive: true, mode: 0o700 })
  try {
    unlinkSync(prise)
  } catch {
    // pas d'ancienne prise
  }
  const serveur = createServer((c) => {
    clients.add(c)
    c.setEncoding('utf8')
    const ecrire = (m: Parameters<typeof encoder>[0]): void => {
      if (!c.destroyed) c.write(encoder(m))
    }
    const fin = hote.surEtat((etat) => ecrire({ type: 'etat', etat }))
    const decouper = decoupeur()
    c.on('data', (morceau: string) => {
      for (const v of decouper(morceau)) {
        const o = lireOrdre(v)
        if (!o) continue
        void hote.ordre(o).then(ecrire)
      }
    })
    const partir = (): void => {
      fin()
      clients.delete(c)
    }
    c.on('close', partir)
    c.on('error', partir)
  })
  serveur.listen(prise, () => {
    try {
      chmodSync(prise!, 0o600)
    } catch {
      // tant pis : le dossier est déjà fermé aux autres
    }
  })
  serveur.on('error', (e) => sortie(`Prise de Berger indisponible : ${e.message}\r\n`))
} else {
  sortie('Pas de terminal du core (HC_TERMINAL_ID) : Berger ne pourra pas se brancher.\r\n')
}

for (const signal of ['SIGTERM', 'SIGHUP'] as const)
  process.on(signal, () => void hote.fermer().then(() => finir(0)))
process.on('SIGINT', () => hote.saisie({ type: 'arret' }))
process.on('uncaughtException', (e) => sortie(`Erreur de l'hôte : ${e.message}\r\n`))
process.on('unhandledRejection', (e) => sortie(`Erreur de l'hôte : ${String(e)}\r\n`))
