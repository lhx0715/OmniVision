import type { Worker as OcrWorker } from 'tesseract.js'
import { subtitleText } from './ingestText'

type Progress = (stage: string) => void
export const media = ['mp4','mp3','m4a','webm','ogg','wav','flac','mpeg','mpga']
export const accepted = ['pdf','docx','txt','md','markdown','csv','srt','vtt','png','jpg','jpeg','webp','bmp', ...media]
export const extension = (file: File) => file.name.toLowerCase().split('.').at(-1)
export const maxCharacters = 2_000_000

async function textFile(file: File) {
  const bytes = new Uint8Array(await file.arrayBuffer())
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes)
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes)
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes) }
  catch { return new TextDecoder('gb18030').decode(bytes) }
}

async function word(file: File) {
  // 只读取正文 XML，不解析宏、外部引用或嵌入对象。
  const { unzipSync } = await import('fflate')
  const path = 'word/document.xml'
  const archive = unzipSync(new Uint8Array(await file.arrayBuffer()), {
    filter: entry => {
      if (entry.name !== path) return false
      if (entry.originalSize > 16 * 1024 * 1024) throw new Error('Word 正文过大，请拆分文件。')
      return true
    },
  })
  const xml = new TextDecoder().decode(archive[path])
  if (!xml || /<!DOCTYPE/i.test(xml)) throw new Error('无法读取 Word 正文，请确认文件为未加密的 DOCX。')
  const doc = new DOMParser().parseFromString(xml, 'application/xml')
  if (doc.querySelector('parsererror')) throw new Error('Word 正文格式损坏。')
  return Array.from(doc.getElementsByTagNameNS('*', 'p')).map(p =>
    Array.from(p.getElementsByTagNameNS('*', 't')).map(item => item.textContent).join(''),
  ).filter(Boolean).join('\n')
}

async function createOcr(progress: Progress, signal: AbortSignal) {
  progress('加载本地中英文识别引擎')
  const [tesseract, { default: workerPath }, { default: core }] = await Promise.all([
    import('tesseract.js'),
    import('tesseract.js/dist/worker.min.js?url'),
    import('tesseract.js-core/tesseract-core-lstm.wasm.js?url'),
  ])
  signal.throwIfAborted()
  // 训练数据、WASM 和 Web Worker 一并自托管，图片无需发送到服务器或第三方。
  const instance = await tesseract.createWorker('chi_sim+eng', tesseract.OEM.LSTM_ONLY, {
    workerPath, langPath: '/assets/ocr', corePath: core.split('?')[0], workerBlobURL: false, cacheMethod: 'none',
    logger: m => {
      if (!signal.aborted && m.status === 'recognizing text') progress('本地识别文字 ' + Math.round(100 * m.progress) + '%')
    },
    errorHandler: () => { /* 识别异常通过 recognize 的 Promise 返回 */ },
  })
  if (signal.aborted) { await instance.terminate(); signal.throwIfAborted() }
  return instance
}

