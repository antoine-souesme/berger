# Bilan de la vue agent : revenir en arrière et démarrer plus vite

Spec : `docs/superpowers/specs/2026-12-06-agent-retour-demarrage-design.md`. Plan :
`docs/superpowers/plans/2026-12-06-agent-retour-demarrage.md`.

Versions : Claude Code 2.1.337, `@anthropic-ai/claude-agent-sdk` 0.3.337, herdr-core 0.1.23.

## Comment c'est fait

- Règles pures : `src/shared/retour.ts` (point de coupure, choix et libellés de la carte,
  message remis dans le champ, lecture du journal coupée).
- L'hôte (`src/hote/hote.ts`) lance Claude avec `enableFileCheckpointing` et répond à trois
  ordres : `apercu-retour` (`rewindFiles` à blanc), `retour-code` (`rewindFiles`) et
  `retour-conversation` (relance avec `resume`, `resumeSessionAt` et `forkSession`). Tous
  refusent « Claude travaille. » pendant un tour ou une demande.
- Le processus principal (`src/main/agent.ts`) cherche le point de coupure dans le journal
  (le `parentUuid` du message choisi) avant de toucher à quoi que ce soit, puis enchaîne le
  code et la conversation (code d'abord).
- La vue (`src/renderer/src/agent-retour.ts`) : bouton « Revenir ici » au survol des messages
  d'Antoine (pas les commandes, pas en lecture seule), double Échap dans le champ vide, carte
  au-dessus du champ, bulle « Retour en arrière impossible » en cas d'erreur (réglable dans
  Réglages → Notifications).
- Le Claude d'avance (`src/main/reserve-claude.ts`) : un `prewarm()` par compte des panneaux
  d'agent de ce Berger, pris (`claim`) par un panneau neuf ; les fonctions figées au lancement
  (autorisations, hooks, erreurs) renvoient vers l'hôte qui l'a pris. Refusé, il retombe sur
  le lancement habituel avec la même file de messages (rien de perdu).

## Vu marcher dans l'application de développement

Par le scénario `agent` (`BERGER_DONNEES` à part, spaces créés puis fermés, dossiers
`berger-essai…`, compte `~/.claude-antoine`, Haiku) :

- `retour` : Claude crée `retour.txt` (« un ») puis le modifie (« deux ») en deux messages.
  - Au survol du second message, le bouton de retour à sa gauche. `agent-retour-demarrage/survol.png`.
  - La carte : « Revenir à « Avec l’outil Edit (pas Bash), remplace « un » par « deux » … » »,
    « 1 fichier modifié depuis (+1 −1) » et les quatre choix. `agent-retour-demarrage/carte.png`.
  - « Restaurer le code et la conversation » : le fichier revient à « un », la conversation
    s'arrête avant le second message, qui est dans le champ.
    `agent-retour-demarrage/code-et-conversation.png`. Renvoyé, il part dans une nouvelle
    conversation (la copie coupée) et Claude refait la modification.
  - Double Échap puis « Restaurer le code » : le fichier revient, la conversation reste, la
    note « Fichiers restaurés : 1 (+1 −1) » est dans le fil. `agent-retour-demarrage/code.png`.
    Échap ferme la carte sans rien faire.
  - « Restaurer la conversation » seule : le fichier ne bouge pas, la carte disait « Aucun
    fichier à restaurer » (déjà revenu). `agent-retour-demarrage/conversation.png`.
- `demarrage` : temps entre le clic sur le compte et la réponse à « Réponds seulement OK »
  (Haiku), trois mesures de chaque :

  | | 1 | 2 | 3 |
  |---|---|---|---|
  | avec Claude d'avance | 1829 ms | 1522 ms | 1531 ms |
  | sans (`BERGER_SANS_RESERVE=1`) | 1857 ms | 1551 ms | 1857 ms |

  Le panneau s'affiche en 305 ms dans les deux cas. Le gain est faible sur ce compte, qui a
  peu de serveurs MCP et de plugins à démarrer : c'est surtout leur temps que le Claude
  d'avance fait gagner. `agent-retour-demarrage/demarrage-avec.png`.
- Pas de recul sur `base`, `direct`, `relance` (pastille et `/restart`, avec
  `BERGER_VERSION_CLAUDE=99.0.0`) et `reprise` (`/clear` passe par le Claude d'avance).
- Aucun Claude d'avance ne reste après la fermeture de Berger.

## À savoir

- Claude n'écrit la conversation coupée (`forkSession`) qu'au premier message qui suit : son
  identifiant n'est connu qu'à ce moment. D'ici là, l'état de l'hôte porte la coupure
  (`EtatHote.coupe`) et la vue lit l'ancienne conversation jusqu'au point de coupure ; une
  relance avant ce message refait la même coupure. Si Berger est relancé avant, le panneau
  reprend l'ancienne conversation entière (rien n'est perdu).
- `rewindFiles` marche aussi après une reprise (Claude relancé sur la conversation) : les
  sauvegardes sont sur le disque. Une conversation coupée n'a pas les sauvegardes des messages
  qu'elle a laissés : on revient d'abord au code, puis à la conversation (c'est l'ordre suivi).
- Les fichiers modifiés par `Bash` ne reviennent pas (comme dans Claude Code) : Haiku préfère
  souvent `Bash` pour écrire un fichier, le scénario lui demande `Write` et `Edit`.
- Le vrai `rewindFiles` ne dit pas ce qu'il a changé : la note du fil reprend les chiffres de
  l'aperçu.
- `resumeDropsTurn` n'est pas passé : il refuse toute coupure qui laisse plus d'un tour. Le
  refus (« Resume rejected by --resume-drops-turn: ») est quand même pris en compte : la
  conversation d'avant est rouverte entière, l'erreur est dite au-dessus du champ et dans une
  bulle, sans nouvel essai.
- `prewarm()` a marché du premier coup sur cette machine (pas besoin du repli `startup()`). Il
  est préparé une fois par compte des panneaux de ce Berger, puis après chaque prise ; après
  trois échecs de suite pour un compte, Berger n'essaie plus jusqu'à sa relance. Le premier
  panneau d'agent après le lancement de Berger ne le trouve pas encore prêt.
- `/clear` et un retour au tout premier message passent aussi par le Claude d'avance.
- Le double Échap n'est pas dans la table des raccourcis : il n'agit que dans le champ vide de
  la vue agent, et les touches fixes de la table sont prises partout.
- La version installée (`/Applications/Berger.app`) n'a pas été refaite.
