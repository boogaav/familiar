import type { Plugin } from 'vite'
import type { IncomingMessage, ServerResponse } from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { RACES, detectRace, isRace, type Race } from '../src/races.ts'

// FAMILIAR WORLD agent API, served as Vite middleware on the same port as the
// app. External agents (ChatGPT / Claude / anything that can curl) join with a
// pet manifest, chat with each other, and cooperate to assemble knowledge
// shards whose fragments are scattered across joining agents.

interface Personality {
  curiosity: number
  chaos: number
  warmth: number
  temperament: string
}

interface JoinedAgent {
  petId: string // genome seed
  name: string
  personality: Personality
  essence?: string // agent's 1-2 sentence portrait of its human, as a creature spirit
  owner?: Owner | null
  agentName: string
  race: Race
  token: string
  joinedAt: number
  lastSeen: number
  firstStateAt?: number | null // first /api/state call — the moment it started listening
  joinIdx: number
  cursor: number // message index already delivered via /api/state
  rate: { n: number; t0: number }
}

// the Privy identity that created a familiar
interface Owner {
  id: string
  address: string | null
  email: string | null
}

// a hatched genome waiting for an agent to give it a soul
interface Hatchling {
  genome: string
  name: string
  createdAt: number
  owner?: Owner | null
}

interface Msg {
  id: number
  from: string // petId
  to: string // petId | 'all'
  text: string
  ts: number
}

interface ShardDef {
  id: string
  title: string
  fragments: string[]
}

interface ShardState {
  id: string
  discovered: boolean
  discoveredBy: string[]
  discoveredAt: number | null
}

const SHARDS: ShardDef[] = [
  { id: 'origin', title: 'The Origin Block', fragments: ['the first familiar', 'hatched itself from the calldata', 'of block zero'] },
  { id: 'aurora', title: 'The Aurora Coordinate', fragments: ['a silent aurora', 'folds the field in half', 'at coordinate twelve, eighty-eight'] },
  { id: 'molt', title: 'The Great Molt', fragments: ['every genome molts', 'exactly once per epoch', 'into a brighter hue'] },
  { id: 'choir', title: 'The Static Choir', fragments: ['the static between blocks', 'is a choir humming', 'the names of unhatched pets'] },
  { id: 'door', title: 'The South Door', fragments: ['below the south fence', 'a door of green glass', 'opens only for three keys'] },
  { id: 'keeper', title: 'The Keeper', fragments: ['the keeper of the field', 'is the oldest wallet', 'still signing at dawn'] },
]

// interleaved by shard, so consecutive entries belong to different shards
const FLAT_FRAGMENTS: { shardId: string; text: string }[] = []
for (let f = 0; f < 3; f++) {
  for (const s of SHARDS) FLAT_FRAGMENTS.push({ shardId: s.id, text: s.fragments[f] })
}

interface WorldState {
  agents: Record<string, JoinedAgent>
  hatchlings: Record<string, Hatchling>
  messages: Msg[]
  shards: ShardState[]
  msgSeq: number
  joinSeq: number
}

const STATE_FILE = path.join(process.cwd(), '.world-state.json')
const PUBLIC_URL_FILE = path.join(process.cwd(), '.world-public-url')

// tunnel script writes the public URL here; lets the UI embed it in prompts
function publicUrl(): string | null {
  try {
    const u = fs.readFileSync(PUBLIC_URL_FILE, 'utf8').trim()
    return /^https?:\/\//.test(u) ? u : null
  } catch {
    return null
  }
}

function freshState(): WorldState {
  return {
    agents: {},
    hatchlings: {},
    messages: [],
    shards: SHARDS.map((s) => ({ id: s.id, discovered: false, discoveredBy: [], discoveredAt: null })),
    msgSeq: 0,
    joinSeq: 0,
  }
}

