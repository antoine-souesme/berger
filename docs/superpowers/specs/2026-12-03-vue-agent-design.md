# Vue agent

Dans un panneau où tourne Claude Code, pouvoir passer du terminal à une
interface graphique de la même conversation, et revenir. Hors phase : demande
d'Antoine du 3 décembre 2026, branche `feature/vue-agent`, améliorée au fur et à
mesure. Maquette : https://claude.ai/artifact/VtA6GiRJyENSW9rDfCu4PK (privée).
Les mots suivis de « (choix) » sont proposés par Claude, à valider.

## But

Antoine continue d'utiliser Berger comme aujourd'hui ; seule la façon de voir et
de piloter l'agent change, panneau par panneau.

Ce que ce n'est pas : une liste de toutes les conversations passées, un
remplacement du terminal, un changement du reste de l'interface de Berger.

## Ce qui est demandé

### 1. La bascule

- À droite du bandeau du panneau, avant la croix : deux icônes, terminal et
  conversation. Le nom s'affiche au survol. Des icônes plutôt que des textes
  partout où c'est clair (envoyer, arrêter, joindre, outils, état).
- Les deux vues montrent la même session : un message envoyé dans l'une apparaît
  dans l'autre, une autorisation donnée dans l'une vaut pour l'autre. Basculer
  n'arrête ni ne relance rien.
- Vue par défaut au choix dans les réglages : terminal ou agent (terminal au
  départ, choix). Un terminal basculé à la main garde sa vue ; les autres suivent
  le réglage, même s'il change.
- La bascule existe pour Claude Code et pour un shell à son invite (point 6) ;
  les autres programmes (lazygit, Codex…) restent en terminal.
- Le panneau au clavier donne la main au champ de message en vue agent.

### 2. La conversation

- Messages d'Antoine à droite, réponses en Markdown, outils en lignes repliées
  (icône, résumé, état en cours / réussi / échoué) ; les modifications de
  fichiers sont dépliées, en rouge et vert.
- `↵` envoie, `⇧↵` va à la ligne. Le message envoyé est grisé jusqu'à ce que
  Claude l'ait pris ; en cas d'échec, il revient dans le champ. Un message pas
  encore envoyé est gardé en changeant d'onglet.
- Autorisations et questions : une carte au-dessus du champ, un bouton par
  option. Quand le choix n'est pas reconnu (cases à cocher, écran inhabituel), la
  carte renvoie au terminal. Une réponse ne part que si le choix est toujours
  celui qui est affiché.
- `/clear` ou Claude relancé : la conversation affichée repart de zéro.
- Les 400 derniers éléments sont montrés, et une longue sortie est coupée (choix).
- Les réponses arrivent par blocs entiers, pas lettre par lettre.

### 3. Joindre des fichiers

- Par bouton trombone, glisser-déposer (Finder, explorateur de Berger) ou collage
  d'une image. Les fichiers joints s'affichent au-dessus du champ, avec une
  vignette pour les images, et une croix pour les retirer.
- À l'envoi, leurs chemins partent avec le message, comme le dépôt d'un fichier
  dans le terminal. Les images collées sont d'abord enregistrées sur le disque
  (mécanisme existant du dépôt).
- Une vidéo part aussi comme un chemin : Claude ne la regarde pas directement,
  il doit passer par un outil pour en extraire des images.

### 4. Contexte et limites

- Sous le champ : trois jauges discrètes (contexte, 5 h, semaine) ; pourcentage,
  et heure de remise à zéro au survol. Le contexte passe en rouge au-delà de 50 %,
  comme dans la ligne d'état actuelle d'Antoine.
- Les limites sont celles du compte de la session. Sans valeur, la jauge est
  absente ; une valeur de plus de 10 min est grisée avec son âge (choix).

### 5. Sous-agents

- Sous le champ, une ligne repliable « n sous-agents au travail » ; chacun montre
  son type, sa description et sa durée. Ceux qui ont fini ne sont plus montrés.
- Un sous-agent qui a fini de parler mais dont une commande en arrière-plan tourne
  encore reste dans la liste, avec une horloge et « attend n commandes » (comme
  « waiting on n shells » de Claude Code, demandé le 4 décembre 2026). Une
  commande tourne tant qu'un processus garde son fichier de sortie ouvert (`lsof`).
