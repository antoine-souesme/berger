# Vue agent : revenir en arrière et démarrer plus vite

Demande d'Antoine du 6 décembre 2026 (points 1 et 3 de la liste de ce que l'Agent
SDK permet : « A faire : 1 2 3 4 5 6 7 8 13 16 19 20 21 22 23 »). Deuxième de
trois specs : la première (le direct, `2026-12-06-agent-direct-design.md`,
PR #28) est fusionnée ; la troisième couvrira les écrans et commandes. Les mots
suivis de « (choix) » sont proposés par Claude, à valider.

## Pourquoi

Antoine veut que le panneau d'agent fasse ce que fait Claude Code dans un
terminal, pour ne plus y retourner. Deux manques ici :

- Dans Claude Code, un double Échap permet de revenir à un de ses messages : la
  conversation reprend de là, et les fichiers modifiés depuis peuvent revenir à
  leur état de ce moment. La vue agent n'a rien de tel (le retour en arrière
  était hors périmètre de la spec du 3 décembre).
- Le premier message d'un panneau d'agent neuf attend que Claude démarre
  (programme, outils, plugins, serveurs MCP).

## But

1. **Revenir à un de ses messages**, avec le choix, comme dans Claude Code :
   « Restaurer le code et la conversation », « Restaurer la conversation »,
   « Restaurer le code », « Annuler ».
2. **Démarrage plus rapide** d'un panneau d'agent neuf : le premier message part
   sans attendre que Claude se lance.

## Ce que ce n'est pas

- Rien pour un Claude Code lancé dans un terminal (« Terminal = herdr-core, vue
  agent = Agent SDK »).
- Les fichiers ne reviennent en arrière que pour les modifications faites par
  Claude dans un panneau d'agent lancé avec cette spec ; pas les modifications
  faites à la main, ni celles d'avant (Claude ne les a pas sauvegardées), ni les
  commandes `Bash` (comme dans Claude Code).
- Pas de duplication de conversation (point 9, non retenu) ni de liste de
  conversations à part : la conversation d'avant le retour reste dans `/resume`.
- Pas de retour en arrière pendant que Claude travaille ou attend une réponse.

À éviter absolument : perdre des fichiers sans l'avoir dit (le choix « code »
dit toujours combien de fichiers et de lignes vont changer avant de le faire), ou
un panneau qui reste sur l'ancienne conversation après un retour.

## Approches étudiées

### Retour en arrière

