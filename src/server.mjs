import { createServer } from 'node:http'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { extname, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  cancelRegistration, createEvent, createTask, getEvent, getEventRegistrations,
  getPublicEvent, listEvents, listPublicEvents, listStudentRegistrations,
  PlannerError, registerForEvent, updateEvent, updateTask
} from './planner.mjs'
import {
  addVolunteerManually, applyToVolunteer, createIssue, createVolunteerTask,
  decideApplication, getEventOperations, getIssue, getStudentVolunteerOverview,
  listEventApplications, listEventIssues, listEventVolunteers, listStudentIssues,
  listVolunteerTasks, removeVolunteer, searchVolunteerCandidates, updateIssue,
  updateVolunteerAssignment, updateVolunteerSettings, updateVolunteerTask, withdrawApplication
} from './volunteers.mjs'
import { actorFor, optionalActorFor, registerStudent, signIn, signOut } from './auth.mjs'
import { askAssistant, generateEventPlan } from './ai.mjs'
import {
  getAdminEventDetail, getAdminOverview, grantEventOrganizer,
  listAdminEvents, listAdminOrganizers, listAdminUsers,
  revokeEventOrganizer, setUserActiveStatus, setUserSystemRole
} from './admin.mjs'

const publicDir = fileURLToPath(new URL('../public/', import.meta.url))
const types = {
  '/': ['index.html', 'text/html'],
  '/app.js': ['app.js', 'text/javascript'],
  '/demo-engine.js': ['demo-engine.js', 'text/javascript'],
  '/style.css': ['style.css', 'text/css']
}
const staticFiles = new Map(Object.entries(types).map(([path, [file, type]]) => [
  path, [readFileSync(new URL('../public/' + file, import.meta.url)), type]
]))
const assetMimeTypes = {
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon'
}

function send(response, status, body, type = 'application/json', cacheControl = 'no-store') {
  const charset = type.startsWith('text/') || type === 'application/json' || type === 'image/svg+xml' ? '; charset=utf-8' : ''
  response.writeHead(status, {
    'Content-Type': type + charset,
    'Cache-Control': cacheControl,
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; object-src 'none'; frame-ancestors 'none'; base-uri 'none'"
  })
  response.end(type === 'application/json' ? JSON.stringify(body) : body)
}

function servePublicAsset(pathname) {
  const mappedPath = pathname === '/favicon.ico' ? '/assets/acropolis-icon.png' : pathname
  if (!mappedPath.startsWith('/assets/')) return null
  const relative = mappedPath.slice(1)
  const root = publicDir.endsWith(sep) ? publicDir : publicDir + sep
  const resolved = resolve(root, relative)
  if (!resolved.startsWith(root)) return null
  const ext = extname(resolved).toLowerCase()
  const mime = assetMimeTypes[ext]
  if (!mime || !existsSync(resolved) || !statSync(resolved).isFile()) return null
  return [readFileSync(resolved), mime]
}

async function readJson(request) {
  if (request.headers['content-type']?.split(';')[0] !== 'application/json') {
    throw new PlannerError(415, 'Use application/json.')
  }
  let body = ''
  for await (const chunk of request.setEncoding('utf8')) {
    body += chunk
    if (body.length > 8192) {
      request.resume()
      throw new PlannerError(413, 'Request too large.')
    }
  }
  try {
    const value = JSON.parse(body)
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error()
    return value
  } catch {
    throw new PlannerError(400, 'A valid JSON object is required.')
  }
}

