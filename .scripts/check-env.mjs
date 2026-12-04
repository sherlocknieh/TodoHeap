// 前端环境变量启动检查
// 被 package.json 的 "predev" 调用：`nub run dev` 启动前检查 frontend/.env.local
// 缺少 VITE_SUPABASE_URL / VITE_SUPABASE_PUB_KEY 时提示应用会白屏（lib/supabase.ts 启动即抛错）
// 只提示不拦截（退出码恒为 0），写法见 docs/src/content/docs/dev/setup.md「环境变量配置」

import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'

const ROOT = path.resolve(import.meta.dirname, '..')
const ENV_FILE = path.join(ROOT, 'frontend/.env.local')
const REQUIRED = ['VITE_SUPABASE_URL', 'VITE_SUPABASE_PUB_KEY']

// 解析 KEY=VALUE：忽略注释与空行，去掉两端引号（与 Vite 的 .env 读法一致）
const parseEnv = (text) => {
  const out = {}
  for (const line of text.split('\n')) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/)
    if (!m) continue
    out[m[1]] = m[2].trim().replace(/^['"]|['"]$/g, '')
  }
  return out
}

// 进程环境优先，便于临时覆盖或 CI 注入
const fileVars = existsSync(ENV_FILE) ? parseEnv(readFileSync(ENV_FILE, 'utf8')) : {}
const missing = REQUIRED.filter((key) => !(process.env[key] || fileVars[key]))

if (missing.length) {
  const bar = '─'.repeat(66)
  console.warn('')
  console.warn(bar)
  console.warn(`⚠ 前端缺少 Supabase 配置：${missing.join('、')}`)
  console.warn('  应用会白屏：frontend/src/lib/supabase.ts 在启动时抛错，Vue 不会挂载。')
  console.warn('  在 frontend/.env.local 写入（publishable key 可公开）：')
  console.warn('    VITE_SUPABASE_URL=https://<project>.supabase.co')
  console.warn('    VITE_SUPABASE_PUB_KEY=<publishable key>')
  console.warn('  写法见 docs/src/content/docs/dev/setup.md「环境变量配置」，改完重启 dev。')
  console.warn(bar)
  console.warn('')
}
