import { randomUUID } from 'node:crypto'
import { createInterface } from 'node:readline/promises'
import { stdin, stdout } from 'node:process'
import { db, transaction } from '../src/store.mjs'
import { createPasswordRecord } from '../src/auth.mjs'

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function parseArgs(argv) {
  const args = {}
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i]
    if (token === '--name' && argv[i + 1]) args.name = argv[++i]
    else if (token === '--email' && argv[i + 1]) args.email = argv[++i]
  }
  return args
}

async function readHiddenPassword(promptText) {
  if (!stdin.isTTY) {
    throw new Error('Set ADMIN_PASSWORD in the environment when running non-interactively.')
  }
  stdout.write(promptText)
  return new Promise((resolve, reject) => {
    let value = ''
    const wasRaw = stdin.isRaw
    stdin.setRawMode(true)
    stdin.resume()
    stdin.setEncoding('utf8')

    const cleanup = () => {
      stdin.removeListener('data', onData)
      if (stdin.isTTY) stdin.setRawMode(Boolean(wasRaw))
      stdin.pause()
    }

    const onData = chunk => {
      for (const ch of chunk) {
        if (ch === '\r' || ch === '\n') {
          stdout.write('\n')
          cleanup()
          resolve(value)
          return
        }
        if (ch === '\u0003') {
          stdout.write('\n')
          cleanup()
          reject(new Error('Admin creation cancelled.'))
          return
        }
        if (ch === '\u007f' || ch === '\b') {
          if (value.length > 0) value = value.slice(0, -1)
        } else {
          value += ch
        }
      }
    }
    stdin.on('data', onData)
  })
}

async function main() {
  const cli = parseArgs(process.argv.slice(2))
  const rl = stdin.isTTY ? createInterface({ input: stdin, output: stdout }) : null

  try {
    const rawName = cli.name ?? process.env.ADMIN_NAME ?? (rl ? await rl.question('Admin full name: ') : '')
    const rawEmail = cli.email ?? process.env.ADMIN_EMAIL ?? (rl ? await rl.question('Admin email: ') : '')
    rl?.close()

    const name = String(rawName || '').trim()
    const email = String(rawEmail || '').trim().toLowerCase()
    if (!name || name.length > 80) {
      throw new Error('Admin name must be 1–80 characters.')
    }
    if (!emailPattern.test(email) || email.length > 160) {
      throw new Error('Enter a valid admin email address.')
    }

    const password = typeof process.env.ADMIN_PASSWORD === 'string' && process.env.ADMIN_PASSWORD.length > 0
      ? process.env.ADMIN_PASSWORD
      : await readHiddenPassword('Admin password (min 8 chars): ')

    const { salt, passwordHash } = createPasswordRecord(password)

    const existing = db.prepare('SELECT 1 FROM accounts WHERE email = ?').get(email)
    if (existing) {
      throw new Error('An account with this email already exists.')
    }

    const id = randomUUID()
    const now = new Date().toISOString()

    transaction(() => {
      db.prepare(`
        INSERT INTO people (id, name, role, responsibility, system_role, department, year_label, skills, active)
        VALUES (?, ?, 'Admin', 'Platform administration and organizer permissions.', 'admin', 'Administration', '', '', 1)
      `).run(id, name)
      db.prepare(`
        INSERT INTO accounts (person_id, email, salt, password_hash, created_at)
        VALUES (?, ?, ?, ?, ?)
      `).run(id, email, salt, passwordHash, now)
    })

    console.log(`Admin account created: ${name} (${email}) [id=${id}]`)
  } finally {
    rl?.close()
  }
}

main().catch(error => {
  console.error('Error:', error.message)
  process.exitCode = 1
})
