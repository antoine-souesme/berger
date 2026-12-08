# Berger

Berger est le multiplexeur d'agents d'Antoine : une application Electron
branchée sur herdr-core, avec l'éditeur de VS Code (Monaco). Il remplace l'app
Herdr, dont Antoine garde la façon de ranger les choses mais dont l'éditeur de
fichiers ne lui suffit pas. Lis d'abord `docs/suivi/ROADMAP.md` (les phases et
leur état), puis la spec de la phase sur laquelle tu travailles
(`docs/superpowers/specs/`) et les maquettes qu'elle cite (`docs/maquettes/`,
avec leur `README.md`).

## Où trouver quoi

- herdr-core : `hc --help`, `hc --skill` (le manuel), `hc schema` (l'interface
  en JSON Schema), `hc connect` (l'interface sur l'entrée et la sortie standard).
  Ne casse jamais les terminaux d'Antoine : il les utilise en même temps dans
  l'app Herdr. Pour tester, lance tes propres terminaux et ferme-les ensuite.
- Le manuel de l'app Herdr : `~/.config/herdr-app/AGENTS.md` (spaces, onglets,
  disposition, comportement à imiter).
- Le mod `antoine` à reprendre : `~/.config/herdr-app/mods/antoine/`, décrit
  dans `~/dev/playground/herdr-app-mod/CLAUDE.md` et
  `~/dev/playground/herdr-app-mod/.claude/skills/sync/COPIES.md`. Ses règles
  pures et leurs tests (`~/dev/playground/herdr-app-mod/tests/`) peuvent être
  repris. Ne modifie rien dans ces deux dossiers depuis Berger.

## Règles

- Avance phase par phase, dans l'ordre de `docs/suivi/ROADMAP.md` : rien d'une
  phase tant que la précédente ne marche pas, vue dans l'application lancée.
  Ne construis que ce que dit la spec de la phase ; ce qu'elle met hors
  périmètre attend sa propre phase.
- Les maquettes font foi pour l'apparence ; la spec fait foi pour le
  comportement. Si les deux se contredisent, demande à Antoine.
- Pas de panneau « Outils » ni de partie Git façon lazygit : lazygit tourne
  dans un terminal ordinaire.
- Garde les règles dans des modules purs, testés à part de l'interface.
- Textes de l'interface en français, avec les accents.
- Avant de dire qu'une chose marche, lance l'application et regarde-la.

## Lancer

- `npm install`, puis `npm run dev` (fenêtre Berger), `npm test` (règles pures), `npm run typecheck`.
- `npm run install-app` construit `Berger.app` et l'installe dans `/Applications` (il fait quitter
  la version installée qui tourne, la remplace et la relance) ; `npm run icon` refait l'icône à
  partir de `build/icone.svg` et `build/icone-petite.svg`.
- Dossier de données : `~/Library/Application Support/Berger/` pour la version installée,
  `~/Library/Application Support/Berger-dev/` pour `npm run dev` (jamais l'un dans l'autre).
  Réglages : fenêtre des réglages (`⌘,`) ou `reglages.json` de ce dossier (que Berger écrit et
  suit à chaud) ; thèmes personnels au format de Herdr dans `themes/` ; cadre de la fenêtre dans
  `fenetre.json`.
- Coloration de l'éditeur : `node scripts/copy-grammars.mjs` recopie de VS Code
  (`/Applications/Visual Studio Code.app`) les grammaires, le registre des langages, le thème
  Monokai et les thèmes Dark Modern et Light Modern dans `src/renderer/public/vscode/`. Les thèmes
  fournis par Berger sont dans `src/shared/themes/`.
