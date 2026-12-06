import { defineConfig } from 'electron-vite'

export default defineConfig({
  main: {
    build: {
      // L'Agent SDK pilote les panneaux d'agent depuis le processus principal. Il est
      // inclus pour que tout soit chargé au démarrage (Berger.app peut être remplacé
      // pendant qu'il tourne).
      externalizeDeps: { exclude: ['@anthropic-ai/claude-agent-sdk'] }
    }
  },
  preload: {},
  renderer: {}
})
