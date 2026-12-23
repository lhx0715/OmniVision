import { lookup } from 'node:dns/promises'
import { request as httpRequest } from 'node:http'
import { request as httpsRequest } from 'node:https'
import { isIPv4 } from 'node:net'
import ipaddr from 'ipaddr.js'
import { parseHTML } from 'linkedom'
import { Readability } from '@mozilla/readability'

const MAX_BYTES = 2 * 1024 * 1024
export class ImportError extends Error {}

export function publicAddress(address: string) {
  // 仅允许公网 IPv4，排除云平台保留的特殊地址。网络请求始终连接检查过的 IP。
  return isIPv4(address) && ipaddr.parse(address).range() === 'unicast' && address !== '168.63.129.16'
}

export function articleUrl(input: string): URL {
  const fail = new ImportError('请使用公开的 HTTP 或 HTTPS 网页地址，不支持本地地址、额外端口或登录信息。')
  if (input.length > 4096 || !URL.canParse(input)) throw fail
  const url = new URL(input)
  url.hash = ''
  if (!['http:', 'https:'].includes(url.protocol) || url.port || url.username || url.password) throw fail
  if (!/^[a-z0-9.-]+$/i.test(url.hostname) || !url.hostname.includes('.') ||
    /\.(internal|localhost|local|lan|home|test|invalid)\.?$/i.test(url.hostname) ||
    isIPv4(url.hostname) && !publicAddress(url.hostname)) throw fail
  return url
}

export function githubReadme(url: URL) {
  if (url.hostname !== 'github.com' && url.hostname !== 'www.github.com') return null
  const repo = /^\/([\w.-]+)\/([\w.-]+)\/?$/.exec(url.pathname)
  if (!repo) return null
  return new URL(`https://raw.githubusercontent.com/${repo[1]}/${repo[2].replace(/\.git$/, '')}/HEAD/README.md`)
}

interface Page {
  html?: string
  mime?: string
  location?: string
}

async function loadPage(url: URL, signal: AbortSignal, readme: boolean): Promise<Page> {
  const records = await lookup(url.hostname, { all: true, family: 4 })
  signal.throwIfAborted()
  // 部分桌面网络给所有域名分配 198.18/15 基准测试网段的虚拟地址。
  // 只对固定的 HTTPS 资料源允许这段映射，仍校验 TLS 主机名，不向任意域名开放。
  const proxySource = url.protocol === 'https:' &&
    ['raw.githubusercontent.com', 'en.wikipedia.org', 'zh.wikipedia.org', 'github.com'].includes(url.hostname)
  if (!records.length || !records.every(({address}) => publicAddress(address) || (proxySource && /^198\.1[89]\./.test(address)))) throw new ImportError('此地址不在允许访问的公网范围。')
  return new Promise<Page>((resolve, reject) => {
    const secure = url.protocol === 'https:'
    const get = secure ? httpsRequest : httpRequest
    const req = get({
      protocol: url.protocol,
      hostname: records[0].address,
      ...(secure && !isIPv4(url.hostname) && { servername: url.hostname }),
      path: url.pathname + url.search,
      agent: false, signal, method: 'GET',
      headers: {
        Host: url.host,
        Accept: readme ? 'text/plain' : 'text/html,text/plain,text/markdown,application/xhtml+xml',
        'User-Agent': 'OmniVision/1.0 ArticleReader',
        'Accept-Encoding': 'identity',
      },
    }, res => {
      const status = res.statusCode ?? 0
      if ([301, 302, 303, 307, 308].includes(status) && res.headers.location) {
        res.destroy()
        return resolve({ location: res.headers.location })
      }
      const type = res.headers['content-type'] || ''
      const mime = type.split(';')[0].trim().toLowerCase()
      if (status < 200 || status >= 300 || ![
        'text/plain', 'text/html', 'text/markdown', 'application/xhtml+xml', 'text/x-markdown',
        ...(readme ? ['application/octet-stream', 'application/vnd.github.raw+json'] : []),
      ].includes(mime)) {
        res.destroy()
        return reject(new ImportError('网页未提供可读取的正文。请粘贴内容，PDF 可下载后导入文件。'))
      }
      const oversized = () => { res.destroy(); reject(new ImportError('网页超过 2 MB，请粘贴需要的段落。')) }
      if (Number(res.headers['content-length']) > MAX_BYTES) return oversized()
      const chunks: Buffer[] = []
      let size = 0
      res.on('data', (chunk: Buffer) => {
        size += chunk.length
        if (size > MAX_BYTES) return oversized()
        chunks.push(chunk)
      })
      res.on('error', reject)
      res.on('end', () => {
        const buffer = Buffer.concat(chunks)
        const charset = /charset\s*=\s*["']?([\w-]+)/i.exec(type + ' ' + buffer.subarray(0, 2048).toString())?.[1]
        const decoder = new TextDecoder(charset && /^gb(?:2312|k|18030)$/i.test(charset) ? 'gb18030' : 'utf-8')
        resolve({ html: decoder.decode(buffer), mime })
      })
    })
    req.on('error', reject)
    req.end()
  })
}

export function articleContent(html: string, mime: string, titleHint: string) {
  let title = titleHint
  let text = html
  if (mime === 'text/html' || mime === 'application/xhtml+xml') {
    const { document } = parseHTML(html)
    for (const el of document.querySelectorAll('script,style,noscript,iframe,object,svg,canvas,form,nav,template,[hidden]')) el.remove()
    title = document.querySelector('meta[property="og:title"]')?.getAttribute('content') || document.title || document.querySelector('h1')?.textContent || title
    const fallback = (document.querySelector<HTMLElement>('article,main') || document.body)?.innerText || ''
    try {
      const article = new Readability(document as unknown as Document, { maxElemsToParse: 25_000, charThreshold: 100,
        serializer: node => (node as HTMLElement).innerText,
       }).parse()
      title = article?.title || title
      text = article?.content?.trim() || article?.textContent?.trim() || fallback
    } catch {
      text = fallback
    }
  }
  text = text.split(String.fromCharCode(0)).join('').replace(/\r\n?/g, '\n').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
  if (text.length < 15) throw new ImportError('没能提取到正文，可能需要登录或执行脚本。请手动粘贴。')
  if (text.length > 2_000_000) throw new ImportError('正文超过 200 万字，请分段导入。')
  return { title: title.trim().slice(0, 500), text }
}

export async function fetchArticle(input: string, signal: AbortSignal) {
  const original = articleUrl(input)
  const readme = githubReadme(original)
  let target = readme || original
  for (let redirects = 0; redirects <= 3; redirects++) {
    signal.throwIfAborted()
    const page = await loadPage(target, signal, Boolean(readme)).catch(error => {
      signal.throwIfAborted()
      if (error?.code !== 'ECONNRESET') throw error
      return loadPage(target, signal, Boolean(readme))
    })
    if (page.location) {
      // 重定向后按新目标重新解析 DNS、检查并锁定连接地址。
      target = articleUrl(new URL(page.location, target).href)
      continue
    }
    const url = readme ? original.href : target.href
    const titleHint = readme ? original.pathname.replace(/^\/|\/$/g, '') + ' · README' : target.hostname
    return { ...articleContent(page.html, page.mime, titleHint), url }
  }
  throw new ImportError('网页重定向次数过多，请粘贴最终地址或正文。')
}