- Vérifier sans cliquer (développement) : `BERGER_CAPTURE=<fichier.png>` enregistre une image de
  la fenêtre ; `BERGER_OUVRIR=<terminal>` et `BERGER_TAPER=<texte>` ouvrent un terminal et y
  tapent ; `BERGER_SCENARIO=editeur|conflit|supprime` avec `BERGER_SCENARIO_DOSSIER` joue
  l'éditeur ; `BERGER_SCENARIO=cadre` avec `BERGER_SCENARIO_SPACE=<spbergertest…>` joue les
  onglets et découpages dans ce space de test (`BERGER_SCENARIO_LARGEUR=<px>` tire aussi un
  séparateur), `BERGER_SCENARIO=ranger` le ferme (`BERGER_SCENARIO_REPONSE=0` accepte la
  question) ; `BERGER_SCENARIO=workspaces` crée, renomme, déplace puis supprime un workspace de
  test (et le space qu'il y crée), `BERGER_SCENARIO=raccourcis` journalise ⌃1, ⌥⌘], ⌘] et le tri
  des agents ; `BERGER_SCENARIO=git` avec `BERGER_SCENARIO_FICHIER=<fichier suivi et modifié d'un dépôt berger-essai…>` compte les marques de la marge, tape une ligne, commite le fichier et vérifie que les marques suivent ; `BERGER_SCENARIO=defilement` avec `BERGER_SCENARIO_SPACE=<spbergertest…>` et `BERGER_SCENARIO_FICHIER=<long fichier d'un dossier berger-essai…>` fait défiler le fichier, passe sur l'onglet du terminal et revient (le défilement doit être gardé) ; `BERGER_SCENARIO=video` avec `BERGER_SCENARIO_FICHIER=<dossier berger-essai…>/<vidéo>` l'ouvre dans la visionneuse, la lit et saute au milieu ; `BERGER_SCENARIO=demo` refait les captures du README (`docs/captures/`) avec `BERGER_DONNEES=<dossier de données à part>` (son `workspaces.json` ouvre d'abord un workspace qui range tous les spaces existants, et a un workspace « Potager ») et `BERGER_SCENARIO_DOSSIER=<projet berger-essai…>` (avec `README.md` et `src/semis.ts`), sans rien montrer d'Antoine ; `BERGER_SCENARIO=temporaire` avec `BERGER_SCENARIO_FICHIER=<dossier berger-essai…>/<fichier pas encore créé>` joue ⌘N, le double clic dans la barre d'onglets et l'enregistrement d'un fichier temporaire (le sélecteur est sauté) ; `BERGER_SCENARIO=passage` avec `BERGER_SCENARIO_DOSSIER=<dossier berger-essai…>` (contenant `a.md`, `b.md`, `c.md`, `d.md`) joue l'onglet de passage : clics dans l'explorateur, double clic sur l'onglet, frappe puis ⌘Z, double clic dans l'explorateur et ⌘P, et journalise les onglets (italique ou droit) et les modèles ouverts ; `BERGER_SCENARIO=apercu` avec `BERGER_SCENARIO_FICHIER=<dossier berger-essai…>/<fichier>.md` ouvre l'aperçu Markdown par son bouton, tape une ligne (l'aperçu suit), la défait et le referme ; `BERGER_SCENARIO=liens` crée un space, y affiche une adresse web, la clique seule puis avec ⌘ (journal « lien ouvert », navigateur non ouvert), puis ⌘-clique `note.md:3` écrit par `echo` (journal « liens fichier … ligne 3 ») et ferme le space ; `BERGER_SCENARIO=copie` sélectionne une ligne dans un space qu'il crée et ferme, et journalise les bulles de notification ; `BERGER_SCENARIO=depot` avec `BERGER_SCENARIO_TERMINAL=<terminal>` (étiqueté
  `spbergertest…`, affiché) y dépose deux chemins ; `BERGER_SCENARIO=fichiers` avec
  `BERGER_SCENARIO_DOSSIER=<dossier berger-essai…>`
  joue l'explorateur, ⌘P, les onglets de fichiers et la visionneuse (`explorateur` et `onglets` en
  plus court) ; `BERGER_SCENARIO=selection` avec `BERGER_SCENARIO_DOSSIER=<dossier
  berger-essai…>` (contenant `a`, `b`, `c`, `d`) joue ⌘-clic et ⇧-clic dans l'explorateur, puis, dans
  un space qu'il crée et ferme, le double clic sur une séparation et ⇧↵, ⌘←, ⌘→ dans `cat -v` ; `BERGER_SCENARIO=choix` avec
  `BERGER_SCENARIO_DOSSIER=<dossier berger-essai…>` choisit une police installée et un son dans les
  réglages (remis à la fin), puis vérifie qu'un fichier changé sur le disque pendant qu'un autre
  onglet est affiché se montre à jour au retour ; `BERGER_SCENARIO=langage` avec `BERGER_SCENARIO_DOSSIER=<dossier berger-essai…>`
  joue l'aide du langage (F12, erreurs, survol, complétion, schémas JSON et YAML, fichier
  réécrit par un agent, renommage, ⌥Z ; contenu du dossier décrit en tête du scénario) ; `BERGER_SCENARIO=reglages` avec
  `BERGER_SCENARIO_DOSSIER=<dossier berger-essai…>` (contenant `src/a.ts`) et
  `BERGER_SCENARIO_SPACE=<spbergertest…>` joue les réglages (fichier écrit à la main, mal formé,
  chaque thème de l'application et de l'éditeur, raccourci modifié dans la fenêtre puis à la main ;
  refuse un dossier de données autre que `Berger-dev`, remet `reglages.json` à la fin) ; `BERGER_SCENARIO=agent` avec `BERGER_DONNEES=<dossier à part>` (son `workspaces.json` ouvre un workspace vide et range tous les spaces existants dans un autre : refuse de continuer si un panneau est affiché) et `BERGER_SCENARIO_ETAPES=` : `blanc` (vérifie l'adresse sans rien taper, à jouer d'abord), ou une liste de `choix,base,permission,question,plan,pendant,reglages-hote,commandes,relance,reprise,permissions,autre-berger,aller-retour,copie,reglages,animations,jauges,infos,sous-agents,fonds,frappe,diffs,ajouts,depots,fichiers,groupes,lisibilite,video-seule,compact,image-file,bash,deroule,suit,artefact,suggestion,direct,arriere-plan,image-directe,refus,outils-artefacts,resume-sous-agent,retour,demarrage,ecrans,reflexion` joue un panneau d'agent dans un space qu'il crée et ferme, lancé depuis l'écran de choix (compte `~/.claude-antoine`, Haiku, mode manuel) (`choix` : Entrée lance un terminal, le bouton du compte un panneau d'agent, sans terminal du core en plus ; `base` envoie un message et répond à une autorisation ; `permission`, `question` (cases à cocher) et `plan` répondent dans la carte ; `pendant` envoie un message pendant un long tour puis arrête un tour par le bouton carré ; `reglages-hote` change modèle, effort et mode pendant le travail ; `commandes` joue le menu des commandes, une skill et `/clear` ; `relance`, avec `BERGER_VERSION_CLAUDE=99.0.0` qui fait croire à une version installée plus récente, clique la pastille de mise à jour puis tape `/restart` et vérifie que la conversation reste ; `reprise` crée deux conversations (`/clear` entre les deux) et reprend la première par `/resume` ; `permissions` ajoute et retire une règle dans `.claude/settings.local.json` du dossier d'essai, puis vérifie qu'un fichier mal formé n'est pas réécrit (il le laisse : joue `aller-retour` à part) ; `ecrans` ouvre `/mcp` (coupe et rallume un serveur MCP d'essai déclaré dans `.mcp.json` du dossier d'essai), `/agents` (`@agent-…` dans le champ), `/context` (aussi par la jauge), `/cost`, `/status` et `/reload`, et vérifie qu'aucune ne part à Claude ; `reflexion` vérifie qu'il n'y a pas de choix de la réflexion sous le champ, puis joue ses trois valeurs par `reglages.json` du dossier de données à part (un calcul neuf à chaque fois) ; `autre-berger` montre en lecture seule un panneau d'agent d'un autre Berger ; `aller-retour`, en dernier, passe par « Ouvrir dans le terminal » et vérifie `claude --resume` dans un simple terminal ; `relance-berger` avec `garder`, puis, Berger relancé, avec `BERGER_SCENARIO_REPRENDRE=<space>` : le panneau d'agent revient seul dans son onglet avec sa conversation, son Claude est relancé dès qu'il est affiché, et le premier message la continue ; `direct` vérifie le texte écrit au fil de l'eau puis repris par le bloc du journal, sans double ; `arriere-plan` met une longue commande en arrière-plan par le bouton de sa ligne puis par ⌃B ; `image-directe` joint une image que Claude décrit sans outil ; `refus` pose une règle `deny` et vérifie le bandeau « Refusé automatiquement » ; `outils-artefacts` vérifie que les outils d'artifacts sont là ; `resume-sous-agent` montre le résumé d'un sous-agent sous son nom ; `retour` fait créer puis modifier un fichier en deux messages, revient au second par « Revenir ici » (code et conversation : fichier revenu, conversation coupée, message dans le champ), le renvoie, puis joue le double Échap avec « code » seul et « conversation » seule ; `demarrage` remplace le panneau par un panneau neuf et journalise le temps entre le clic sur le compte et la réponse, avec un Claude d'avance prêt ou, Berger lancé avec `BERGER_SANS_RESERVE=1`, sans) ; avec `terminal`, Claude Code est lancé dans le terminal du space et doit y rester un simple terminal (ni bascule ni vue agent, l'agent dans la colonne) ; l'adresse vient du document et chaque envoi est vérifié ; consomme un peu des limites de Claude); `BERGER_SCENARIO=reprise` (étapes 1 puis 2, avec un space de
  test et un dossier `berger-essai…`) vérifie ce qui revient au relancement ; voir
  `src/main/scenario.ts`. L'état des fichiers par workspace est dans
  `fichiers.json`, à côté de `workspaces.json`. Les workspaces de Berger sont dans
  `workspaces.json` du dossier de données : en garder une copie avant un essai. `BERGER_TRACE=1` journalise les changements d'état, les lancements, arrêts et relances des serveurs de langage,
  les écritures du document, les terminaux lancés et fermés, les `RESIZE` et le premier plan.