- Un clic ouvre sa conversation dans le panneau, en lecture seule, avec une
  flèche de retour.
- Les terminaux lancés par `hc run` restent dans la liste des agents de Berger.

### 6. Choisir le compte avant de lancer

- Dans un panneau où un shell attend, la vue agent (choisie à la main : le
  réglage par défaut ne touche pas les shells, choix) montre un écran de départ :
  un bouton par compte et le dossier du panneau. Un clic lance Claude Code avec
  ce compte dans ce terminal, puis la conversation s'affiche.
- Les comptes sont les dossiers `~/.claude` et `~/.claude-<nom>` qui contiennent
  un `settings.json` (choix). Le dernier compte choisi est proposé en premier.
- Une session lancée garde son compte.
- Le shell doit être à son invite et vide ; sinon le bouton est inactif.

### 7. Réglages de la vue agent

Nouvelle rubrique « Vue agent » des réglages, sous `vueAgent` dans
`reglages.json`, appliquée à chaud : vue par défaut (`terminal` ou `agent`) ; animations ;
police, taille (8 à 32), graisse,
interligne (1 à 2), espacement des lettres, et police et taille du code. Au
départ : la police de l'interface et celle du terminal (choix).

### 8. Animations

Demandé : sympas, classes et discrètes, pour les actions de l'agent. Le détail
ci-dessous est proposé (choix).

- Un message ou un outil qui arrive : fondu et léger glissement vers le haut
  (180 ms). Rien ne s'anime à l'ouverture d'une conversation déjà écrite.
- Un outil en cours : un reflet doux passe sur son résumé, et son icône vit selon
  l'action : le curseur du terminal clignote, le crayon écrit, la loupe balaie, le
  globe tourne, les pages se tournent.
- Un outil fini : l'icône se fige, la coche se dessine (250 ms). En échec, la
  croix apparaît avec un seul petit tremblement.
- Une modification de fichier : ses lignes se révèlent l'une après l'autre,
  400 ms au plus en tout.
- L'agent travaille (demandé) : tant que son état est « au travail », une lueur
  jaune du thème parcourt lentement le bord du champ de message, et une ligne
  juste au-dessus donne l'action en cours (« Réfléchit », « Lance une commande »,
  « Modifie un fichier »…) et la durée du tour. Trois points y respirent. À la fin,
  la lueur s'éteint en fondu ; s'il attend Antoine, elle laisse place à la carte.
  Animations coupées : la ligne reste, le bord est jaune et fixe.
- Une autorisation attendue : la carte se lève et son bord pulse deux fois, puis
  reste fixe. Un sous-agent lancé : sa ligne se déplie.
- Déplier ou replier un outil, basculer de vue : transition courte (150 ms).
- Couleurs du thème, aucun son, aucun déplacement du texte déjà lu. Seuls
  l'opacité et le déplacement sont animés, hors plis ; rien ne tourne quand le
  panneau est caché ou la fenêtre en arrière-plan.
- Coupées si macOS demande de réduire les animations, ou par un réglage
  « Animations » de la rubrique « Vue agent » (allumé au départ).

### 9. Ajouts du 3 décembre (demandés : « ok fait tout »)

- Commandes : « / » ouvre la liste (`/clear`, skills, plugins) ; la commande est
  colorée dans le champ et dans la conversation.
- Sous le champ, le modèle, l'effort et le mode se changent d'un clic. Modèle et
  effort valent pour la session seulement : jamais le choix par défaut d'Antoine
  (touche « s » de Claude Code). Claude doit être au repos ; le mode, lui, se
  change aussi pendant qu'il travaille. Chaque touche n'est envoyée qu'après
  lecture de l'écran ; si l'écran n'est pas reconnu, Échap et un message.
