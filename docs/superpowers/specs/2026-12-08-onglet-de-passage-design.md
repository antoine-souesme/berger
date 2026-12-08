# Onglet de passage (comme l'aperçu de VS Code)

## Pourquoi

Chaque fichier ouvert d'un clic ajoute un onglet : en parcourant l'explorateur, la barre se
remplit de fichiers qu'Antoine n'a fait que regarder. Comme dans VS Code, un clic ouvre le fichier
dans un onglet « de passage », que le clic suivant remplace ; on ne garde que ce qu'on choisit
de garder.

## Comportement

- Un seul onglet de passage par workspace, son titre en italique.
- Ouvrent en onglet de passage : le clic simple sur un fichier de l'explorateur, et ⌘P.
- Ouvrent un onglet gardé (comme aujourd'hui) : ⌘-clic sur un chemin dans un terminal, F12,
  liens du panneau d'agent, réglages, glisser-déposer, ⌘N (« Sans titre » est toujours gardé).
- Ouvrir en passage un fichier qui a déjà un onglet (gardé ou de passage) l'affiche, sans rien
  changer. Sinon le nouveau fichier prend la place de l'onglet de passage (même position dans la
  barre) ; s'il n'y en a pas, il s'ajoute à la fin des ouverts.
- L'onglet de passage devient gardé (titre droit) quand : on double-clique sur l'onglet ; on
  double-clique sur le fichier dans l'explorateur ; le fichier est modifié dans l'éditeur ; on le
  tire pour le déplacer ; on l'épingle ; une ouverture « gardée » vise ce fichier.
- Fermer l'onglet de passage : il n'y a plus d'onglet de passage.
- L'onglet de passage revient tel quel au relancement de Berger (retenu dans `fichiers.json`).
- Un fichier renommé ou déplacé reste l'onglet de passage ; un fichier supprimé disparaît.

## Hors périmètre

Pas de réglage pour couper l'onglet de passage. Rien ne change pour les onglets de terminaux.

## Approches

Une seule raisonnable : un champ `passage` (au plus un chemin, rangé dans une liste pour profiter
des règles communes : lecture, déplacements, comparaison) dans l'état des fichiers de chaque
workspace (`src/shared/etat-fichiers.ts`). Le fichier de passage reste aussi dans `ouverts`, ce
qui garde sa place dans la barre. Les règles (ouvrir en passage, garder, fermer, épingler,
déplacer, retirer les absents) sont pures et testées. Un état à part dans l'interface, non retenu,
aurait perdu l'onglet au relancement et dupliqué les règles.

## Laissé au constructeur

Le modèle de l'éditeur du fichier remplacé est libéré comme à une fermeture (il n'est jamais
modifié, puisqu'une modification le rend gardé). Un scénario de développement
(`BERGER_SCENARIO=passage` avec un dossier `berger-essai…`) joue clic, clic, double clic,
modification et relit la barre.
