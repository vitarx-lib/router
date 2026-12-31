/**
 * @fileoverview 路由增量更新器测试
 *
 * 测试 route-updater 模块的增量操作：
 * - 添加页面（addPage）
 * - 移除页面（removePage）
 * - 更新页面（updatePage）
 * - 辅助文件移除（removeAuxiliaryFile）
 * - 文件变化处理（handleChange）
 * - Bug 修复验证
 */
import { renameSync, rmSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { FileRouter, type RouteNode } from '../../../src/file-router/index.js'
import { createTestHelpers } from '../testUtils.js'

const { tempDir, createTestDir, cleanupTestDir, createFile, resolvePath } =
  createTestHelpers('file-router-updater')

describe('file-router/manager/route-updater', () => {
  beforeEach(() => {
    createTestDir()
  })

  afterEach(() => {
    cleanupTestDir()
  })

  describe('动态页面管理', () => {
    it('应该正确添加页面文件', () => {
      createFile('src/pages/index.tsx', 'export default function Home() { return null }')

      const router = new FileRouter({
        root: tempDir,
        pages: 'src/pages'
      })

      createFile('src/pages/new.tsx', 'export default function New() { return null }')
      const result = router.addPage(resolvePath('src/pages/new.tsx'))

      expect(result).toBe(true)
      expect(router.fileMap.has(resolvePath('src/pages/new.tsx'))).toBe(true)
      const paths = router.nodeTree.map(n => n.path)
      expect(paths).toContain('/new')
    })

    it('添加非页面文件应该返回 false', () => {
      createFile('src/pages/index.tsx', 'export default function Home() { return null }')

      const router = new FileRouter({
        root: tempDir,
        pages: 'src/pages'
      })

      createFile('src/utils/helper.ts', 'export function helper() { return true }')
      const result = router.addPage(resolvePath('src/utils/helper.ts'))

      expect(result).toBe(false)
    })

    it('应该正确移除页面文件', () => {
      createFile('src/pages/test.tsx', 'export default function Test() { return null }')
      const router = new FileRouter({
        root: tempDir,
        pages: 'src/pages'
      })

      const filePath = resolvePath('src/pages/test.tsx')
      expect(router.fileMap.has(filePath)).toBe(true)
      expect(router.nodeTree.length).toBe(1)

      const result = router.removePage(filePath)

      expect(result).toBe(true)
      expect(router.fileMap.has(filePath)).toBe(false)
      expect(router.nodeTree.length).toBe(0)
    })

    it('移除不存在的文件应该返回 false', () => {
      createFile('src/pages/index.tsx', 'export default function Home() { return null }')

      const router = new FileRouter({
        root: tempDir,
        pages: 'src/pages'
      })

      const result = router.removePage('/non/exist/file.tsx')

      expect(result).toBe(false)
    })

    it('应该正确更新页面文件', () => {
      createFile('src/pages/index.tsx', 'export default function Home() { return null }')
      const router = new FileRouter({
        root: tempDir,
        pages: 'src/pages'
      })

      const filePath = resolvePath('src/pages/index.tsx')

      createFile(
        'src/pages/index.tsx',
        `
        definePage({ name: 'home' })
        export default function Home() { return null }
      `
      )

      const result = router.updatePage(filePath)

      expect(result).toBe(true)
    })

    it('更新不存在的文件应该自动添加', () => {
      createFile('src/pages/index.tsx', 'export default function Home() { return null }')

      const router = new FileRouter({
        root: tempDir,
        pages: 'src/pages'
      })

      createFile('src/pages/new.tsx', 'export default function New() { return null }')
      const filePath = resolvePath('src/pages/new.tsx')
      const result = router.updatePage(filePath)

      expect(result).toBe(true)
      expect(router.fileMap.has(filePath)).toBe(true)
      const paths = router.nodeTree.map(n => n.path)
      expect(paths).toContain('/new')
    })

    it('添加页面到子目录应添加到父级 children', () => {
      createFile('src/pages/index.tsx', 'export default function Home() { return null }')
      createFile('src/pages/user/list.tsx', 'export default function UserList() { return null }')

      const router = new FileRouter({
        root: tempDir,
        pages: 'src/pages'
      })

      const userDir = router.nodeTree.find(n => n.path === '/user')
      expect(userDir).toBeDefined()

      createFile('src/pages/user/profile.tsx', 'export default function Profile() { return null }')
      const result = router.addPage(resolvePath('src/pages/user/profile.tsx'))

      expect(result).toBe(true)
      expect(router.fileMap.has(resolvePath('src/pages/user/profile.tsx'))).toBe(true)
      expect(userDir!.children?.size).toBeGreaterThan(1)
    })

    it('移除子目录页面应从父级 children 中移除', () => {
      createFile('src/pages/index.tsx', 'export default function Home() { return null }')
      createFile('src/pages/user/profile.tsx', 'export default function Profile() { return null }')

      const router = new FileRouter({
        root: tempDir,
        pages: 'src/pages'
      })

      const profilePath = resolvePath('src/pages/user/profile.tsx')
      const userDir = router.nodeTree.find(n => n.path === '/user')
      expect(userDir).toBeDefined()
      expect(userDir!.children?.size).toBe(1)

      const result = router.removePage(profilePath)

      expect(result).toBe(true)
      expect(router.fileMap.has(profilePath)).toBe(false)
      expect(userDir!.children?.size).toBe(0)
    })
  })

  describe('目录排除（增量更新与全量扫描一致性）', () => {
    it('被排除目录内新增文件不应注册路由（精确目录名规则）', () => {
      createFile('src/pages/index.tsx', 'export default function Home() { return null }')

      const router = new FileRouter({
        root: tempDir,
        pages: { dir: 'src/pages', exclude: ['components'] }
      })

      // 目录名形态的规则无尾随 /**，文件级 exclude 匹配不到目录内的文件，
      // 必须由目录级排除拦截（否则 dev 期间产生全量扫描会剪枝的幽灵路由）
      createFile('src/pages/components/new.tsx', 'export default function New() { return null }')
      const result = router.addPage(resolvePath('src/pages/components/new.tsx'))

      expect(result).toBe(false)
      expect(router.fileMap.has(resolvePath('src/pages/components/new.tsx'))).toBe(false)
      expect(router.nodeTree.map(n => n.path)).toEqual(['/'])
    })

    it('祖先目录被排除时深层文件不应注册路由', () => {
      createFile('src/pages/index.tsx', 'export default function Home() { return null }')

      // 目录名形态规则只命中 'admin/components' 自身，深层文件
      // 'admin/components/sub/new.tsx' 的拦截完全依赖祖先链逐级检查
      const router = new FileRouter({
        root: tempDir,
        pages: { dir: 'src/pages', exclude: ['admin/components'] }
      })

      createFile(
        'src/pages/admin/components/sub/new.tsx',
        'export default function New() { return null }'
      )
      const filePath = resolvePath('src/pages/admin/components/sub/new.tsx')
      const result = router.updatePage(filePath)

      expect(result).toBe(false)
      expect(router.fileMap.has(filePath)).toBe(false)
      expect(router.nodeTree.map(n => n.path)).toEqual(['/'])
    })

    it('默认排除规则下点目录内新增文件不应注册路由', () => {
      createFile('src/pages/index.tsx', 'export default function Home() { return null }')

      const router = new FileRouter({
        root: tempDir,
        pages: 'src/pages'
      })

      // 默认 exclude 的 '**/.*' 只匹配单段点路径，拦不住 '.cache/index.tsx'，
      // 依赖目录级排除命中 '.cache' 目录自身
      createFile('src/pages/.cache/new.tsx', 'export default function New() { return null }')
      const filePath = resolvePath('src/pages/.cache/new.tsx')
      const result = router.addPage(filePath)

      expect(result).toBe(false)
      expect(router.fileMap.has(filePath)).toBe(false)
      expect(router.nodeTree.map(n => n.path)).toEqual(['/'])
    })

    it('未命中排除规则的目录内新增文件应正常注册', () => {
      createFile('src/pages/index.tsx', 'export default function Home() { return null }')

      const router = new FileRouter({
        root: tempDir,
        pages: { dir: 'src/pages', exclude: ['components'] }
      })

      createFile('src/pages/user/new.tsx', 'export default function New() { return null }')
      const result = router.addPage(resolvePath('src/pages/user/new.tsx'))

      expect(result).toBe(true)
      expect(router.fileMap.has(resolvePath('src/pages/user/new.tsx'))).toBe(true)
    })
  })

  describe('文件变化处理', () => {
    it('应该正确处理文件添加事件', () => {
      createFile('src/pages/index.tsx', 'export default function Home() { return null }')

      const router = new FileRouter({
        root: tempDir,
        pages: 'src/pages'
      })

      createFile('src/pages/new.tsx', 'export default function New() { return null }')
      const filePath = resolvePath('src/pages/new.tsx')
      const result = router.handleChange('add', filePath)

      expect(result).toBe(true)
      expect(router.getRouteFullPath(filePath)).toBe('/new')
      expect(router.handleChange('add', filePath)).toBe(false)
    })

    it('中英文文档增删和目录重命名后，路由及缓存与冷启动一致', () => {
      const content = '# 文档'
      createFile('docs/index.md', content)
      createFile('docs-en/index.md', content)
      // 文件系统遍历顺序和监听事件顺序不同，比较前统一兄弟节点顺序。
      function sortRoutes(routes: RouteNode[]) {
        routes.sort((a, b) => a.filePath.localeCompare(b.filePath))
        for (const route of routes) if (route.children) sortRoutes(route.children)
      }
      const options = {
        root: tempDir,
        beforeWriteRoutes: sortRoutes,
        transform: () => 'export default function Doc() { return null }',
        pages: [
          { dir: 'docs', prefix: '/components', group: true, include: ['**/*.md'] },
          { dir: 'docs-en', prefix: '/en/components', group: true, include: ['**/*.md'] }
        ]
      }
      const router = new FileRouter(options)
      const check = () => {
        const fresh = new FileRouter(options)
        expect([...router.fileMap.keys()].sort()).toEqual([...fresh.fileMap.keys()].sort())
        expect(router.generate().code).toBe(fresh.generate().code)
      }
      check()
      const file = createFile('docs/form/checkbox/index.md', content)
      expect(router.handleChange('add', file)).toBe(true)
      check()
      const dir = resolvePath('docs/form/checkbox')
      const next = resolvePath('docs/form/radio')
      renameSync(dir, next)
      expect(router.handleChange('unlinkDir', dir)).toBe(true)
      // 移入已含文件的目录时，不能依赖监听器随后补发每个文件的 add。
      expect(router.handleChange('addDir', next)).toBe(true)
      expect(router.handleChange('add', next + '/index.md')).toBe(false)
      check()
      const english = createFile('docs-en/form/radio/index.md', content)
      expect(router.handleChange('change', english)).toBe(true)
      expect(router.getRouteFullPath(english)).toBe('/en/components/form/radio')
      check()
      rmSync(next, { recursive: true })
      expect(router.handleChange('unlink', next + '/index.md')).toBe(true)
      router.handleChange('unlinkDir', next)
      check()
    })

    it('忽略空目录、排除目录及迟到的新增通知，不污染已有路由和生成缓存', () => {
      createFile('docs/index.tsx', 'export default function Home() { return null }')
      const router = new FileRouter({
        root: tempDir,
        pages: [{ dir: 'docs', exclude: ['private'] }]
      })
      const initial = router.generate()
      const hidden = createFile('docs/private/sub/index.tsx', 'export default function Hidden() {}')
      const stale = createFile('docs/empty/index.tsx')
      rmSync(stale)
      expect(router.handleChange('addDir', resolvePath('docs'))).toBe(false)
      expect(router.handleChange('addDir', resolvePath('docs/private/sub'))).toBe(false)
      expect(router.handleChange('add', hidden)).toBe(false)
      expect(router.handleChange('addDir', resolvePath('docs/empty'))).toBe(false)
      expect(router.handleChange('add', stale)).toBe(false)
      expect(router.fileMap.size).toBe(1)
      expect(router.generate()).toBe(initial)
    })

    it('空的带前缀文档根目录首次新增页面、清空并重新创建', () => {
      const file = createFile(
        'docs/form/index.jsx',
        'export default function Doc() { return null }'
      )
      rmSync(file)
      const router = new FileRouter({
        root: tempDir,
        pages: [{ dir: 'docs', prefix: '/components', group: true }]
      })
      for (const event of ['change', 'add'] as const) {
        createFile('docs/form/index.jsx', 'export default function Doc() { return null }')
        expect(router.handleChange(event, file)).toBe(true)
        expect(router.nodeTree.map(node => node.path)).toEqual(['/components'])
        expect(router.getRouteFullPath(file)).toBe('/components/form')
        rmSync(file)
        expect(router.handleChange('unlink', file)).toBe(true)
        expect(router.nodeTree).toHaveLength(0)
        expect(router.fileMap.size).toBe(0)
      }
    })

    it('应该正确处理文件变更事件', () => {
      createFile('src/pages/index.tsx', 'export default function Home() { return null }')
      const router = new FileRouter({
        root: tempDir,
        pages: 'src/pages'
      })

      const filePath = resolvePath('src/pages/index.tsx')

      createFile(
        'src/pages/index.tsx',
        `
        definePage({ name: 'home-updated' })
        export default function Home() { return null }
      `
      )

      const result = router.handleChange('change', filePath)

      expect(result).toBe(true)
    })

    it('应该正确处理文件删除事件', () => {
      createFile('src/pages/test.tsx', 'export default function Test() { return null }')
      const router = new FileRouter({
        root: tempDir,
        pages: 'src/pages'
      })

      const filePath = resolvePath('src/pages/test.tsx')
      const result = router.handleChange('unlink', filePath)

      expect(result).toBe(true)
      expect(router.fileMap.has(filePath)).toBe(false)
    })

    it('应该正确处理目录删除事件', () => {
      createFile('src/pages/users/index.tsx', 'export default function Users() { return null }')
      createFile('src/pages/users/[id].tsx', 'export default function UserDetail() { return null }')

      const router = new FileRouter({
        root: tempDir,
        pages: 'src/pages'
      })

      expect(router.fileMap.size).toBe(3)

      const dirPath = resolvePath('src/pages/users')
      const result = router.handleChange('unlinkDir', dirPath)

      expect(result).toBe(true)
    })
  })

  describe('Bug 修复验证: updatePage 移除后未 return', () => {
    it('文件失去默认导出后，updatePage 应正确移除路由并返回 true', () => {
      createFile('src/pages/test.tsx', 'export default function Test() { return null }')
      const router = new FileRouter({
        root: tempDir,
        pages: 'src/pages'
      })

      const filePath = resolvePath('src/pages/test.tsx')
      expect(router.fileMap.has(filePath)).toBe(true)
      expect(router.nodeTree).toHaveLength(1)

      createFile('src/pages/test.tsx', 'export function Test() { return null }')
      const result = router.updatePage(filePath)

      expect(result).toBe(true)
      expect(router.fileMap.has(filePath)).toBe(false)
      expect(router.nodeTree).toHaveLength(0)
    })

    it('definePage 选项未变但失去默认导出时，updatePage 应返回 true（路由被移除）', () => {
      createFile(
        'src/pages/test.tsx',
        `definePage({ name: 'test', meta: { title: 'Test' } })
export default function Test() { return null }`
      )
      const router = new FileRouter({
        root: tempDir,
        pages: 'src/pages'
      })

      const filePath = resolvePath('src/pages/test.tsx')
      expect(router.fileMap.has(filePath)).toBe(true)

      createFile(
        'src/pages/test.tsx',
        `definePage({ name: 'test', meta: { title: 'Test' } })
export function Test() { return null }`
      )
      const result = router.updatePage(filePath)

      expect(result).toBe(true)
      expect(router.fileMap.has(filePath)).toBe(false)
      expect(router.nodeTree).toHaveLength(0)
    })

    it('文件有重定向配置但无默认导出时，updatePage 不应移除路由', () => {
      createFile(
        'src/pages/test.tsx',
        `definePage({ redirect: '/home' })
export default function Test() { return null }`
      )
      const router = new FileRouter({
        root: tempDir,
        pages: 'src/pages'
      })

      const filePath = resolvePath('src/pages/test.tsx')
      expect(router.fileMap.has(filePath)).toBe(true)

      createFile(
        'src/pages/test.tsx',
        `definePage({ redirect: '/home' })
export function Test() { return null }`
      )
      const result = router.updatePage(filePath)

      expect(router.fileMap.has(filePath)).toBe(true)
      expect(router.nodeTree).toHaveLength(1)
    })

    it('失去默认导出后 handleChange 应正确清除生成缓存', () => {
      createFile(
        'src/pages/test.tsx',
        `definePage({ name: 'test' })
export default function Test() { return null }`
      )
      const router = new FileRouter({
        root: tempDir,
        pages: 'src/pages'
      })

      const filePath = resolvePath('src/pages/test.tsx')
      router.generate()

      createFile(
        'src/pages/test.tsx',
        `definePage({ name: 'test' })
export function Test() { return null }`
      )
      const result = router.handleChange('change', filePath)

      expect(result).toBe(true)
    })
  })

  describe('Bug 修复验证: removePage 对布局/配置文件的处理', () => {
    it('删除子目录布局文件不应移除整个父路由及其子页面', () => {
      createFile(
        'src/pages/user/_layout.tsx',
        'export default function Layout({ children }) { return children }'
      )
      createFile('src/pages/user/index.tsx', 'export default function UserHome() { return null }')
      createFile('src/pages/user/profile.tsx', 'export default function Profile() { return null }')
      const router = new FileRouter({
        root: tempDir,
        pages: 'src/pages'
      })

      const layoutPath = resolvePath('src/pages/user/_layout.tsx')
      const userDirPath = resolvePath('src/pages/user')
      const indexPath = resolvePath('src/pages/user/index.tsx')
      const profilePath = resolvePath('src/pages/user/profile.tsx')

      expect(router.fileMap.has(layoutPath)).toBe(true)
      expect(router.fileMap.has(userDirPath)).toBe(true)
      expect(router.fileMap.has(indexPath)).toBe(true)
      expect(router.fileMap.has(profilePath)).toBe(true)

      const result = router.removePage(layoutPath)

      expect(result).toBe(true)
      expect(router.fileMap.has(layoutPath)).toBe(false)
      expect(router.fileMap.has(userDirPath)).toBe(true)
      expect(router.fileMap.has(indexPath)).toBe(true)
      expect(router.fileMap.has(profilePath)).toBe(true)
    })

    it('删除子目录配置文件不应移除整个父路由及其子页面', () => {
      createFile('src/pages/user/_config.ts', `definePage({ meta: { requiresAuth: true } })`)
      createFile('src/pages/user/index.tsx', 'export default function UserHome() { return null }')
      createFile('src/pages/user/profile.tsx', 'export default function Profile() { return null }')
      const router = new FileRouter({
        root: tempDir,
        pages: 'src/pages'
      })

      const configPath = resolvePath('src/pages/user/_config.ts')
      const userDirPath = resolvePath('src/pages/user')
      const indexPath = resolvePath('src/pages/user/index.tsx')
      const profilePath = resolvePath('src/pages/user/profile.tsx')

      expect(router.fileMap.has(configPath)).toBe(true)
      expect(router.fileMap.has(userDirPath)).toBe(true)
      expect(router.fileMap.has(indexPath)).toBe(true)
      expect(router.fileMap.has(profilePath)).toBe(true)

      const result = router.removePage(configPath)

      expect(result).toBe(true)
      expect(router.fileMap.has(configPath)).toBe(false)
      expect(router.fileMap.has(userDirPath)).toBe(true)
      expect(router.fileMap.has(indexPath)).toBe(true)
      expect(router.fileMap.has(profilePath)).toBe(true)
    })

    it('删除布局文件后父路由的 components 应移除该布局', () => {
      createFile(
        'src/pages/user/_layout.tsx',
        'export default function Layout({ children }) { return children }'
      )
      createFile('src/pages/user/index.tsx', 'export default function UserHome() { return null }')
      const router = new FileRouter({
        root: tempDir,
        pages: 'src/pages'
      })

      const layoutPath = resolvePath('src/pages/user/_layout.tsx')
      const userDirPath = resolvePath('src/pages/user')

      const userRoute = router.fileMap.get(userDirPath)
      expect(userRoute?.components).toBeDefined()
      expect(userRoute?.components?.default).toBe(layoutPath)

      router.removePage(layoutPath)

      const updatedRoute = router.fileMap.get(userDirPath)
      expect(updatedRoute?.components?.default).toBeUndefined()
    })

    it('通过 handleChange 删除布局文件应正确处理', () => {
      createFile(
        'src/pages/user/_layout.tsx',
        'export default function Layout({ children }) { return children }'
      )
      createFile('src/pages/user/index.tsx', 'export default function UserHome() { return null }')
      const router = new FileRouter({
        root: tempDir,
        pages: 'src/pages'
      })

      const layoutPath = resolvePath('src/pages/user/_layout.tsx')
      const indexPath = resolvePath('src/pages/user/index.tsx')

      const result = router.handleChange('unlink', layoutPath)

      expect(result).toBe(true)
      expect(router.fileMap.has(layoutPath)).toBe(false)
      expect(router.fileMap.has(indexPath)).toBe(true)
    })
  })

  describe('Bug 修复验证: updatePage 丢失 PageParser 返回的 meta', () => {
    it('更新页面时应保留 PageParser 返回的 meta 数据', () => {
      createFile('src/pages/index.tsx', 'export default function Home() { return null }')

      const router = new FileRouter({
        root: tempDir,
        pages: 'src/pages',
        pageParser(basename) {
          return {
            path: basename,
            options: { meta: { title: 'Home Page', order: 1 } }
          }
        }
      })

      const filePath = resolvePath('src/pages/index.tsx')
      const route = router.fileMap.get(filePath)
      expect(route?.options?.meta).toEqual({ title: 'Home Page', order: 1 })

      // 更新文件内容（添加 definePage）
      createFile(
        'src/pages/index.tsx',
        `definePage({ name: 'home' })
export default function Home() { return null }`
      )
      router.updatePage(filePath)

      // PageParser 返回的 meta 应保留，definePage 的 name 应合并
      const updatedRoute = router.fileMap.get(filePath)
      expect(updatedRoute?.options?.meta).toEqual({ title: 'Home Page', order: 1 })
      expect(updatedRoute?.options?.name).toBe('home')
    })

    it('更新页面时 PageParser 返回的 meta 不应被 definePage 覆盖', () => {
      createFile('src/pages/about.tsx', 'export default function About() { return null }')

      const router = new FileRouter({
        root: tempDir,
        pages: 'src/pages',
        pageParser(basename) {
          return {
            path: basename,
            options: { meta: { title: 'About Page' } }
          }
        }
      })

      const filePath = resolvePath('src/pages/about.tsx')

      // 更新文件：definePage 中也有 meta，应与 PageParser 的 meta 合并
      createFile(
        'src/pages/about.tsx',
        `definePage({ meta: { requiresAuth: true } })
export default function About() { return null }`
      )
      router.updatePage(filePath)

      const updatedRoute = router.fileMap.get(filePath)
      // PageParser 的 meta 和 definePage 的 meta 都应保留
      expect(updatedRoute?.options?.meta?.title).toBe('About Page')
      expect(updatedRoute?.options?.meta?.requiresAuth).toBe(true)
    })

    it('仅修改 definePage 时 PageParser 的 meta 不应丢失', () => {
      createFile(
        'src/pages/contact.tsx',
        `definePage({ name: 'contact' })
export default function Contact() { return null }`
      )

      const router = new FileRouter({
        root: tempDir,
        pages: 'src/pages',
        pageParser(basename) {
          return {
            path: basename,
            options: { meta: { title: 'Contact Page', icon: 'email' } }
          }
        }
      })

      const filePath = resolvePath('src/pages/contact.tsx')
      // 初始状态：PageParser meta + definePage name
      const route = router.fileMap.get(filePath)
      expect(route?.options?.meta).toEqual({ title: 'Contact Page', icon: 'email' })
      expect(route?.options?.name).toBe('contact')

      // 仅修改 definePage 的 name
      createFile(
        'src/pages/contact.tsx',
        `definePage({ name: 'contact-us' })
export default function Contact() { return null }`
      )
      router.updatePage(filePath)

      const updatedRoute = router.fileMap.get(filePath)
      // PageParser 的 meta 应保留
      expect(updatedRoute?.options?.meta).toEqual({ title: 'Contact Page', icon: 'email' })
      // definePage 的 name 应更新
      expect(updatedRoute?.options?.name).toBe('contact-us')
    })

    it('无 PageParser 时更新页面应正常工作', () => {
      createFile(
        'src/pages/simple.tsx',
        `definePage({ name: 'simple' })
export default function Simple() { return null }`
      )

      const router = new FileRouter({
        root: tempDir,
        pages: 'src/pages'
      })

      const filePath = resolvePath('src/pages/simple.tsx')

      createFile(
        'src/pages/simple.tsx',
        `definePage({ name: 'simple-updated' })
export default function Simple() { return null }`
      )
      router.updatePage(filePath)

      const updatedRoute = router.fileMap.get(filePath)
      expect(updatedRoute?.options?.name).toBe('simple-updated')
    })
  })

  describe('Bug 修复验证: removePage 叶子节点 fileMap 残留', () => {
    it('移除叶子页面节点后，fileMap 中不应残留该文件映射', () => {
      createFile('src/pages/test.tsx', 'export default function Test() { return null }')
      const router = new FileRouter({
        root: tempDir,
        pages: 'src/pages'
      })

      const filePath = resolvePath('src/pages/test.tsx')
      expect(router.fileMap.has(filePath)).toBe(true)

      const result = router.removePage(filePath)

      expect(result).toBe(true)
      expect(router.fileMap.has(filePath)).toBe(false)
    })

    it('移除嵌套的叶子页面节点后，fileMap 中不应残留', () => {
      createFile('src/pages/index.tsx', 'export default function Home() { return null }')
      createFile('src/pages/user/profile.tsx', 'export default function Profile() { return null }')
      const router = new FileRouter({
        root: tempDir,
        pages: 'src/pages'
      })

      const profilePath = resolvePath('src/pages/user/profile.tsx')
      expect(router.fileMap.has(profilePath)).toBe(true)

      const result = router.removePage(profilePath)

      expect(result).toBe(true)
      expect(router.fileMap.has(profilePath)).toBe(false)
    })

    it('移除带命名视图的页面后，所有视图文件映射应从 fileMap 中清除', () => {
      createFile('src/pages/index.tsx', 'export default function Home() { return null }')
      createFile('src/pages/index@sidebar.tsx', 'export default function Sidebar() { return null }')
      const router = new FileRouter({
        root: tempDir,
        pages: 'src/pages'
      })

      const indexPath = resolvePath('src/pages/index.tsx')
      const sidebarPath = resolvePath('src/pages/index@sidebar.tsx')

      expect(router.fileMap.has(indexPath)).toBe(true)
      expect(router.fileMap.has(sidebarPath)).toBe(true)

      router.removePage(indexPath)

      expect(router.fileMap.has(indexPath)).toBe(false)
      expect(router.fileMap.has(sidebarPath)).toBe(false)
    })

    it('移除分组目录后，所有子节点的 fileMap 映射应全部清除', () => {
      createFile('src/pages/users/index.tsx', 'export default function Users() { return null }')
      createFile('src/pages/users/[id].tsx', 'export default function UserDetail() { return null }')
      const router = new FileRouter({
        root: tempDir,
        pages: 'src/pages'
      })

      const usersDirPath = resolvePath('src/pages/users')
      const usersIndexPath = resolvePath('src/pages/users/index.tsx')
      const usersIdPath = resolvePath('src/pages/users/[id].tsx')

      expect(router.fileMap.has(usersDirPath)).toBe(true)
      expect(router.fileMap.has(usersIndexPath)).toBe(true)
      expect(router.fileMap.has(usersIdPath)).toBe(true)

      router.removePage(usersDirPath)

      expect(router.fileMap.has(usersDirPath)).toBe(false)
      expect(router.fileMap.has(usersIndexPath)).toBe(false)
      expect(router.fileMap.has(usersIdPath)).toBe(false)
    })
  })

  describe('Bug 修复验证: addPage 父目录节点缺失', () => {
    it('运行期间在新增嵌套目录中创建页面，应补建目录链并挂载到正确前缀', () => {
      createFile('src/pages/index.tsx', 'export default function Home() { return null }')
      const router = new FileRouter({
        root: tempDir,
        pages: 'src/pages'
      })

      // 模拟 dev server 运行期间新增 admin/monitor 目录及其页面文件
      createFile(
        'src/pages/admin/monitor/index.tsx',
        'export default function Monitor() { return null }'
      )
      const result = router.addPage(resolvePath('src/pages/admin/monitor/index.tsx'))

      expect(result).toBe(true)
      // 页面应挂载到 /admin/monitor，而不是丢失目录前缀落到顶层 '/'
      expect(router.getRouteFullPath(resolvePath('src/pages/admin/monitor/index.tsx'))).toBe(
        '/admin/monitor'
      )
      // 补建的目录链节点应登记到 fileMap
      expect(router.fileMap.has(resolvePath('src/pages/admin'))).toBe(true)
      expect(router.fileMap.has(resolvePath('src/pages/admin/monitor'))).toBe(true)
      // 顶层不应出现补建目录前的错误残留（path 为空串的顶层节点）
      const topLevelPaths = router.nodeTree.map(node => node.path)
      expect(topLevelPaths.filter(path => path === '')).toHaveLength(0)
    })

    it('页面根目录下新增单层目录页面，应挂载到顶层并保留正确路径', () => {
      createFile('src/pages/index.tsx', 'export default function Home() { return null }')
      const router = new FileRouter({
        root: tempDir,
        pages: 'src/pages'
      })

      createFile('src/pages/monitor/index.tsx', 'export default function Monitor() { return null }')
      const result = router.addPage(resolvePath('src/pages/monitor/index.tsx'))

      expect(result).toBe(true)
      expect(router.getRouteFullPath(resolvePath('src/pages/monitor/index.tsx'))).toBe('/monitor')
      expect(router.fileMap.has(resolvePath('src/pages/monitor'))).toBe(true)
    })

    it('在已存在的目录中新增页面，不应重复创建目录节点', () => {
      createFile('src/pages/users/index.tsx', 'export default function Users() { return null }')
      const router = new FileRouter({
        root: tempDir,
        pages: 'src/pages'
      })

      createFile('src/pages/users/roles.tsx', 'export default function Roles() { return null }')
      const result = router.addPage(resolvePath('src/pages/users/roles.tsx'))

      expect(result).toBe(true)
      expect(router.getRouteFullPath(resolvePath('src/pages/users/roles.tsx'))).toBe('/users/roles')
      // users 目录节点应保持唯一（未重复补建）
      const usersDirNodes = router.nodeTree.filter(
        node => node.filePath === resolvePath('src/pages/users')
      )
      expect(usersDirNodes).toHaveLength(1)
    })
  })
})