createServer(async (request, response) => {
  try {
    const url = new URL(request.url, 'http://localhost')
    const { pathname, searchParams } = url
    const { method } = request
    const file = staticFiles.get(pathname)
    if (method === 'GET' && file) return send(response, 200, ...file)
    const asset = method === 'GET' ? servePublicAsset(pathname) : null
    if (asset) return send(response, 200, asset[0], asset[1], 'public, max-age=3600')
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method) && request.headers.origin && !['http://' + request.headers.host, 'https://' + request.headers.host].includes(request.headers.origin)) {
      throw new PlannerError(403, 'Open the app directly to make changes.')
    }
    if (method === 'GET' && pathname === '/api/public/events') {
      return send(response, 200, listPublicEvents(optionalActorFor(request)))
    }
    const publicEventPath = pathname.match(/^\/api\/public\/events\/([\w-]+)$/)
    if (publicEventPath && method === 'GET') {
      return send(response, 200, getPublicEvent(publicEventPath[1], optionalActorFor(request)))
    }
    if (method === 'POST' && pathname === '/api/login') {
      return send(response, 200, signIn(request, response, await readJson(request)))
    }
    if (method === 'POST' && pathname === '/api/register') {
      return send(response, 201, registerStudent(request, response, await readJson(request)))
    }
    if (!pathname.startsWith('/api/')) return send(response, 404, { error: 'Route not found.' })
    const actor = actorFor(request)
    if (method === 'GET' && pathname === '/api/session') return send(response, 200, actor)
    if (method === 'POST' && pathname === '/api/logout') {
      await readJson(request)
      signOut(request, response)
      return send(response, 200, { signedOut: true })
    }
    if (method === 'GET' && pathname === '/api/student/registrations') {
      return send(response, 200, listStudentRegistrations(actor))
    }
    if (method === 'GET' && pathname === '/api/student/volunteer-overview') {
      return send(response, 200, getStudentVolunteerOverview(actor))
    }
    if (method === 'GET' && pathname === '/api/student/issues') {
      return send(response, 200, listStudentIssues(actor))
    }
    if (method === 'POST' && pathname === '/api/ai/ask') {
      return send(response, 200, await askAssistant(actor, await readJson(request)))
    }
    if (method === 'POST' && pathname === '/api/ai/event-autopilot') {
      return send(response, 200, await generateEventPlan(actor, await readJson(request)))
    }
    if (pathname.startsWith('/api/admin/')) {
      if (method === 'GET' && pathname === '/api/admin/overview') {
        return send(response, 200, getAdminOverview(actor))
      }
      if (method === 'GET' && pathname === '/api/admin/users') {
        return send(response, 200, listAdminUsers(actor, {
          q: searchParams.get('q') || '',
          role: searchParams.get('role') || '',
          active: searchParams.get('active') || ''
        }))
      }
      const adminUserPath = pathname.match(/^\/api\/admin\/users\/([\w-]+)\/(status|role)$/)
      if (adminUserPath && method === 'PATCH') {
        const [, userId, action] = adminUserPath
        if (action === 'status') return send(response, 200, setUserActiveStatus(userId, actor, await readJson(request)))
        if (action === 'role') return send(response, 200, setUserSystemRole(userId, actor, await readJson(request)))
      }
      if (method === 'GET' && pathname === '/api/admin/organizers') {
        return send(response, 200, listAdminOrganizers(actor))
      }
      if (method === 'GET' && pathname === '/api/admin/events') {
        return send(response, 200, listAdminEvents(actor))
      }
      const adminEventOrgRevoke = pathname.match(/^\/api\/admin\/events\/([\w-]+)\/organizers\/([\w-]+)$/)
      if (adminEventOrgRevoke && method === 'DELETE') {
        return send(response, 200, revokeEventOrganizer(adminEventOrgRevoke[1], actor, adminEventOrgRevoke[2]))
      }
      const adminEventOrgGrant = pathname.match(/^\/api\/admin\/events\/([\w-]+)\/organizers$/)
      if (adminEventOrgGrant && method === 'POST') {
        return send(response, 201, grantEventOrganizer(adminEventOrgGrant[1], actor, await readJson(request)))
      }
      const adminEventDetail = pathname.match(/^\/api\/admin\/events\/([\w-]+)$/)
      if (adminEventDetail && method === 'GET') {
        return send(response, 200, getAdminEventDetail(adminEventDetail[1], actor))
      }
    }
    if (method === 'GET' && pathname === '/api/events') return send(response, 200, listEvents(actor))
    if (method === 'POST' && pathname === '/api/events') {
      return send(response, 201, createEvent(actor, await readJson(request)))
    }
    const eventActionPath = pathname.match(/^\/api\/events\/([\w-]+)\/(tasks|register|registrations|update|volunteer-applications|volunteer-candidates|volunteers|volunteer-settings|volunteer-tasks|issues|operations)$/)
    if (eventActionPath) {
      const [, id, action] = eventActionPath
      if (action === 'tasks' && method === 'POST') {
        return send(response, 201, createTask(id, actor, await readJson(request)))
      }
      if (action === 'register' && method === 'POST') {
        if (request.headers['content-type']) await readJson(request)
        return send(response, 201, registerForEvent(id, actor))
      }
      if (action === 'register' && method === 'DELETE') {
        return send(response, 200, cancelRegistration(id, actor))
      }
      if (action === 'registrations' && method === 'GET') {
        return send(response, 200, getEventRegistrations(id, actor))
      }
      if (action === 'update' && method === 'POST') {
        return send(response, 200, updateEvent(id, actor, await readJson(request)))
      }
      if (action === 'volunteer-applications' && method === 'GET') {
        return send(response, 200, listEventApplications(id, actor, searchParams.get('status') || ''))
      }
      if (action === 'volunteer-applications' && method === 'POST') {
        return send(response, 201, applyToVolunteer(id, actor, await readJson(request)))
      }
      if (action === 'volunteer-candidates' && method === 'GET') {
        return send(response, 200, searchVolunteerCandidates(id, actor, searchParams.get('q') || ''))
      }
      if (action === 'volunteers' && method === 'GET') {
        return send(response, 200, listEventVolunteers(id, actor))
      }
      if (action === 'volunteers' && method === 'POST') {
        return send(response, 201, addVolunteerManually(id, actor, await readJson(request)))
      }
      if (action === 'volunteer-settings' && method === 'PATCH') {
        return send(response, 200, updateVolunteerSettings(id, actor, await readJson(request)))
      }
      if (action === 'volunteer-tasks' && method === 'GET') {
        return send(response, 200, listVolunteerTasks(id, actor))
      }
      if (action === 'volunteer-tasks' && method === 'POST') {
        return send(response, 201, createVolunteerTask(id, actor, await readJson(request)))
      }
      if (action === 'issues' && method === 'GET') {
        return send(response, 200, listEventIssues(id, actor))
      }
      if (action === 'issues' && method === 'POST') {
        return send(response, 201, createIssue(id, actor, await readJson(request)))
      }
      if (action === 'operations' && method === 'GET') {
        return send(response, 200, getEventOperations(id, actor))
      }
    }
    const appPath = pathname.match(/^\/api\/volunteer-applications\/([\w-]+)\/(withdraw|decide)$/)
    if (appPath && method === 'POST') {
      const [, appId, action] = appPath
      if (action === 'withdraw') {
        if (request.headers['content-type']) await readJson(request)
        return send(response, 200, withdrawApplication(appId, actor))
      }
      if (action === 'decide') {
        return send(response, 200, decideApplication(appId, actor, await readJson(request)))
      }
    }
    const volPath = pathname.match(/^\/api\/volunteers\/([\w-]+)(\/remove)?$/)
    if (volPath) {
      const [, volId, removeSuffix] = volPath
      if (!removeSuffix && method === 'PATCH') {
        return send(response, 200, updateVolunteerAssignment(volId, actor, await readJson(request)))
      }
      if (removeSuffix && method === 'POST') {
        return send(response, 200, removeVolunteer(volId, actor, await readJson(request)))
      }
    }
    const volTaskPath = pathname.match(/^\/api\/volunteer-tasks\/([\w-]+)$/)
    if (volTaskPath && method === 'PATCH') {
      return send(response, 200, updateVolunteerTask(volTaskPath[1], actor, await readJson(request)))
    }
    const issuePath = pathname.match(/^\/api\/issues\/([\w-]+)$/)
    if (issuePath) {
      if (method === 'GET') return send(response, 200, getIssue(issuePath[1], actor))
      if (method === 'PATCH') return send(response, 200, updateIssue(issuePath[1], actor, await readJson(request)))
    }
    const eventPath = pathname.match(/^\/api\/events\/([\w-]+)$/)
    if (eventPath && method === 'GET') return send(response, 200, getEvent(eventPath[1], actor))
    if (eventPath && method === 'PATCH') return send(response, 200, updateEvent(eventPath[1], actor, await readJson(request)))
    const taskPath = pathname.match(/^\/api\/tasks\/([\w-]+)(\/submission)?$/)
    if (taskPath && method === 'POST') {
      const payload = await readJson(request)
      if (taskPath[2]) payload.action = 'submitted'
      return send(response, 200, updateTask(taskPath[1], actor, payload))
    }
    return send(response, 404, { error: 'Route not found.' })
  } catch (error) {
    if (error instanceof PlannerError) return send(response, error.status, { error: error.message })
    console.error(error)
    return send(response, 500, { error: 'Something went wrong.' })
  }
}).listen(Number(process.env.PORT || 3000), '0.0.0.0', function () {
  console.log('Club Event Planner at http://0.0.0.0:' + this.address().port)
})