1. **Relancer Claude sur la même conversation, coupée au bon endroit.** L'hôte
   ferme sa requête et en rouvre une avec `resume`, `resumeSessionAt` (le point
   d'avant le message choisi) et `forkSession: true` : Claude repart dans une
   nouvelle conversation qui s'arrête juste avant ce message ; l'ancienne reste
   entière (dans `/resume`). Les fichiers reviennent par `Query.rewindFiles`,
   avec le suivi des fichiers allumé au lancement (`enableFileCheckpointing`).
   **Choisie** : c'est ce que le SDK prévoit pour ça, et le panneau suit déjà
   un changement de conversation (`/clear`, `/resume`).
2. Couper le journal à la main. Écartée : Berger n'écrit jamais dans les
   journaux de Claude Code.
3. Envoyer `/rewind` à Claude. Écartée : la commande ouvre un écran du terminal,
   qui n'existe pas en mode SDK.

### Démarrage rapide

1. **Un Claude d'avance par compte, prêt à servir** (`prewarm()` du SDK) : au
   lancement de Berger, puis après chaque usage, Berger garde un Claude démarré
   (outils, plugins et serveurs MCP prêts) par compte ; un panneau d'agent neuf
   le prend (`claim`) avec son dossier. Si Claude le refuse (réglages du projet
   qui changent l'environnement ou le modèle, dossier impossible…), Berger lance
   comme aujourd'hui. **Choisie** (choix) : c'est la seule façon de gagner aussi
   le temps des outils et des serveurs MCP. L'API est marquée « alpha » dans le
   SDK : le repli sur le lancement habituel doit toujours marcher.
2. `startup()` à l'ouverture de l'écran de choix : ne gagne que le lancement du
   programme. Gardée comme repli si la 1 se révèle trop instable (choix du
   constructeur, à noter dans le bilan).
3. Rien de plus : Berger lance déjà Claude quand un panneau d'agent s'affiche.
   Écartée : le panneau neuf attend encore tout le démarrage.

## Comment ça marche

### Revenir à un de ses messages

- Sur chacun de ses messages de la conversation principale, au survol, un bouton
  « Revenir ici » (icône de retour, choix). Dans le champ vide, un double Échap
  (deux appuis en moins d'une demi-seconde, choix) fait la même chose sur son
  dernier message, comme dans Claude Code ; Échap seul garde son sens actuel.
- Inactif pendant que Claude travaille ou attend une réponse (au survol : « Claude
  travaille »), et en lecture seule (autre Berger).
- Le bouton ouvre une carte au-dessus du champ, comme les autorisations :

```
  Revenir à « Corrige le test de la ligne 42 »
  3 fichiers modifiés depuis (+12 −40)
  [ Restaurer le code et la conversation ]
  [ Restaurer la conversation ]
  [ Restaurer le code ]
  [ Annuler ]
```

- Le nombre de fichiers et de lignes vient de `rewindFiles(message, { dryRun:
  true })`. Si les fichiers ne peuvent pas revenir (`canRewind` faux : message
  d'avant le suivi, ou rien de modifié), les deux choix « code » sont absents et
  la carte le dit (« Aucun fichier à restaurer » ou la raison donnée par Claude).
- « Restaurer le code » : `rewindFiles(message)` ; la conversation ne change pas ;
  une note discrète dans le fil dit ce qui est revenu (choix).
- « Restaurer la conversation » : l'hôte relance Claude sur une nouvelle
  conversation coupée juste avant le message choisi (approche 1). La vue repart
  comme après `/resume` ; le texte du message choisi revient dans le champ, prêt
  à être modifié et renvoyé (comme Claude Code), avec ses fichiers joints si on
  les retrouve (choix). Modèle, effort et mode choisis restent (ils sont déjà
  redonnés à chaque relance).
- « Les deux » : d'abord le code, puis la conversation.
- Si Claude refuse le point de coupure (message `Resume rejected by
  --resume-drops-turn:`), la conversation n'est pas changée et une bulle le dit ;
  pas de nouvel essai automatique (le SDK précise qu'il échouerait pareil).
- Le point de coupure : l'entrée du journal juste avant le message choisi (son
  `parentUuid`), d'après le SDK (« fork at the KEPT turn's last chain entry »).

### Démarrage rapide

- Au lancement de Berger, un Claude d'avance par compte qui a servi dans un panneau
  d'agent ouvert, ou au moins celui du dernier panneau d'agent créé (choix : pas
  un par compte trouvé sur le disque, pour ne pas démarrer des Claude inutiles).
- Un panneau d'agent neuf (écran de choix, bouton d'un compte) prend le Claude
  d'avance de son compte s'il y en a un : la prise (`claim`) donne le dossier, et
  le modèle et le mode s'ils ont été choisis. Une reprise de conversation
  (`resume`, réouverture de Berger, `/resume`, retour en arrière) ne peut pas
  passer par la prise (le SDK ne l'accepte pas) : lancement habituel.
- Ce que le SDK fige au `prewarm()` : l'exécutable, l'environnement (donc le
  compte, `CLAUDE_CONFIG_DIR`), `settingSources`, les hooks et `canUseTool`. Les
  hooks et `canUseTool` de l'hôte dépendent du panneau : le Claude d'avance reçoit
  des fonctions qui renvoient vers l'hôte qui l'a pris (choix). Un Claude
  d'avance lancé avec une ancienne version de Claude Code (mise à jour arrivée
  entre-temps) est fermé et refait.
- Un nouveau Claude d'avance est préparé pour ce compte juste après.
- Tous les Claude d'avance s'arrêtent avec Berger, comme les autres.
- Le refus (`claimed` rejeté) : lancement habituel, sans rien montrer à Antoine,
  journalisé avec `BERGER_TRACE=1`. `option_not_applied` : Claude tourne déjà,
  on ne relance pas ; le modèle est redonné par `setModel`.

## Vérifier

- Tests des règles pures (point de coupure, libellés de la carte, choix
  disponibles selon `canRewind`) et de l'hôte avec le faux SDK (`tests/faux/sdk.ts` :
  `rewindFiles`, relance avec `resumeSessionAt` et `forkSession`, repli quand le
  Claude d'avance est refusé).
- Nouvelles étapes du scénario `agent` (Haiku, `~/.claude-antoine`, dossier
  `berger-essai…`) : `retour` (Claude crée un fichier puis le modifie en deux
  messages ; retour au second avec « code et conversation » : le fichier est
  revenu, la conversation s'arrête avant, le champ contient le message ; puis
  « code » seul et « conversation » seule) ; `demarrage` (temps entre le clic sur
  le compte et la réponse au premier message, avec et sans Claude d'avance,
  écrits dans le bilan).
- Lancer l'application et regarder (règle de `CLAUDE.md`) ; captures dans le bilan.

## Laissé au constructeur

Où vit le Claude d'avance (un module à part du processus principal, à côté de
`agents-panneau.ts`), les libellés exacts, l'icône, la façon de retrouver les
fichiers joints du message choisi.