- Chaque panneau créé par Berger (découpage, nouvel onglet, nouveau space) montre d'abord un écran
  de choix (bloc `berger-nouveau` du document) : « Terminal » (choisi d'office, Entrée), ou
  « Agent » avec un bouton par compte de Claude Code. Un panneau d'agent (bloc `berger-agent`,
  props `compte`, `dossier`, `session`, `berger`) n'a aucun terminal : le processus principal
  pilote son Claude par l'Agent SDK (`src/main/agents-panneau.ts`, logique dans
  `src/hote/hote.ts`), lancé quand le panneau est affiché (ou au premier besoin) et arrêté avec Berger
  (un panneau neuf prend le Claude d'avance de son compte, `src/main/reserve-claude.ts`) ; il a l'adresse fictive
  `agent:<bloc>` dans la colonne et la vue agent. Seul le Berger dont le dossier de données porte
  le nom `props.berger` le pilote (l'autre le montre en lecture seule). Un Claude Code lancé dans
  un terminal reste un terminal ordinaire du core : pas de vue agent, pas de lecture de l'écran
  ni de frappe par Berger ; il est dans la colonne avec son état (rapports OSC 7501), ses sons et
  ses notifications. « Terminal = herdr-core, vue agent = Agent SDK ».
- Space de test : `hc run --bg --keep --no-parent --label herdr.space=spbergertest<hex>
--label herdr.tab=tbbergertest<hex> -- zsh` (l'app Herdr l'adopte, si elle tourne ; sinon `BERGER_SCENARIO_SPACE=nouveau` pour `cadre`). Jamais les spaces d'Antoine.
- Le format des échanges avec un terminal du core : `docs/notes/trames-herdr-core.md`.
- Mises à jour de herdr-core : Berger les annonce (Réglages → Mises à jour) ; `BERGER_VERSION_CORE=<x.y.z>`
  lui fait croire qu'il a cette version (« Mettre à jour » est alors simulé), `BERGER_REGLAGES=<rubrique>`
  ouvre les réglages sur une rubrique. Après une montée de version : skill `maj-herdr-core`
  (compare `hc schema` avec `docs/notes/hc-schema.json` par `node scripts/diff-schema-hc.mjs`).
- Nouvelle version de Claude Code : skill `maj-claude-code` (notes de version depuis la dernière
  vérifiée, `docs/notes/claude-code-verifiee.txt`, par `node scripts/notes-claude.mjs`).
