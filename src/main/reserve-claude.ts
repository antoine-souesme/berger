// Le Claude d'avance : un Claude démarré par compte (outils, plugins et serveurs MCP prêts),
// par `prewarm()` de l'Agent SDK, qu'un panneau d'agent neuf prend avec son dossier
// (`claim`). L'API est « alpha » : rien de prêt, une version périmée ou une prise refusée
// retombent sur le lancement habituel, sans rien montrer (journalisé avec BERGER_TRACE).
import type { SpareProcess } from '@anthropic-ai/claude-agent-sdk'
import { statSync } from 'fs'
import { join } from 'path'
import { optionsDeBase, type Prendre, type Prise, type Relais } from '../hote/hote'

export type { Prise, Relais }
export type PrewarmFn = typeof import('@anthropic-ai/claude-agent-sdk').prewarm

export type Reserve = {
  preparer(compte: string): void // garde un Claude d'avance pour ce compte (un seul à la fois)
  // null : rien de prêt (ou version périmée) ; le suivant est préparé dans tous les cas.
  prendre(compte: string, claim: Parameters<Prendre>[0], relais: Relais): Prise | null
  prete(compte: string): boolean // un Claude d'avance attend (pour le scénario `demarrage`)
  fermer(): Promise<void>
}

// Au-delà, `prewarm()` ne marche pas sur cette machine : plus d'essai pour ce compte.
const ECHECS_MAX = 3
// Plugins, serveurs MCP, skills et connexion sont figés au lancement : un Claude d'avance
// plus vieux est remplacé, pour qu'un panneau neuf ait la configuration du moment.
const AGE_MAX = 15 * 60_000

// Les réglages du compte (plugins, serveurs MCP, hooks) changés depuis ce moment-là (ms).
const reglagesModifies = (compte: string): number => {
  try {
    return statSync(join(compte, 'settings.json')).mtimeMs
  } catch {
    return 0
  }
}

type Avance = {
  claude: string // l'exécutable figé au lancement
  spare: SpareProcess | null // null tant qu'il démarre
  relais: Relais | null // l'hôte qui l'a pris
  fini: boolean // pris, mort ou fermé
  depuis: number // prêt depuis (ms)
  minuterie: ReturnType<typeof setTimeout> | null // remplacé quand il devient trop vieux
}

export function creerReserve(o: {
  prewarm: PrewarmFn
  claude: () => string
  maison: string
  trace?: (ligne: string) => void
  maintenant?: () => number
  modifie?: (compte: string) => number // dernière modification des réglages du compte (ms)
}): Reserve {
  const maintenant = o.maintenant ?? Date.now
  const modifie = o.modifie ?? reglagesModifies
  const avances = new Map<string, Avance>()
  const echecs = new Map<string, number>()
  let ferme = false

  const jeter = (compte: string, a: Avance): void => {
    a.fini = true
    if (a.minuterie) clearTimeout(a.minuterie)
    a.minuterie = null
    if (avances.get(compte) === a) avances.delete(compte)
    try {
      a.spare?.close()
    } catch {
      // déjà parti
    }
  }

  function preparer(compte: string): void {
    if (ferme || (echecs.get(compte) ?? 0) >= ECHECS_MAX) return
    const claude = o.claude()
    const deja = avances.get(compte)
    if (deja && deja.claude === claude) return
    if (deja) jeter(compte, deja)
    const a: Avance = {
      claude,
      spare: null,
      relais: null,
      fini: false,
      depuis: 0,
      minuterie: null
    }
    avances.set(compte, a)
    // Figées au lancement : elles renvoient vers l'hôte qui prendra ce Claude.
    const relais: Relais = {
      canUseTool: (...x) =>
        a.relais
          ? a.relais.canUseTool(...x)
          : Promise.resolve({ behavior: 'deny', message: 'Aucun panneau.' }),
      hook: (...x) => (a.relais ? a.relais.hook(...x) : Promise.resolve({ continue: true })),
      stderr: (d) => a.relais?.stderr(d),
      dialogue: (...x) =>
        a.relais ? a.relais.dialogue(...x) : Promise.resolve({ behavior: 'cancelled' })
    }
    o.trace?.(`spare starting (${compte})`)
    o.prewarm({ options: optionsDeBase({ claude, compte, maison: o.maison, relais }) }).then(
      (spare) => {
        echecs.delete(compte)
        if (a.fini) return void spare.close()
        a.spare = spare
        a.depuis = maintenant()
        o.trace?.(`spare ready (${compte})`)
        a.minuterie = setTimeout(() => {
          a.minuterie = null
          if (a.fini || a.relais) return
          o.trace?.(`spare too old (${compte})`)
          jeter(compte, a)
          preparer(compte)
        }, AGE_MAX)
        a.minuterie.unref?.()
        // Mort en attendant : rien de prêt ; le prochain besoin en refait un.
        void spare.exited.then(() => {
          if (a.relais || a.fini) return
          o.trace?.(`spare exited (${compte})`)
          jeter(compte, a)
        })
      },
      (e: Error) => {
        echecs.set(compte, (echecs.get(compte) ?? 0) + 1)
        o.trace?.(`spare failed (${compte}): ${e.message}`)
        if (avances.get(compte) === a) avances.delete(compte)
        a.fini = true
      }
    )
  }

  function prendre(compte: string, claim: Parameters<Prendre>[0], relais: Relais): Prise | null {
    const a = avances.get(compte)
    if (!a?.spare || a.fini) {
      preparer(compte)
      return null
    }
    // Claude Code mis à jour, réglages du compte changés ou trop vieux : l'ancien n'est
    // pas pris, il est refait.
    if (
      a.claude !== o.claude() ||
      modifie(compte) > a.depuis ||
      maintenant() - a.depuis > AGE_MAX
    ) {
      o.trace?.(`spare outdated (${compte})`)
      jeter(compte, a)
      preparer(compte)
      return null
    }
    avances.delete(compte)
    if (a.minuterie) clearTimeout(a.minuterie)
    a.minuterie = null
    a.relais = relais
    let prise: Prise | null = null
    try {
      prise = { requete: a.spare.claim(claim), claimed: a.spare.claimed }
    } catch (e) {
      o.trace?.(`spare claim failed (${compte}): ${(e as Error).message}`)
      a.relais = null
      jeter(compte, a)
    }
    a.fini = true
    preparer(compte)
    return prise
  }

  return {
    preparer,
    prendre,
    prete: (compte) => {
      const a = avances.get(compte)
      return !!a?.spare && !a.fini && a.claude === o.claude()
    },
    async fermer() {
      ferme = true
      for (const [compte, a] of [...avances]) jeter(compte, a)
    }
  }
}
