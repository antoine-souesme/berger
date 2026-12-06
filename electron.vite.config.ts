import { defineConfig } from 'electron-vite'

export default defineConfig({
  main: {
    build: {
      // L'hôte de Claude : un second point d'entrée, lancé par le shell d'un terminal.
      // Le SDK y est inclus pour que tout soit chargé au démarrage (Berger.app peut être
      // remplacé pendant qu'il tourne).
      externalizeDeps: { exclude: ['@anthropic-ai/claude-agent-sdk'] },
      rollupOptions: {
        input: { index: 'src/main/index.ts', hote: 'src/hote/index.ts' }
      }
    }
  },
  preload: {},
  renderer: {}
})
