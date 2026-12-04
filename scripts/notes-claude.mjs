// Les notes de version de Claude Code publiées depuis la dernière version vérifiée
// pour la vue agent (docs/notes/claude-code-verifiee.txt) jusqu'à la version installée.
// Marque d'un « ★ » les lignes qui touchent à ce que la vue agent lit ou imite.
// Usage : node scripts/notes-claude.mjs [depuis] [jusqu'à]
import { readFileSync, readlinkSync } from 'fs'
import { homedir } from 'os'
import { join } from 'path'

const racine = new URL('..', import.meta.url).pathname
const NOTES = 'https://raw.githubusercontent.com/anthropics/claude-code/main/CHANGELOG.md'
const nombres = (v) => v.split('.').map(Number)
const avant = (a, b) => {
  const [x, y] = [nombres(a), nombres(b)]
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] < y[i]
  return false
}

const depuis = process.argv[2] ?? readFileSync(join(racine, 'docs/notes/claude-code-verifiee.txt'), 'utf8').trim()
let jusqua = process.argv[3]
if (!jusqua) {
  try {
    jusqua = readlinkSync(join(homedir(), '.local/bin/claude')).split('/').pop()
  } catch {
    jusqua = null
  }
}

// Ce que la vue agent lit (journal, sessions, ligne d'état, réglages) ou imite (écran, commandes).
const SUJETS = new RegExp(
  '\\b(' + [
    'transcripts?', 'jsonl', 'sessions?', 'status ?line', 'subagents?', 'background', 'tasks?', 'todos?',
    '/resume', '/clear', '/restart', '/compact', 'compaction', '/permissions', 'permission prompts?',
    'settings\\.local\\.json', 'permission modes?', 'plan mode', 'auto mode', 'accept edits', '/model',
    'models?', 'effort', 'suggestions?', 'queue[ds]?', 'images?', 'paste[ds]?', 'artifacts?',
    'AskUserQuestion', 'questions?', 'diffs?', 'tool results?', 'thinking', 'skills?', 'slash commands?',
    'usage limits?', 'rate limits?', 'context window', 'interrupt', 'Esc', 'prompt input', 'MultiEdit',
    'Bash', 'Edit', 'Write', 'TodoWrite', 'Task'
  ].join('|') + ')\\b',
  'i'
)

const texte = await (await fetch(NOTES)).text()
const sections = []
let courante = null
for (const ligne of texte.split('\n')) {
  const m = /^## (\d+\.\d+\.\d+)/.exec(ligne)
  if (m) {
    courante = { version: m[1], lignes: [] }
    sections.push(courante)
  } else if (courante && ligne.startsWith('- ')) courante.lignes.push(ligne.slice(2))
}

const gardees = sections.filter((s) => avant(depuis, s.version) && (!jusqua || !avant(jusqua, s.version)))
console.log(`Claude Code ${depuis} (vérifiée) → ${jusqua ?? '?'} (installée) ; dernière publiée : ${sections[0]?.version ?? '?'}`)
if (!gardees.length) console.log('Aucune version à lire.')
for (const s of gardees.reverse()) {
  console.log(`\n## ${s.version}`)
  for (const l of s.lignes) console.log(`${SUJETS.test(l) ? '★' : ' '} ${l}`)
}
