import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import * as legacy from 'vite'
import * as current from 'vite-hmr-test'
import { expect, it } from 'vitest'
import routerPlugin from '../../src/plugin-vite/index.ts'

const pkg = fileURLToPath(new URL('../../', import.meta.url))
const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'

// 使用真实的 WebRouter 与 auto-routes 接收模块，验证浏览器实际执行了更新回调。
const entry = `
import { createWebRouter, createMissingRoute } from '/src/core/index.ts'
import { routes, handleHotUpdate } from '/src/auto-routes/index.ts'
const router = createWebRouter({
  mode: "path",
  routes,
  onNotFound: target => createMissingRoute(() => '404', target),
  afterEach(to) {
    document.querySelector('main').textContent = to.matched.at(-1).component.default()
  }
})
handleHotUpdate(router)
window.openDoc = path => router.push(path)
window.hasDoc = path => !!router.matchRoute({ index: path })
`

for (const vite of [legacy, current]) {
  it(
    'Vite ' + vite.version + ' 新增、改名和删除正在浏览的文档无需刷新',
    async () => {
      const root = mkdtempSync(join(pkg, 'test-temp-browser-'))
      const docs = join(root, 'docs')
      const oldDir = join(docs, 'form/checkbox')
      const newDir = join(docs, 'form/radio')
      const oldUrl = '/components/form/checkbox'
      const newUrl = '/components/form/radio'
      let server, browser
      try {
        mkdirSync(docs)
        writeFileSync(join(docs, 'index.md'), 'Home')
        writeFileSync(
          join(root, 'index.html'),
          '<main></main><script type="module" src="/entry.js"></script>'
        )
        writeFileSync(join(root, 'entry.js'), entry)
        server = await vite.createServer({
          root,
          configFile: false,
          logLevel: 'error',
          define: { __VITARX_DEV__: 'true', __VITARX_SSR__: 'false' },
          resolve: { alias: { '/src': join(pkg, 'src') } },
          server: { host: '127.0.0.1', port: 0, fs: { allow: [process.cwd()] } },
          optimizeDeps: { include: ['vitarx'] },
          plugins: [
            routerPlugin({
              root,
              dts: false,
              pages: [{ dir: 'docs', prefix: '/components', group: true, include: ['**/*.md'] }],
              transform: () => 'export default function Doc() {}',
              importMode: ({ filePath }) =>
                '() => ' + JSON.stringify(readFileSync(filePath, 'utf8'))
            })
          ]
        })
        await server.listen()
        browser = await chromium.launch({
          executablePath: process.env.CHROME_BIN || (existsSync(chrome) ? chrome : undefined)
        })
        const page = await browser.newPage()
        const errors = []
        page.on('pageerror', error => errors.push(error.message))
        page.on('console', msg => {
          if (msg.type() === 'error') console.error(msg.text())
        })
        let navigations = 0
        page.on('request', req => {
          if (req.isNavigationRequest()) navigations++
        })
        const content = text =>
          page.locator('main').getByText(text, { exact: true }).waitFor({ timeout: 5000 })
        const has = (path, expected) =>
          page.waitForFunction(
            ([path, expected]) => window.hasDoc(path) === expected,
            [path, expected],
            { timeout: 5000 }
          )
        const open = path =>
          page.evaluate(async path => {
            await window.openDoc(path)
          }, path)
        await page.goto(new URL('/components', server.resolvedUrls.local[0]).href)
        await content('Home')
        await page.evaluate(() => {
          window.documentIdentity = 42
        })
        mkdirSync(oldDir, { recursive: true })
        writeFileSync(join(oldDir, 'index.md'), 'Choice')
        await has(oldUrl, true)
        await open(oldUrl)
        await content('Choice')
        renameSync(oldDir, newDir)
        await has(newUrl, true)
        await has(oldUrl, false)
        await content('404')
        await open(newUrl)
        await content('Choice')
        rmSync(newDir, { recursive: true })
        await has(newUrl, false)
        await content('404')
        expect(new URL(page.url()).pathname).toBe(newUrl)
        mkdirSync(newDir)
        writeFileSync(join(newDir, 'index.md'), 'Restored')
        await content('Restored')
        await open('/components')
        await content('Home')
        expect(await page.evaluate(() => window.documentIdentity)).toBe(42)
        expect(navigations).toBe(1)
        expect(errors).toEqual([])
      } finally {
        await browser?.close()
        await server?.close()
        rmSync(root, { recursive: true, force: true })
      }
    },
    30000
  )
}