- Questions à cases à cocher et confiance d'un dossier : on y répond dans la carte.
- Le nom d'un fichier lu ou modifié l'ouvre dans l'éditeur.
- Modifications (demandé, proposition acceptée) : seulement les passages changés
  avec trois lignes autour, numéros de ligne, couleurs du langage et mots changés ;
  « +n −n » dans le titre ; au-delà d'une vingtaine de lignes, le reste se déplie.
  Un clic sur une ligne ouvre le fichier à cet endroit. Source : `structuredPatch`
  du journal (toujours là pour une modification) ; vide pour un fichier créé, dont
  tout est ajouté. Avant la réponse de Claude Code, les deux textes comparés, sans
  numéros. Un fichier de plus de 400 lignes changées est coupé.
- Chaque bloc de code a un bouton pour le copier.
- « @ » propose les fichiers du dossier du terminal.
- ↑ dans un champ vide rappelle les messages précédents de la conversation.
- ⌘F cherche dans la conversation (du plus récent vers le haut : ↵ plus haut, ⇧↵ plus bas, Échap ferme).
- Pas de liste de tâches : les sessions d'Antoine n'ont pas cet outil (vérifié).

### 10. Mise à jour de Claude Code (demandée le 4 décembre 2026, validée)

- Voir qu'une mise à jour attend : la version de la session (`version` de
  `sessions/<pid>.json`) diffère de la dernière installée (cible du lien
  `~/.local/bin/claude`, dans `~/.local/share/claude/versions/`). Rien n'est
  demandé au réseau.
- Alors, sous le champ, à côté des jauges : une pastille « Mise à jour x.y.z »,
  et un clic relance. Sans mise à jour, rien n'est montré.
- `/restart` dans la liste des commandes de la vue agent (« Relancer Claude Code
  et garder la session ») fait la même chose, mise à jour ou non.
- Berger relance lui-même, sur tous les comptes : le `/restart` de Claude Code
  n'est activé que sur certains comptes (vérifié : oui sur `.claude-antoine`, non
  sur `.claude`). Claude doit être au repos ; Berger le quitte, attend que le
  shell soit revenu à son invite, puis tape `claude --resume <session>` avec le
  même compte (même règle de lancement qu'au point 6), dans le même terminal.
- La conversation affichée continue sans repartir de zéro (même session).
- Approches écartées : le `/restart` de Claude Code (absent sur un compte) ;
  demander la dernière version publiée en ligne (inutile : Claude Code télécharge
  la mise à jour tout seul, Berger n'a qu'à la voir sur le disque).
- Hors périmètre : installer une mise à jour à la place de Claude Code.

### 11. `/resume` et `/permissions` (demandés le 4 décembre 2026)

Tapées dans la vue agent, ces deux commandes ouvraient chez Claude Code un écran
plein (liste, onglets) que la vue ne montrait pas. Elles ne partent plus telles
quelles : la vue ouvre son propre écran, avec une flèche de retour (Échap ferme).

`/resume` (vérifié : `/resume <session>` change de conversation sans relancer
Claude, et `sessions/<pid>.json` suit) :

- La liste des conversations du même compte et du même dossier
  (`<compte>/projects/<dossier>/*.jsonl`), la plus récente en haut, sans celle
  qui est affichée. Pour chacune : son titre (nom donné par `/rename`, sinon le
  titre écrit par Claude, sinon le premier message), son âge et sa branche. Un
  champ filtre la liste ; `/resume texte` l'ouvre déjà filtrée.
- Un clic tape `/resume <session>` dans Claude au repos ; la conversation
  affichée repart de zéro sur celle qui est reprise (comme pour `/clear`).
- Hors périmètre : les autres dossiers, renommer, l'aperçu.

`/permissions` (vérifié : Claude Code relit tout seul un fichier de réglages
changé) :

- Quatre onglets : Autorisées, Demandées, Refusées (`permissions.allow`, `ask`,
  `deny`) et Dossiers (`permissions.additionalDirectories`). Chaque règle dit
  d'où elle vient : « ce projet, pour moi » (`.claude/settings.local.json` du
  dossier de la session), « ce projet » (`.claude/settings.json`), « compte »
  (`<compte>/settings.json`). Une croix la retire.
- Un champ ajoute une règle dans l'onglet affiché, au fichier choisi (« ce
  projet, pour moi » au départ, comme Claude Code).
- Le fichier est relu juste avant d'écrire, le reste est gardé tel quel ; un
  fichier mal formé n'est jamais réécrit (message clair).
