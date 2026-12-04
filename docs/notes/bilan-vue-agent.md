# Bilan de la vue agent

Vu marcher dans l'application de développement, par le scénario `agent`
(Claude Code 2.1.335, herdr-core 0.1.23), dans un space de test :

- bascule, message, autorisation, même message dans le terminal ; Claude fermé
  pendant un envoi : rien dans le shell, le message revient ;
- image déposée (« été b.png ») reçue par Claude, pastilles gardées ;
- les deux comptes lancés depuis l'écran de départ, boutons inactifs avec un
  texte commencé ;
- jauges réelles, vieillies (grisées), abîmées (absentes) ;
- sous-agent : liste, conversation, retour ;
- vue par défaut à chaud, polices, rubrique des réglages ;
- animations à plusieurs instants, en pause en arrière-plan, coupées par le réglage.

Testé ou écrit, mais pas vu dans l'application : le trombone et le collage d'une
image, une question à cases à cocher, l'arrêt d'un tour, `/clear`, la réduction
des animations demandée par macOS, l'échec d'un outil (tremblement).

À savoir :

- `terminal.send` attend que le terminal soit calme avant de taper : sans
  surveillance, un message partait dans le shell si Claude se fermait entre-temps
  (vérifié). `if` ne connaît que `idle` et `working` : pour `done`, Berger coupe
  la connexion de l'envoi, ce qui l'annule (vérifié).
- `claude` sans variable ouvre bien le compte `~/.claude` (vérifié).
- Le premier essai du scénario a tapé une commande dans une session d'Antoine :
  l'adresse venait de la page, avant que le space de test soit affiché. Depuis,
  elle vient du document, chaque envoi est vérifié et `BERGER_DONNEES` est exigé.