async function imageCanvas(file: File) {
  const bitmap = await createImageBitmap(file)
  try {
    if (bitmap.width * bitmap.height > 36_000_000) throw new Error('图片像素过多，请裁剪后重试。')
    const ratio = Math.min(2, 3000 / Math.max(bitmap.width, bitmap.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(bitmap.width * ratio)
    canvas.height = Math.round(bitmap.height * ratio)
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = 'white'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    return canvas
  } finally {
    bitmap.close()
  }
}

async function pdfText(file: File, progress: Progress, signal: AbortSignal, recognize: (canvas: HTMLCanvasElement) => Promise<string>) {
  const [{ default: src }, { default: worker }] = await Promise.all([
    import('pdfjs-dist/build/pdf.min.mjs?url'), import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
  ])
  const pdf = await import(/* @vite-ignore */ src) as typeof import('pdfjs-dist')
  pdf.GlobalWorkerOptions.workerSrc = worker
  const job = pdf.getDocument({ data: await file.arrayBuffer(), isEvalSupported: false, useWasm: false })
  let encrypted = false
  const stop = () => { void job.destroy().catch(() => {}) }
  job.onPassword = () => { encrypted = true; stop() }
  signal.addEventListener('abort', stop, {once:true})
  try {
    const doc = await job.promise
    if (doc.numPages > 500) throw new Error('PDF 超过 500 页，请先拆分。')
    const pages: string[] = []
    let n = 0
    for (let pageNum = 1; pageNum <= doc.numPages; pageNum++) {
      signal.throwIfAborted()
      progress(`提取 PDF 第 ${pageNum} / ${doc.numPages} 页`)
      const page = await doc.getPage(pageNum)
      const content = await page.getTextContent()
      let text = ''
      for (const piece of content.items) {
        if (!('str' in piece)) continue
        text += piece.str + (piece.hasEOL ? '\n' : ' ')
      }
      if (!text.trim()) {
        const size = page.getViewport({ scale: 1 })
        const viewport = page.getViewport({ scale: Math.min(2.25, 2500 / Math.max(size.width, size.height)) })
        const canvas = document.createElement('canvas')
        canvas.width = viewport.width
        canvas.height = viewport.height
        await page.render({ canvas, viewport }).promise
        text = await recognize(canvas)
      }
      page.cleanup()
      if (!text.trim()) continue
      n += text.length
      if (n > maxCharacters) throw new Error('PDF 正文超过 200 万字，请拆分文件。')
      pages.push(`〔第 ${pageNum} 页〕\n${text.trim()}`)
    }
    return pages.join('\n\n')
  } catch (err) {
    if (encrypted) throw new Error('PDF 已加密，请解锁后导入。')
    throw err
  } finally {
    signal.removeEventListener('abort', stop)
    if (!signal.aborted && !encrypted) await job.destroy().catch(() => {})
  }
}

interface Options {
  transcribe: boolean
  mediaLimit: number
  signal: AbortSignal
  progress: Progress
}

export async function readFile(file: File, {transcribe, mediaLimit, signal, progress}: Options) {
  const ext = extension(file)
  if (!accepted.includes(ext)) throw new Error(ext === 'doc' ? '请先用 Word 另存为 DOCX。' : '暂不支持此文件格式。')
  const isMedia = media.includes(ext)
  const limit = isMedia ? mediaLimit : 32
  if (file.size > limit * 1024 * 1024) throw new Error(`文件超过 ${limit} MB，请拆分后导入。`)
  if (isMedia) {
    if (!transcribe) throw new Error('转录尚未开启。可改为导入 SRT 或 VTT 字幕。')
    progress('上传至已配置的转录服务')
    const res = await fetch('/api/ingest/transcribe?ext=' + ext, {
      method:'POST', body:file, signal:AbortSignal.any([signal, AbortSignal.timeout(130000)]),
      headers:{'Content-Type':'application/octet-stream','X-Transcribe-Consent':'yes'},
    })
    const result = await res.json().catch(() => ({}))
    if (!res.ok || !result.text) throw new Error(result.error || '转录失败，请检查媒体格式及服务配置。')
    return String(result.text)
  }
  if (ext === 'docx') return word(file)
  if (['md','markdown','csv','txt','vtt','srt'].includes(ext)) {
    const raw = await textFile(file)
    return ['vtt','srt'].includes(ext) ? subtitleText(raw) : raw
  }

  const timeout = AbortSignal.timeout(ext === 'pdf' ? 600_000 : 90_000)
  signal = AbortSignal.any([signal, timeout])
  let worker: OcrWorker | undefined
  async function recognize(canvas: HTMLCanvasElement) {
    signal.throwIfAborted()
    worker ??= await createOcr(progress, signal)
    const result = await worker.recognize(canvas)
    return result.data.text.replace(/(\p{Script=Han})[ \t]+(?=\p{Script=Han})/gu, '$1')
  }
  let stop: () => void
  try {
    const task = ext === 'pdf' ? pdfText(file, progress, signal, recognize) : imageCanvas(file).then(recognize)
    const cancelled = new Promise<never>((_, reject) => {
      stop = () => reject(signal.reason)
      signal.addEventListener('abort', stop, {once:true})
    })
    return await Promise.race([cancelled, task])
  } catch (error) {
    if (timeout.aborted) throw new Error('识别超时，请减小图片或拆分文件后重试。')
    throw error
  } finally {
    signal.removeEventListener('abort', stop)
    await worker?.terminate()
  }
}
