# Dette technique

Registre des points mis de côté pendant l'exécution des plans. Un point y entre
quand il est identifié puis délibérément différé — pas quand il est corrigé.

Ce fichier n'est pas un historique : une entrée résolue en sort.

## Format

Une entrée par point, la plus récente en haut.

```markdown
### <titre court>

- **Bloc** : identifiant du bloc (`BLO-<n>`), ou `mission`.
- **Origine** : plan ou tâche d'où le point sort.
- **Ce qui est différé** : l'état courant, décrit tel quel.
- **Pourquoi** : la raison du report.
- **Ce qu'il faudrait faire** : la piste de correction, assez précise pour être reprise sans rouvrir l'analyse.
```

---


### Image jointe entre 3,75 et 5 Mo : peut-être trop grosse pour l'API

- **Bloc** : `mission`.
- **Origine** : plan `2026-12-06-agent-direct.md`, tâche 3.
- **Ce qui est différé** : une image jointe (png, jpeg, gif, webp) de moins de 5 Mo sur le disque part comme bloc image en base64 (`mediaImage` et `imagesAEnvoyer`, `src/shared/agent-fichiers.ts`), comme le fixe la spec. Le base64 grossit le fichier d'un tiers : une image de plus de 3,75 Mo dépasse peut-être la limite de taille de l'API, et le message échouerait alors en entier. Pas essayé avec une grande image.
- **Pourquoi** : la spec fixe le seuil à 5 Mo du fichier ; la vérification demandait une image réelle de cette taille.
- **Ce qu'il faudrait faire** : envoyer une image de 4,5 Mo dans un panneau d'agent ; si l'API la refuse, baisser le seuil de `IMAGE_MAX` à 3,75 Mo (ou réduire l'image avant l'envoi, comme Claude Code le fait).

### Jauges 5 h et semaine : API instable du SDK

- **Bloc** : `mission`.
- **Origine** : plan `2026-12-06-vue-agent-sdk.md`, tâche 4.
- **Ce qui est différé** : l'hôte lit les limites dans `rate_limit_event` et, au plus toutes les 5 min, dans `usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET` (`src/hote/hote.ts`, `releverContexte`). Le SDK annonce que cette API peut changer ou disparaître ; l'appel est protégé, les jauges disparaîtraient alors sans erreur.
- **Pourquoi** : `rate_limit_event` ne donne pas toujours le pourcentage ; c'est la seule source sûre sans lire l'écran.
- **Ce qu'il faudrait faire** : à chaque mise à jour du SDK (skill `maj-claude-code`), vérifier le nom et la forme de cette méthode ; passer à l'API stable dès qu'elle existe.


### Relance de Claude Code : options de lancement perdues

- **Bloc** : `mission`.
- **Origine** : plan `2026-12-04-maj-claude-code.md`, tâche 3.
- **Ce qui est différé** : la relance tape `claude --resume <session>` (avec le compte) ; les options du lancement d'origine (`--permission-mode`, `--model`…) ne sont pas reprises. Vu dans le scénario : le mode « Manuel » revient en « Auto » après relance.
- **Pourquoi** : la spec ne demande que la même session et le même compte.
- **Ce qu'il faudrait faire** : relire `foreground.argv` du terminal avant `/exit` et reprendre les options sûres (mode, modèle) dans `commandeReprise`.
