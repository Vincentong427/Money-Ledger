import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { createServer } from 'node:http'
import { extname, isAbsolute, relative, resolve } from 'node:path'
const root = resolve('dist')
const mime = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.gz': 'application/gzip' }

const server = createServer(async (request, response) => {
  try {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      response.writeHead(405, { Allow: 'GET, HEAD' }).end()
      return
    }
    const pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname)
    const file = resolve(root, '.' + (pathname === '/' ? '/index.html' : pathname))
    const path = relative(root, file)
    if (isAbsolute(path) || path.startsWith('..')) throw new Error('Outside build')
    const info = await stat(file)
    if (!info.isFile()) throw new Error('Missing file')
    response.writeHead(200, { 'Content-Type': mime[extname(file)] ?? 'application/octet-stream', 'X-Content-Type-Options': 'nosniff' })
    if (request.method === 'HEAD') response.end()
    else createReadStream(file).on('error', () => response.destroy()).pipe(response)
  } catch {
    response.writeHead(404).end('Run npm run build before previewing.')
  }
})
const portFlag = process.argv.indexOf('--port')
const port = portFlag >= 0 ? process.argv[portFlag + 1] : process.env.PORT
server.listen(Number(port ?? 4317), '127.0.0.1', () => {
  console.log('Money Ledger at http://127.0.0.1:' + server.address().port)
})
