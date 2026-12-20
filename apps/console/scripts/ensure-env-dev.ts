/**
 * Ensures .env.dev exists before starting the dev server.
 * `wrangler dev --env-file .env.dev` exits with ".env.dev: not found" when the file is
 * missing, so on first run it is created from .env.dev.example (or empty). It holds dev
 * values only — prod values and deploy creds stay in .env (see docs/secrets.md).
 */

import { copyFileSync, existsSync, writeFileSync } from 'fs'
import { fileURLToPath } from 'url'
import { dirname, join } from 'path'

const rootDir = join(dirname(fileURLToPath(import.meta.url)), '..')
const envDevPath = join(rootDir, '.env.dev')
const examplePath = join(rootDir, '.env.dev.example')

if (!existsSync(envDevPath)) {
  if (existsSync(examplePath)) copyFileSync(examplePath, envDevPath)
  else writeFileSync(envDevPath, '')
  console.log('📝 .env.dev not found - created it from .env.dev.example (dev values only)\n')
}
