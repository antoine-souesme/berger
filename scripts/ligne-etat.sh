#!/bin/sh
# Garde pour Berger ce que Claude Code donne à la ligne d'état (contexte et
# limites), un fichier par session. Appelé en arrière-plan par
# ~/.claude/statusline-command.sh : n'écrit rien sur la sortie.
umask 077
input=$(cat)
[ -n "$HOME" ] || exit 0
id=$(printf '%s' "$input" | jq -r '.session_id // empty' 2>/dev/null)
case "$id" in
  '' | *[!A-Za-z0-9-]*) exit 0 ;;
esac
dossier="$HOME/.cache/berger/etat"
mkdir -p "$dossier" || exit 0
tmp=$(mktemp "$dossier/.$id.XXXXXX") || exit 0
if printf '%s' "$input" > "$tmp"; then
  chmod 600 "$tmp" && mv -f "$tmp" "$dossier/$id.json"
else
  rm -f "$tmp"
fi
find "$HOME/.cache/berger/etat" -maxdepth 1 -type f -mtime +7 -delete 2>/dev/null
exit 0
