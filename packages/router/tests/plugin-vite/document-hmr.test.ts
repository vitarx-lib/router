import { renameSync, rmSync } from 'node:fs'
import { createServer } from 'vite'
import { expect, it, vi } from 'vitest'
import routerPlugin, { VIRTUAL_ROUTES_ID } from '../../src/plugin-vite/index.js'
import { createTestHelpers } from '../file-router/testUtils.js'

it('同一个 Vite 开发服务器实时更新新增、重命名和删除的文档目录', async () => {
  const { tempDir, createFile, resolvePath, cleanupTestDir } = createTestHelpers('document-hmr')
  createFile('docs/index.md', '# 首页')
  createFile(
    'entry.js',
    `import routes from '${VIRTUAL_ROUTES_ID}'; export default routes
    if (import.meta.hot) import.meta.hot.accept('${VIRTUAL_ROUTES_ID}', () => {})`
  )
  const server = await createServer({
    root: tempDir,
    configFile: false,
    server: {
      middlewareMode: true,
      hmr: { host: '127.0.0.1', port: 0 },
      watch: { usePolling: true, interval: 40 }
    },
    optimizeDeps: { noDiscovery: true },
    plugins: [
      routerPlugin({
        root: tempDir,
        dts: false,
        pages: [{ dir: 'docs', prefix: '/components', group: true, include: ['**/*.md'] }],
        transform: () => 'export default function Doc() { return null }'
      })
    ]
  })
  try {
    // 建立真实的导入关系，后续请求必须依靠 HMR 使 Vite 的虚拟模块缓存失效。
    const send = vi.spyOn(server.environments.client.hot, 'send')
    const entry = await server.transformRequest('/entry.js')
    // 消息必须命中 Vite 在浏览器端注册的依赖键，不能固定为某个版本的 URL 编码。
    const accepted = entry?.code.match(/import\.meta\.hot\.accept\(\s*("(?:[^"\\]|\\.)*")/)
    if (!accepted) throw new Error('未找到客户端热更新依赖')
    const acceptedPath: string = JSON.parse(accepted[1])
    expect(acceptedPath).toContain(VIRTUAL_ROUTES_ID)
    async function routes() {
      const mod = await server.transformRequest(VIRTUAL_ROUTES_ID)
      const code = mod?.code
      expect(code?.match(/path: "\/components"/g)).toHaveLength(1)
      return code
    }
    await vi.waitFor(() =>
      expect(server.watcher.getWatched()[resolvePath('docs')]).toContain('index.md')
    )
    const initial = await routes()
    createFile('docs/form/checkbox/index.md', '# 复选框')
    await vi.waitFor(async () => expect(await routes()).toContain('path: "checkbox"'), {
      timeout: 5000
    })
    renameSync(resolvePath('docs/form/checkbox'), resolvePath('docs/form/radio'))
    await vi.waitFor(
      async () => {
        const code = await routes()
        expect(code).toContain('path: "radio"')
        expect(code).not.toContain('checkbox')
      },
      { timeout: 5000 }
    )
    rmSync(resolvePath('docs/form/radio'), { recursive: true })
    await vi.waitFor(async () => expect(await routes()).toBe(initial), { timeout: 5000 })
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'update',
        updates: expect.arrayContaining([
          expect.objectContaining({
            path: '/entry.js',
            acceptedPath
          })
        ])
      })
    )
  } finally {
    await server.close()
    cleanupTestDir()
  }
})
