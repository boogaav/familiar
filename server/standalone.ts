// Production server for the FAMILIAR pool: same agent API as the dev
// middleware, plus the built frontend from dist/. No Vite involved.
// Run: npm run build && node --experimental-strip-types server/standalone.ts
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { handleApi } from './api.ts'

const PORT = Number(process.env.PORT || 5199)
const DIST = path.join(process.cwd(), 'dist')

const MIME: Record<string, string> = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.json': 'application/json',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
}

http
  .createServer((req, res) => {
    if (req.url?.startsWith('/api/')) {
      handleApi(req, res).catch(() => {
        res.statusCode = 500
        res.end('{"error":"internal error"}')
      })
      return
    }
    const urlPath = (req.url ?? '/').split('?')[0]
    let file = path.normalize(path.join(DIST, urlPath === '/' ? 'index.html' : urlPath))
    if (!file.startsWith(DIST)) {
      res.statusCode = 403
      return res.end()
    }
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(DIST, 'index.html')
    res.setHeader('content-type', MIME[path.extname(file)] ?? 'application/octet-stream')
    fs.createReadStream(file).pipe(res)
  })
  .listen(PORT, () => {
    console.log(`FAMILIAR POOL up on http://localhost:${PORT} (state: .world-state.json)`)
  })