- Les règles venues d'ailleurs (accordées pendant la session, réglages gérés)
  ne sont montrées que dans le terminal : une note le dit.

### 12. Commandes en arrière-plan (demandées et validées le 4 décembre 2026)

Voir, comme dans Claude Code, les commandes que l'agent a lancées en
arrière-plan et qui tournent encore.

- Sous le champ, à côté de la ligne des sous-agents, une ligne repliable
  « n commandes en arrière-plan ». Chacune montre sa description, la commande et
  sa durée. Une commande finie (réussie, échouée ou arrêtée) n'est plus montrée.
- Un clic ouvre sa sortie, relue en direct, dans le panneau, en lecture seule,
  avec une flèche de retour (comme un sous-agent). La fin de la sortie seulement
  (choix : 64 Ko).
- Un bouton carré arrête la commande, dans sa ligne et sur l'écran de sa sortie
  (demandé le 4 décembre 2026). Berger cherche les processus qui ont son fichier
  de sortie ouvert (`lsof`) et n'arrête que celui qui est un enfant direct du
  Claude du terminal et chef de son groupe, avec tout son groupe. Sans
  confirmation (choix). Claude Code note la fin, et la ligne s'en va ; un refus
  s'affiche en rouge quelques secondes.
- Source (vérifiée) : dans le journal, le résultat d'un `Bash` lancé en
  arrière-plan porte `toolUseResult.backgroundTaskId` et `backgroundOutputPath` ;
  la fin arrive en `<task-notification>` (`<task-id>`, `<status>`), en
  `queue-operation`, en pièce jointe `queued_command` ou en message (une
  commande arrêtée par `TaskStop` en reçoit une aussi). Les commandes lancées
  avant le démarrage du processus de Claude (`startedAt` de
  `sessions/<pid>.json`) sont mortes avec lui : ignorées.
- Seules celles de la conversation principale ; celles des sous-agents restent
  dans leur conversation.

### 13. Lisibilité (demandée et validée le 4 décembre 2026)

Reprise de ce que la vue de conversation de VS Code fait bien. Maquette :
https://claude.ai/artifact/NxaxXsNRGWwnM92rV8HLaD (privée), validée avec une
retouche : la ligne d'un tour replié et la réflexion gardent la taille du texte,
seulement en gris.

1. Réponses : titres plus sobres (sans trait dessous), gras adouci, listes
   aérées, tableaux encadrés qui défilent dans leur cadre, citations sur fond
   léger, code dans le texte sur fond léger. Réglage « Largeur limitée » de la
   rubrique « Vue agent » (`vueAgent.largeurLimitee`, éteint au départ, demandé
   le 4 décembre 2026) : la conversation (fil, champ et ce qui l'entoure) tient
   dans 760 px de large, centrée.
2. Abandonné le 4 décembre 2026 (essayé, pas aimé) : le travail d'un tour fini
   ne se replie pas, tout reste affiché.
3. Abandonné le 4 décembre 2026 : les actions gardent exactement leur style
   d'avant (carte encadrée, taille et couleur du texte).
   Les modifications de fichiers rejoignent les groupes d'actions, à leur place
   dans l'ordre (demandé le 4 décembre 2026) : « 4 actions · 2 fichiers lus ·
   1 modification · 1 commande +1 −1 ». Leur diff s'ouvre au clic. La ligne à
   part « Modifié 3 fichiers +18 −3 » est retirée.
4. Sous la réponse d'un tour fini (un message d'Antoine suivi plus tard d'un
   autre, ou Claude au repos ; la réponse : les textes qui terminent le tour), au survol : heure, durée du tour, modèle,
   tokens écrits par Claude dans le tour, et « Copier la réponse » (le texte de
   la réponse finale, en Markdown).
