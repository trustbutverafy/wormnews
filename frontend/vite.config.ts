import { defineConfig } from 'vite'
import { resolve } from 'path'
import wormContent from './plugins/vite-plugin-worm-content.js'

export default defineConfig({
  plugins: [wormContent()],
  build: {
    target: 'es2022',
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
      },
    }
  },
  server: {
    port: 3000,
    open: true,
  },
  preview: {
    port: 3000,
  },
})
