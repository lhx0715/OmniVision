import { ingestAssets } from './src/workbench/ingestAssets'
import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import tsconfigPaths from 'vite-tsconfig-paths'

export default defineConfig(({ mode }) => {
  const { PORT } = loadEnv(mode, process.cwd(), ['PORT'])
  const proxy = { '/api': { target: `http://127.0.0.1:${PORT || 3001}`, changeOrigin: true } }
  return {
    plugins: [react(), tsconfigPaths(), ingestAssets()],
    server: { proxy, open: process.env.OMNIVISION_OPEN === '1' },
    preview: { proxy },
  }
})