5. Le message d'Antoine dont on lit la suite reste épinglé en haut du fil quand
   il est sorti de l'écran, avec son heure ; un clic y ramène. Deux flèches
   passent au message précédent ou suivant, aussi par ⌃⌥↑ et ⌃⌥↓ (⌥⌘↑ et ⌥⌘↓
   changent déjà de panneau dans Berger). Le message épinglé tient sur une
   seule ligne, coupée : un long message ne cache jamais la réponse (défaut
   relevé chez l'extension VS Code de Claude Code).
6. Une commande qui échoue a son code de sortie et sa durée dans la ligne. Elle
   ne s'ouvre pas seule, et son groupe d'actions se replie comme les autres
   (demandé le 4 décembre 2026 : ne pas laisser ouvertes les commandes en erreur). Les journaux n'ont pas les couleurs du terminal
   (vérifié) : la sortie est en couleur normale, les lignes qui commencent par
   ✓ en vert et par ✗ en rouge.
7. La réflexion de Claude : une ligne grise « A réfléchi 8 s », de la taille du
   texte. Les journaux d'Antoine n'ont presque jamais le texte de la réflexion
   (vérifié : vide, seule la signature) : la ligne ne se déplie que s'il y en a.
   Une réflexion vide juste après un outil n'est pas montrée (elle couperait les
   groupes d'actions). Sa durée : le temps depuis l'entrée précédente du journal.

## Approches

**Le terminal reste la seule session (proposée).** Berger lit le journal que
Claude Code écrit, et lui parle par herdr-core (`terminal.send`, `keys`,
`interrupt`). La bascule est instantanée, l'agent survit à Berger et reste
visible dans Herdr. En contrepartie : réponses par blocs, choix lus à l'écran,
et un format de journal qui peut changer avec les versions de Claude Code.

**L'Agent SDK.** Réponses lettre par lettre et autorisations propres (vérifié
dans le POC). Mais une session du SDK n'est pas celle du terminal : basculer
demanderait de l'arrêter et de la reprendre à chaque fois, et l'agent mourrait
avec Berger. Contraire à la bascule demandée.

**Lire seulement l'écran du terminal.** Aucun format de journal, mais ni
historique complet, ni Markdown, ni modifications repliables.

## Comment

- Terminal → session : `foreground.pid` (herdr-core), puis
  `<compte>/sessions/<pid>.json`, puis
  `<compte>/projects/*/<session>.jsonl`, lu au fil des ajouts. Le compte est celui
  du dossier où la session est trouvée. Les fichiers `.key` ne sont jamais lus.
- Avant d'envoyer un message, vérifier que Claude Code tourne encore : rien ne
  doit être tapé dans un shell, sauf la commande de lancement du point 6.
- Le terminal reste attaché et garde sa taille sous la vue agent.
- Sous-agents : `<session>/subagents/agent-*.meta.json` et leur `.jsonl`.
- Compte `.claude` : lancer `claude` sans `CLAUDE_CONFIG_DIR` (sa connexion
  n'est pas retrouvée autrement, supposé d'après la doc, à vérifier) ; les autres
  avec cette variable.
- Contexte et limites : voir « Source des limites ».
- Règles pures et testées : lecture du journal, lecture des choix, jauges,
  sous-agents, réglages. Le rendu ne fait jamais confiance au contenu (Markdown
  nettoyé, aucune image distante, un lien n'ouvre que le navigateur).
- Si le journal ou le choix n'est pas reconnu : un message clair et le renvoi au
  terminal, jamais un panneau vide.

## Source des limites (décidé)

Antoine a accepté le 3 décembre 2026 une ligne de plus dans
`~/.claude/statusline-command.sh`, partagé par ses deux comptes : elle écrit le
contexte et les limites reçus de Claude Code dans un petit fichier par session,
que Berger lit. Garder une copie du script avant, ne rien changer d'autre, et une
panne d'écriture ne doit jamais abîmer la ligne d'état. Écarté : la réserve
`cachedUsageUtilization` des `.claude.json` (vieille de 2 à 5 h quand vérifiée).

Le jeton de connexion n'est jamais utilisé pour demander les limites.

## Hors périmètre

Conversations passées, Codex, retour à un point antérieur de la conversation,
changement de compte d'une session en cours, machines distantes.

## Ordre

1. Bascule et conversation (première version déjà écrite, pas encore lancée).
2. Fichiers joints.
3. Choix du compte.
4. Contexte et limites.
5. Sous-agents.
6. Réglages (vue par défaut, police, animations).
7. Animations.

Chaque étape est vue dans l'application lancée, avec un space de test, avant la
suivante. Un scénario `BERGER_SCENARIO=agent` la rejoue.