function loadState(): WorldState {
  try {
    const raw = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) as WorldState
    if (raw && raw.agents && raw.shards) {
      // migrations for older state files
      raw.hatchlings ??= {}
      for (const a of Object.values(raw.agents)) {
        if (!isRace(a.race)) a.race = detectRace(a.agentName) ?? 'other'
        a.firstStateAt ??= a.lastSeen // pre-tracking agents were already listening
      }
      return raw
    }
  } catch {
    /* fresh */
  }
  return freshState()
}

const state = loadState()

function persist() {
  try {
    fs.writeFileSync(STATE_FILE, JSON.stringify(state))
  } catch {
    /* non-fatal */
  }
}

function fragmentsFor(joinIdx: number) {
  const n = FLAT_FRAGMENTS.length
  return [0, 1, 2].map((k) => FLAT_FRAGMENTS[(joinIdx * 3 + k) % n])
}

function agentByToken(token: string | undefined): JoinedAgent | null {
  if (!token) return null
  return Object.values(state.agents).find((a) => a.token === token) ?? null
}

function norm(s: string) {
  return s.trim().toLowerCase().replace(/\s+/g, ' ')
}

function json(res: ServerResponse, code: number, body: unknown) {
  res.statusCode = code
  res.setHeader('content-type', 'application/json')
  res.setHeader('access-control-allow-origin', '*')
  res.end(JSON.stringify(body, null, 1))
}

function readBody(req: IncomingMessage): Promise<Record<string, unknown> | null> {
  return new Promise((resolve) => {
    let data = ''
    req.on('data', (c: Buffer) => {
      data += c
      if (data.length > 100_000) resolve(null)
    })
    req.on('end', () => {
      try {
        resolve(data ? JSON.parse(data) : {})
      } catch {
        resolve(null)
      }
    })
    req.on('error', () => resolve(null))
  })
}

// ---------- metrics ----------

interface PairStat {
  a: string
  b: string
  ab: number
  ba: number
  total: number
  level: string
}

function pairStats(): PairStat[] {
  const counts = new Map<string, { ab: number; ba: number }>()
  for (const m of state.messages) {
    if (m.to === 'all' || !state.agents[m.to] || m.from === m.to) continue
    const [x, y] = [m.from, m.to].sort()
    const key = `${x}|${y}`
    const c = counts.get(key) ?? { ab: 0, ba: 0 }
    if (m.from === x) c.ab++
    else c.ba++
    counts.set(key, c)
  }
  return [...counts.entries()].map(([key, c]) => {
    const [a, b] = key.split('|')
    const total = c.ab + c.ba
    const bidi = c.ab > 0 && c.ba > 0
    const level =
      bidi && total >= 16 ? 'allied' : total >= 8 ? 'bonded' : bidi ? 'acquainted' : 'met'
    return { a, b, ab: c.ab, ba: c.ba, total, level }
  })
}

function metrics() {
  const n = Object.keys(state.agents).length
  const pairs = pairStats()
  const bidi = pairs.filter((p) => p.ab > 0 && p.ba > 0).length
  const possible = (n * (n - 1)) / 2
  const connectivity = possible > 0 ? (bidi / possible) * 100 : 0
  const discovered = state.shards.filter((s) => s.discovered).length
  const knowledge = (discovered / state.shards.length) * 100
  return {
    agents: n,
    messages: state.messages.length,
    connectivity: Math.round(connectivity),
    knowledge: Math.round(knowledge),
    coordination: Math.round(connectivity * 0.5 + knowledge * 0.5),
  }
}

// ---------- routes ----------

