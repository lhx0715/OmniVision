import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import type { Plugin } from 'vite'

// Tesseract 的语言加载器固定请求 <langPath>/<code>.traineddata.gz。
// 开发模式和生产构建使用同一路径，按需加载，完全避免向外部 CDN 发送请求。
export function ingestAssets(): Plugin {
  const require = createRequire(import.meta.url)
  const language = new Map(['chi_sim','eng'].map(code => [
    'assets/ocr/' + code + '.traineddata.gz',
    require.resolve(`@tesseract.js-data/${code}/4.0.0_best_int/${code}.traineddata.gz`),
  ]))
  return {
    name: 'omnivision-ocr',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const asset = language.get(req.url?.slice(1).split('?')[0])
        if (!asset) return next()
        res.setHeader('Content-Type', 'application/octet-stream')
        res.end(readFileSync(asset))
      })
    },
    generateBundle() {
      for (const [fileName, path] of language) {
        this.emitFile({ type:'asset', fileName, source:readFileSync(path) })
      }
    },
  }
}
