#!/usr/bin/env node
import { execSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'

const ROOT = process.cwd()
const CHECK_DIST = process.argv.includes('--dist')

const TEXT_EXTENSIONS = new Set([
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.json',
  '.html',
  '.css',
  '.yml',
  '.yaml',
  '.sql',
  '.md',
  '.webmanifest',
  '.txt',
])

const SECRET_PATTERNS = [
  { name: 'Google/Gemini AIza API key', regex: /\bAIza[0-9A-Za-z_-]{35}\b/g },
  { name: 'Google AI Studio AQ key', regex: /\bAQ\.[0-9A-Za-z_-]{24,}\b/g },
  { name: 'Supabase secret key', regex: /\bsb_secret_[0-9A-Za-z_-]{16,}\b/g },
  { name: 'Private key block', regex: /-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP )?PRIVATE KEY-----/g },
  { name: 'GitHub token', regex: /\b(?:ghp_[0-9A-Za-z]{36}|github_pat_[0-9A-Za-z_]{40,})\b/g },
  { name: 'AWS access key', regex: /\bAKIA[0-9A-Z]{16}\b/g },
  { name: 'OpenAI/Anthropic key', regex: /\bsk-(?:proj|ant|live)-[0-9A-Za-z_-]{20,}\b/g },
]

const JWT_REGEX = /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g

function isPlaceholderSecret(match) {
  return /TEST_EXAMPLE|NOT_REAL|DUMMY|PLACEHOLDER|YOUR_API_KEY|EXAMPLE/i.test(match)
}

function isServiceRoleJwt(jwt) {
  try {
    const parts = jwt.split('.')
    if (parts.length !== 3) return false
    const padded = parts[1].replace(/-/g, '+').replace(/_/g, '/')
    const decoded = Buffer.from(padded, 'base64').toString('utf8')
    const payload = JSON.parse(decoded)
    return payload && payload.role === 'service_role'
  } catch {
    return false
  }
}

function walkFiles(dir, out = []) {
  if (!existsSync(dir)) return out
  for (const entry of readdirSync(dir)) {
    if (entry === 'node_modules' || entry === '.git') continue
    const full = path.join(dir, entry)
    const st = statSync(full)
    if (st.isDirectory()) {
      walkFiles(full, out)
    } else if (st.isFile()) {
      const ext = path.extname(entry).toLowerCase()
      if (TEXT_EXTENSIONS.has(ext) && st.size <= 3 * 1024 * 1024) {
        out.push(full)
      }
    }
  }
  return out
}

const findings = []

function scanFile(filePath) {
  const rel = path.relative(ROOT, filePath)
  const content = readFileSync(filePath, 'utf8')

  for (const rule of SECRET_PATTERNS) {
    rule.regex.lastIndex = 0
    let m
    while ((m = rule.regex.exec(content)) !== null) {
      if (isPlaceholderSecret(m[0])) continue
      findings.push(`${rel}: ${rule.name} detected`)
      break
    }
  }

  JWT_REGEX.lastIndex = 0
  let jwtMatch
  while ((jwtMatch = JWT_REGEX.exec(content)) !== null) {
    if (isServiceRoleJwt(jwtMatch[0])) {
      findings.push(`${rel}: Supabase service_role JWT detected`)
      break
    }
  }
}

if (CHECK_DIST) {
  const distDir = path.join(ROOT, 'dist')
  if (!existsSync(distDir)) {
    console.error('security-check: dist/ directory not found. Run npm run build first.')
    process.exit(1)
  }
  const distFiles = walkFiles(distDir)
  for (const f of distFiles) scanFile(f)
  if (findings.length > 0) {
    console.error('❌ Security check failed on dist/ build artifacts:')
    for (const f of findings) console.error(`  - ${f}`)
    process.exit(1)
  }
  console.log(`✓ Security check passed on ${distFiles.length} dist/ files (0 leaked secrets).`)
  process.exit(0)
}

// 1. Ensure no real .env files are tracked in git
try {
  const tracked = execSync('git ls-files', { cwd: ROOT, encoding: 'utf8' })
    .split('\n')
    .filter(Boolean)
  for (const file of tracked) {
    const base = path.basename(file)
    if (/^\.env($|\.)/i.test(base) && !/\.example$/i.test(base)) {
      findings.push(`${file}: Committed .env file must not be tracked in git`)
    }
  }
} catch {
  // Non-git environment fallback
}

// 2. Scan source & config files
const targetDirs = ['src', 'public', 'supabase', '.github', 'scripts']
const targetRoots = ['index.html', 'vite.config.ts', 'package.json']
const filesToScan = []

for (const dir of targetDirs) {
  walkFiles(path.join(ROOT, dir), filesToScan)
}
for (const f of targetRoots) {
  const full = path.join(ROOT, f)
  if (existsSync(full)) filesToScan.push(full)
}

for (const f of filesToScan) scanFile(f)

// 3. Verify PWA Service Worker cache version matches package.json major.minor
const pkgPath = path.join(ROOT, 'package.json')
const swPath = path.join(ROOT, 'public', 'sw.js')
if (existsSync(pkgPath) && existsSync(swPath)) {
  const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'))
  const sw = readFileSync(swPath, 'utf8')
  const majorMinor = String(pkg.version || '').split('.').slice(0, 2).join('.')
  const cacheMatch = sw.match(/CACHE_NAME\s*=\s*['"]([^'"]+)['"]/)
  const expectedCache = `speisekorb-v${majorMinor}`
  if (!cacheMatch || cacheMatch[1] !== expectedCache) {
    findings.push(
      `public/sw.js: CACHE_NAME is "${cacheMatch?.[1] ?? 'missing'}", expected "${expectedCache}" to match package.json v${pkg.version}`
    )
  }
}

if (findings.length > 0) {
  console.error('❌ Pre-deploy security & release checks failed:')
  for (const f of findings) console.error(`  - ${f}`)
  process.exit(1)
}

console.log(`✓ Security & release check passed (${filesToScan.length} source files scanned, SW cache aligned).`)