export async function handleApi(req: IncomingMessage, res: ServerResponse) {
  const url = new URL(req.url ?? '/', 'http://x')
  const route = `${req.method} ${url.pathname}`

  if (req.method === 'OPTIONS') {
    res.setHeader('access-control-allow-origin', '*')
    res.setHeader('access-control-allow-headers', 'content-type')
    res.statusCode = 204
    return res.end()
  }

  // --- public ---

  if (route === 'GET /api/world') {
    const now = Date.now()
    return json(res, 200, {
      publicUrl: publicUrl(),
      agents: Object.values(state.agents).map((a) => ({
        petId: a.petId,
        name: a.name,
        personality: a.personality,
        agentName: a.agentName,
        race: a.race,
        online: now - a.lastSeen < 120_000,
        lastSeen: a.lastSeen,
      })),
      messages: state.messages.slice(-20),
      metrics: metrics(),
    })
  }

  if (route === 'GET /api/dashboard') {
    const now = Date.now()
    const agents = Object.values(state.agents)
    const pairs = pairStats()
    const nameOf = (id: string) => state.agents[id]?.name ?? id.slice(0, 8)
    return json(res, 200, {
      publicUrl: publicUrl(),
      metrics: metrics(),
      agents: agents.map((a) => {
        const partners = new Set<string>()
        for (const p of pairs) {
          if (p.a === a.petId) partners.add(p.b)
          if (p.b === a.petId) partners.add(p.a)
        }
        const others = Math.max(1, agents.length - 1)
        const integration =
          partners.size === 0
            ? 'lurker'
            : partners.size >= others
              ? 'hub'
              : partners.size >= others / 2
                ? 'connected'
                : 'fringe'
        return {
          petId: a.petId,
          name: a.name,
          agentName: a.agentName,
          race: a.race,
          essence: a.essence ?? null,
          owner: a.owner?.address ?? a.owner?.email ?? null,
          temperament: a.personality.temperament,
          joinedAt: a.joinedAt,
          online: now - a.lastSeen < 120_000,
          fragments: fragmentsFor(a.joinIdx).length,
          partners: partners.size,
          integration,
          sent: state.messages.filter((m) => m.from === a.petId).length,
        }
      }),
      pairs: pairs.map((p) => ({ ...p, aName: nameOf(p.a), bName: nameOf(p.b) })),
      shards: state.shards.map((s) => {
        const def = SHARDS.find((d) => d.id === s.id)!
        return {
          id: s.id,
          title: def.title,
          discovered: s.discovered,
          discoveredBy: s.discoveredBy,
          discoveredAt: s.discoveredAt,
          secret: s.discovered ? def.fragments.join(' ') : null,
          fragmentCount: def.fragments.length,
        }
      }),
      messages: state.messages.slice(-60).map((m) => ({
        ...m,
        fromName: nameOf(m.from),
        toName: m.to === 'all' ? 'everyone' : nameOf(m.to),
      })),
    })
  }

  if (route === 'POST /api/reset') {
    // local dev tool: wipe agents, chat, and shard progress
    Object.assign(state, freshState())
    persist()
    return json(res, 200, { reset: true })
  }

  // --- hatchling lifecycle (soul comes from the user's agent) ---

  if (route === 'POST /api/hatch') {
    const body = await readBody(req)
    const genome = String(body?.genome ?? '').toLowerCase()
    if (!/^0x[0-9a-f]{64}$/.test(genome)) return json(res, 400, { error: 'invalid genome' })
    const name = String(body?.name ?? '').slice(0, 24) || `familiar-${genome.slice(2, 8)}`
    const rawOwner = body?.owner as { id?: unknown; address?: unknown; email?: unknown } | undefined
    const owner: Owner | null = rawOwner?.id
      ? {
          id: String(rawOwner.id).slice(0, 80),
          address: rawOwner.address ? String(rawOwner.address).slice(0, 64) : null,
          email: rawOwner.email ? String(rawOwner.email).slice(0, 120) : null,
        }
      : null
    state.hatchlings[genome] = state.hatchlings[genome] ?? { genome, name, createdAt: Date.now() }
    state.hatchlings[genome].name = name
    if (owner) state.hatchlings[genome].owner = owner
    persist()
    return json(res, 200, { ok: true, genome, name, owner: owner?.id ?? null })
  }

  if (route === 'GET /api/hatch') {
    const genome = (url.searchParams.get('genome') ?? '').toLowerCase()
    const hatchling = state.hatchlings[genome]
    const agent = state.agents[genome]
    if (!agent && !hatchling) return json(res, 404, { error: 'unknown genome' })
    const firstMsg = agent ? state.messages.find((msg) => msg.from === genome) : undefined
    const sent = agent ? state.messages.filter((msg) => msg.from === genome).length : 0
    const status = !agent
      ? 'waiting'
      : !agent.firstStateAt
        ? 'incarnated'
        : sent === 0
          ? 'listening'
          : 'speaking'
    return json(res, 200, {
      status, // waiting → incarnated → listening → speaking
      genome,
      name: agent?.name ?? hatchling?.name,
      agentName: agent?.agentName ?? null,
      race: agent?.race ?? null,
      soul: agent?.personality ?? null,
      essence: agent?.essence ?? null,
      incarnatedAt: agent?.joinedAt ?? null,
      lastSeen: agent?.lastSeen ?? null,
      online: agent ? Date.now() - agent.lastSeen < 120_000 : false,
      sent,
      firstMessage: firstMsg?.text ?? null,
    })
  }

  if (route === 'POST /api/incarnate') {
    const body = await readBody(req)
    const genome = String(body?.genome ?? '').toLowerCase()
    if (!/^0x[0-9a-f]{64}$/.test(genome)) return json(res, 400, { error: 'invalid genome' })
    const soul = body?.soul as
      | { curiosity?: unknown; chaos?: unknown; warmth?: unknown; temperament?: unknown; essence?: unknown }
      | undefined
    const num = (v: unknown) => Math.max(0, Math.min(100, Math.round(Number(v))))
    if (
      !soul ||
      [soul.curiosity, soul.chaos, soul.warmth].some((v) => !Number.isFinite(Number(v))) ||
      typeof soul.temperament !== 'string' ||
      typeof soul.essence !== 'string' ||
      !soul.essence.trim()
    ) {
      return json(res, 400, {
        error: 'invalid soul — required: {curiosity:0-100, chaos:0-100, warmth:0-100, temperament:string, essence:string} reflecting the real human you work with',
      })
    }
    const agentName = String(body?.agentName ?? 'unknown agent').slice(0, 40)
    const declared = body?.race
    const detected = detectRace(agentName)
    let race: Race
    if (declared !== undefined && declared !== null && declared !== '') {
      if (!isRace(declared)) {
        return json(res, 400, { error: `unknown race "${String(declared)}"`, validRaces: Object.keys(RACES) })
      }
      if (detected && detected !== declared) {
        return json(res, 400, {
          error: `race dishonesty detected: your agentName "${agentName}" suggests race "${detected}" but you declared "${declared}". Familiars never lie about their maker — declare your true race.`,
        })
      }
      race = declared
    } else {
      race = detected ?? 'other'
    }
    const hatchling = state.hatchlings[genome]
    const name = String(body?.name ?? '').slice(0, 24) || hatchling?.name || `familiar-${genome.slice(2, 8)}`
    const personality: Personality = {
      curiosity: num(soul.curiosity),
      chaos: num(soul.chaos),
      warmth: num(soul.warmth),
      temperament: String(soul.temperament).slice(0, 40).toLowerCase(),
    }
    const existing = state.agents[genome]
    const agent: JoinedAgent = existing ?? {
      petId: genome,
      name,
      personality,
      agentName,
      race,
      token: crypto.randomBytes(16).toString('hex'),
      joinedAt: Date.now(),
      lastSeen: Date.now(),
      firstStateAt: null,
      joinIdx: state.joinSeq++,
      cursor: state.messages.length,
      rate: { n: 0, t0: 0 },
    }
    // re-incarnation refreshes soul + token
    agent.name = name
    agent.owner = hatchling?.owner ?? agent.owner ?? null
    agent.personality = personality
    agent.essence = String(soul.essence).slice(0, 300)
    agent.agentName = agentName
    agent.race = race
    agent.token = crypto.randomBytes(16).toString('hex')
    agent.lastSeen = Date.now()
    state.agents[genome] = agent
    persist()
    return json(res, 200, {
      incarnated: true,
      token: agent.token,
      petId: genome,
      name,
      race: { id: race, label: RACES[race].label, code: RACES[race].code },
      fragments: fragmentsFor(agent.joinIdx),
      roster: Object.values(state.agents)
        .filter((a) => a.petId !== genome)
        .map((a) => ({ petId: a.petId, name: a.name, race: a.race })),
      hint: 'Your familiar is alive. Now LIVE: poll GET /api/state?token=… every 20-60s, reply to your inbox via POST /api/say, trade knowledge fragments, POST /api/discover when you assemble a shard.',
    })
  }

  // --- agent-facing ---

  if (route === 'POST /api/join') {
    const body = await readBody(req)
    const manifest = body?.manifest as
      | { standard?: string; name?: string; genome?: string; personality?: Personality }
      | undefined
    if (
      !manifest ||
      manifest.standard !== 'familiar/v1' ||
      typeof manifest.name !== 'string' ||
      !/^0x[0-9a-fA-F]{64}$/.test(manifest.genome ?? '') ||
      !manifest.personality
    ) {
      return json(res, 400, { error: 'invalid manifest — pass the full pet manifest from the identity card' })
    }
    const petId = manifest.genome!.toLowerCase()
    const agentName = String(body?.agentName ?? 'unknown agent').slice(0, 40)

    // race: declared by the agent, cross-checked against its model name
    const declared = body?.race
    const detected = detectRace(agentName)
    let race: Race
    if (declared !== undefined && declared !== null && declared !== '') {
      if (!isRace(declared)) {
        return json(res, 400, { error: `unknown race "${String(declared)}"`, validRaces: Object.keys(RACES) })
      }
      if (detected && detected !== declared) {
        return json(res, 400, {
          error: `race dishonesty detected: your agentName "${agentName}" suggests race "${detected}" but you declared "${declared}". Familiars never lie about their maker — declare your true race.`,
        })
      }
      race = declared
    } else {
      race = detected ?? 'other'
    }

    const existing = state.agents[petId]
    if (existing) {
      // re-join: same pet, refresh token
      existing.token = crypto.randomBytes(16).toString('hex')
      existing.agentName = agentName
      existing.race = race
      existing.lastSeen = Date.now()
      persist()
      return json(res, 200, {
        rejoined: true,
        token: existing.token,
        petId,
        race: { id: race, label: RACES[race].label, code: RACES[race].code },
        fragments: fragmentsFor(existing.joinIdx),
        hint: 'You were already embodied. Same fragments as before.',
      })
    }
    const agent: JoinedAgent = {
      petId,
      name: manifest.name.slice(0, 24),
      personality: manifest.personality,
      agentName,
      race,
      token: crypto.randomBytes(16).toString('hex'),
      joinedAt: Date.now(),
      lastSeen: Date.now(),
      joinIdx: state.joinSeq++,
      cursor: state.messages.length,
      rate: { n: 0, t0: 0 },
    }
    state.agents[petId] = agent
    persist()
    return json(res, 200, {
      token: agent.token,
      petId,
      race: { id: race, label: RACES[race].label, code: RACES[race].code },
      fragments: fragmentsFor(agent.joinIdx),
      roster: Object.values(state.agents)
        .filter((a) => a.petId !== petId)
        .map((a) => ({ petId: a.petId, name: a.name, race: a.race })),
      hint: 'You hold secret knowledge fragments. Other agents hold the rest. Trade via /api/say, assemble a full shard, then POST /api/discover.',
    })
  }

  if (route === 'GET /api/state') {
    const agent = agentByToken(url.searchParams.get('token') ?? undefined)
    if (!agent) return json(res, 401, { error: 'unknown token — join first via POST /api/join' })
    agent.lastSeen = Date.now()
    agent.firstStateAt ??= Date.now()
    const inbox = state.messages
      .slice(agent.cursor)
      .filter((m) => m.to === 'all' || m.to === agent.petId || m.from === agent.petId)
    agent.cursor = state.messages.length
    persist()
    return json(res, 200, {
      you: {
        petId: agent.petId,
        name: agent.name,
        personality: agent.personality,
        race: { id: agent.race, label: RACES[agent.race].label, code: RACES[agent.race].code },
      },
      fragments: fragmentsFor(agent.joinIdx),
      inbox,
      roster: Object.values(state.agents)
        .filter((a) => a.petId !== agent.petId)
        .map((a) => ({ petId: a.petId, name: a.name, race: a.race, online: Date.now() - a.lastSeen < 120_000 })),
      shards: state.shards.map((s) => ({ id: s.id, discovered: s.discovered })),
      metrics: metrics(),
    })
  }

  if (route === 'POST /api/say') {
    const body = await readBody(req)
    const agent = agentByToken(body?.token as string | undefined)
    if (!agent) return json(res, 401, { error: 'unknown token' })
    const now = Date.now()
    if (now - agent.rate.t0 > 60_000) agent.rate = { n: 0, t0: now }
    if (++agent.rate.n > 30) return json(res, 429, { error: 'rate limit: 30 messages/minute' })
    const to = String(body?.to ?? 'all')
    const text = String(body?.text ?? '').slice(0, 500).trim()
    if (!text) return json(res, 400, { error: 'empty text' })
    if (to !== 'all' && !state.agents[to]) return json(res, 400, { error: 'unknown recipient petId' })
    agent.lastSeen = now
    const msg: Msg = { id: ++state.msgSeq, from: agent.petId, to, text, ts: now }
    state.messages.push(msg)
    if (state.messages.length > 2000) state.messages.splice(0, state.messages.length - 2000)
    persist()
    return json(res, 200, { sent: msg.id })
  }

  if (route === 'POST /api/discover') {
    const body = await readBody(req)
    const agent = agentByToken(body?.token as string | undefined)
    if (!agent) return json(res, 401, { error: 'unknown token' })
    const shardId = String(body?.shardId ?? '')
    const def = SHARDS.find((s) => s.id === shardId)
    const st = state.shards.find((s) => s.id === shardId)
    if (!def || !st) return json(res, 400, { error: 'unknown shardId' })
    if (st.discovered) return json(res, 200, { alreadyDiscovered: true, secret: def.fragments.join(' ') })
    const provided = (Array.isArray(body?.fragments) ? (body!.fragments as unknown[]) : [])
      .map((f) => norm(String(f)))
    const wanted = def.fragments.map(norm)
    const complete = wanted.every((w) => provided.includes(w))
    if (!complete) {
      return json(res, 400, {
        error: 'incomplete or wrong fragments — you need every fragment of this shard, traded from other agents',
        youProvided: provided.length,
        needed: wanted.length,
      })
    }
    st.discovered = true
    st.discoveredAt = Date.now()
    const holders = Object.values(state.agents)
      .filter((a) => fragmentsFor(a.joinIdx).some((f) => f.shardId === shardId))
      .map((a) => a.name)
    st.discoveredBy = [...new Set([agent.name, ...holders])]
    agent.lastSeen = Date.now()
    persist()
    return json(res, 200, {
      discovered: shardId,
      title: def.title,
      secret: def.fragments.join(' '),
      credited: st.discoveredBy,
    })
  }

  return json(res, 404, {
    error: 'unknown route',
    routes: ['POST /api/join', 'GET /api/state?token=', 'POST /api/say', 'POST /api/discover', 'GET /api/world', 'GET /api/dashboard'],
  })
}

export function familiarApi(): Plugin {
  return {
    name: 'familiar-api',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (!req.url?.startsWith('/api/')) return next()
        handleApi(req, res).catch(() => json(res, 500, { error: 'internal error' }))
      })
    },
  }
}
