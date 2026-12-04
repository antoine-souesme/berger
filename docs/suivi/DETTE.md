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


### Relance de Claude Code : options de lancement perdues

- **Bloc** : `mission`.
- **Origine** : plan `2026-12-04-maj-claude-code.md`, tâche 3.
- **Ce qui est différé** : la relance tape `claude --resume <session>` (avec le compte) ; les options du lancement d'origine (`--permission-mode`, `--model`…) ne sont pas reprises. Vu dans le scénario : le mode « Manuel » revient en « Auto » après relance.
- **Pourquoi** : la spec ne demande que la même session et le même compte.
- **Ce qu'il faudrait faire** : relire `foreground.argv` du terminal avant `/exit` et reprendre les options sûres (mode, modèle) dans `commandeReprise`.
