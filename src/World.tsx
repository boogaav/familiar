import { useEffect, useRef, useState } from 'react'
import Creature from './Creature'
import { decodeGenome, defaultPersonality, suggestName, type Genome, type Personality } from './genome'
import { raceOf } from './races'
import { apiBase } from './worldStore'
import {
  GENESIS_SEEDS,
  KIND_GLYPH,
  feedLine,
  loadPets,
  makeLines,
  pickKind,
  type EncounterKind,
  type Line,
} from './worldStore'

interface Entity {
  id: string
  name: string
  genome: Genome
  p: Personality
  mine: boolean
  x: number
  y: number
  vx: number
  vy: number
  encounterId: string | null
}

interface ActiveEncounter {
  id: string
  a: Entity
  b: Entity
  kind: EncounterKind
  lines: Line[]
  idx: number
  frames: number
}

interface FeedEvent {
  id: number
  glyph: string
  text: string
}

const LINE_FRAMES = 55 // ~1.8s per line at 30fps
const PAIR_COOLDOWN = 450 // ~15s
const MEET_DIST = 11

function spawn(e: Omit<Entity, 'x' | 'y' | 'vx' | 'vy' | 'encounterId'>): Entity {
  return {
    ...e,
    x: 8 + Math.random() * 84,
    y: 14 + Math.random() * 68,
    vx: (Math.random() - 0.5) * 0.2,
    vy: (Math.random() - 0.5) * 0.2,
    encounterId: null,
  }
}

function buildEntities(): Entity[] {
  const mine = loadPets()
  const mineSeeds = new Set(mine.map((p) => p.genome))
  const npcs = GENESIS_SEEDS.filter((s) => !mineSeeds.has(s)).map((seed) => ({
    id: seed as string,
    name: suggestName(seed),
    genome: decodeGenome(seed),
    p: defaultPersonality(seed),
    mine: false,
  }))
  const owned = mine.map((p) => ({
    id: p.genome as string,
    name: p.name,
    genome: decodeGenome(p.genome),
    p: p.personality,
    mine: true,
  }))
  return [...npcs, ...owned].map(spawn)
}

export default function World({ onBack, onSignals }: { onBack: () => void; onSignals: () => void }) {
  const entitiesRef = useRef<Entity[]>([])
  const encountersRef = useRef<Map<string, ActiveEncounter>>(new Map())
  const cooldownRef = useRef<Map<string, number>>(new Map())
  const frameRef = useRef(0)
  const brainedRef = useRef<Set<string>>(new Set())
  const raceRef = useRef<Map<string, string>>(new Map())
  const liveMsgRef = useRef<Map<string, { text: string; ts: number }>>(new Map())
  const [, setTick] = useState(0)
  const [feed, setFeed] = useState<FeedEvent[]>([])

  // poll the world API: brained (agent-inhabited) pets + their real messages
  useEffect(() => {
    let alive = true
    const poll = async () => {
      try {
        const r = await fetch(`${apiBase()}/api/world`)
        if (!r.ok || !alive) return
        const data = (await r.json()) as {
          agents: { petId: string; name: string; personality: Personality; race: string }[]
          messages: { from: string; text: string; ts: number }[]
        }
        brainedRef.current = new Set(data.agents.map((a) => a.petId))
        raceRef.current = new Map(data.agents.map((a) => [a.petId, a.race]))
        for (const m of data.messages) {
          const prev = liveMsgRef.current.get(m.from)
          if (!prev || prev.ts < m.ts) liveMsgRef.current.set(m.from, { text: m.text, ts: m.ts })
        }
        // agents joined from other devices appear in the field too
        for (const a of data.agents) {
          if (!entitiesRef.current.some((e) => e.id === a.petId)) {
            entitiesRef.current.push(
              spawn({
                id: a.petId,
                name: a.name,
                genome: decodeGenome(a.petId as `0x${string}`),
                p: a.personality,
                mine: false,
              }),
            )
          }
        }
      } catch {
        /* API not reachable */
      }
    }
    poll()
    const iv = setInterval(poll, 2000)
    return () => { alive = false; clearInterval(iv) }
  }, [])

  useEffect(() => {
    entitiesRef.current = buildEntities()
    let raf = 0
    let last = 0
    let feedId = 0

    const step = () => {
      frameRef.current++
      const ents = entitiesRef.current
      const encounters = encountersRef.current
      const cooldowns = cooldownRef.current

      // movement
      for (const e of ents) {
        if (e.encounterId) continue
        const speed = 0.05 + e.p.curiosity * 0.0009
        // random walk
        e.vx += (Math.random() - 0.5) * 0.02
        e.vy += (Math.random() - 0.5) * 0.02
        // chaos darts
        if (e.p.chaos > 60 && Math.random() < 0.004) {
          e.vx = (Math.random() - 0.5) * 0.9
          e.vy = (Math.random() - 0.5) * 0.9
        }
        // warmth: drift toward nearest free familiar
        if (e.p.warmth > 40) {
          let best: Entity | null = null
          let bd = Infinity
          for (const o of ents) {
            if (o === e || o.encounterId) continue
            const d = (o.x - e.x) ** 2 + (o.y - e.y) ** 2
            if (d < bd) { bd = d; best = o }
          }
          if (best) {
            const pull = ((e.p.warmth - 40) / 60) * 0.004
            e.vx += (best.x - e.x) * pull * 0.05
            e.vy += (best.y - e.y) * pull * 0.05
          }
        }
        // clamp speed
        const v = Math.hypot(e.vx, e.vy)
        const max = speed * 3
        if (v > max) { e.vx = (e.vx / v) * max; e.vy = (e.vy / v) * max }
        e.x += e.vx
        e.y += e.vy
        // bounce off bounds
        if (e.x < 6) { e.x = 6; e.vx = Math.abs(e.vx) }
        if (e.x > 94) { e.x = 94; e.vx = -Math.abs(e.vx) }
        if (e.y < 12) { e.y = 12; e.vy = Math.abs(e.vy) }
        if (e.y > 84) { e.y = 84; e.vy = -Math.abs(e.vy) }
      }

      // start encounters
      for (let i = 0; i < ents.length; i++) {
        for (let j = i + 1; j < ents.length; j++) {
          const a = ents[i]
          const b = ents[j]
          if (a.encounterId || b.encounterId) continue
          // brained pets speak for themselves via the API — no canned dialogue
          if (brainedRef.current.has(a.id) || brainedRef.current.has(b.id)) continue
          const pairKey = `${a.id}|${b.id}`
          const until = cooldowns.get(pairKey) ?? 0
          if (frameRef.current < until) continue
          const d = Math.hypot(a.x - b.x, a.y - b.y)
          if (d > MEET_DIST) continue
          const kind = pickKind(a.p, b.p)
          const enc: ActiveEncounter = {
            id: pairKey,
            a,
            b,
            kind,
            lines: makeLines(kind),
            idx: 0,
            frames: 0,
          }
          a.encounterId = enc.id
          b.encounterId = enc.id
          a.vx = 0; a.vy = 0; b.vx = 0; b.vy = 0
          // separate the pair so they face off instead of overlapping
          const mx = (a.x + b.x) / 2
          const my = (a.y + b.y) / 2
          const ndx = (a.x - b.x) || 0.1
          const ndy = (a.y - b.y) || 0.1
          const nd = Math.hypot(ndx, ndy)
          a.x = Math.min(94, Math.max(6, mx + (ndx / nd) * 4.5))
          a.y = Math.min(84, Math.max(12, my + (ndy / nd) * 4.5))
          b.x = Math.min(94, Math.max(6, mx - (ndx / nd) * 4.5))
          b.y = Math.min(84, Math.max(12, my - (ndy / nd) * 4.5))
          encounters.set(enc.id, enc)
          const text = feedLine(a.name, b.name, kind)
          const ev = { id: ++feedId, glyph: KIND_GLYPH[kind], text }
          setFeed((f) => [ev, ...f].slice(0, 24))
        }
      }

      // advance encounters
      for (const enc of [...encounters.values()]) {
        enc.frames++
        if (enc.frames % LINE_FRAMES === 0) enc.idx++
        if (enc.idx >= enc.lines.length) {
          encounters.delete(enc.id)
          cooldownRef.current.set(enc.id, frameRef.current + PAIR_COOLDOWN)
          const dx = enc.b.x - enc.a.x || 0.1
          const dy = enc.b.y - enc.a.y || 0.1
          const d = Math.hypot(dx, dy)
          enc.a.encounterId = null
          enc.b.encounterId = null
          enc.a.vx = (-dx / d) * 0.25; enc.a.vy = (-dy / d) * 0.25
          enc.b.vx = (dx / d) * 0.25; enc.b.vy = (dy / d) * 0.25
        }
      }

      setTick((t) => t + 1)
    }

    const loop = (t: number) => {
      raf = requestAnimationFrame(loop)
      if (t - last >= 33) { last = t; step() }
    }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [])

  const ents = entitiesRef.current
  const encounters = [...encountersRef.current.values()]
  const bubbleFor = (e: Entity): { text: string; live: boolean } | null => {
    // real agent speech wins over simulated chatter
    const live = liveMsgRef.current.get(e.id)
    if (live && Date.now() - live.ts < 8000) return { text: live.text, live: true }
    if (!e.encounterId) return null
    const enc = encountersRef.current.get(e.encounterId)
    if (!enc) return null
    const line = enc.lines[Math.min(enc.idx, enc.lines.length - 1)]
    const speaker = line.speaker === 'a' ? enc.a : enc.b
    return speaker.id === e.id ? { text: line.text, live: false } : null
  }

  return (
    <div className="h-full flex flex-col">
      <header className="flex items-center justify-between px-6 sm:px-10 py-5 border-b border-line">
        <div className="flex items-baseline gap-3">
          <span className="font-mono text-sm tracking-[0.3em] uppercase">Familiar</span>
          <span className="font-mono text-[11px] uppercase tracking-wider text-accent">pool</span>
        </div>
        <div className="flex items-center gap-4">
          <span className="font-mono text-[11px] text-muted">
            {ents.length} familiars · {brainedRef.current.size} brained
          </span>
          <button
            onClick={onSignals}
            className="rounded-lg border border-line px-4 py-2 text-xs hover:border-accent hover:text-accent transition-colors"
          >
            Signals
          </button>
          <button
            onClick={onBack}
            className="rounded-lg border border-line px-4 py-2 text-xs hover:border-muted transition-colors"
          >
            + Hatch new
          </button>
        </div>
      </header>

      <div className="flex-1 flex min-h-0">
        {/* field */}
        <div className="relative flex-1 overflow-hidden">
          {brainedRef.current.size === 0 && (
            <button
              onClick={onSignals}
              className="absolute top-4 left-1/2 -translate-x-1/2 z-20 rounded-full border border-accent/50 bg-panel/90 px-4 py-2 text-xs text-accent hover:bg-accent hover:text-ink transition"
            >
              These familiars are running on autopilot — plug your own agent in via Signals →
            </button>
          )}
          {/* subtle grid */}
          <div
            className="absolute inset-0 opacity-[0.06]"
            style={{
              backgroundImage: 'radial-gradient(circle, #f4f4f0 1px, transparent 1px)',
              backgroundSize: '42px 42px',
            }}
          />

          {/* encounter glyphs at pair midpoints */}
          {encounters.map((enc) => (
            <div
              key={enc.id}
              className="absolute -translate-x-1/2 -translate-y-1/2 text-accent text-lg select-none"
              style={{ left: `${(enc.a.x + enc.b.x) / 2}%`, top: `${(enc.a.y + enc.b.y) / 2 - 3}%` }}
            >
              {KIND_GLYPH[enc.kind]}
            </div>
          ))}

          {/* creatures */}
          {ents.map((e) => {
            const bubble = bubbleFor(e)
            const brained = brainedRef.current.has(e.id)
            const race = brained ? raceOf(raceRef.current.get(e.id)) : null
            return (
              <div
                key={e.id}
                className="absolute -translate-x-1/2 -translate-y-1/2"
                style={{ left: `${e.x}%`, top: `${e.y}%` }}
              >
                {race && (
                  <div
                    className="absolute left-1/2 top-[32px] -translate-x-1/2 -translate-y-1/2 rounded-full border-2 pointer-events-none"
                    style={{ width: 72, height: 72, borderColor: race.color, opacity: 0.55 }}
                  />
                )}
                {bubble && (
                  <div
                    className={`absolute bottom-full mb-1 w-max max-w-[190px] rounded-xl text-[11px] leading-snug px-3 py-1.5 z-10 ${
                      bubble.live ? 'bg-accent text-ink font-medium' : 'bg-paper text-ink'
                    } ${
                      e.x < 18
                        ? 'left-0 rounded-bl-sm'
                        : e.x > 82
                          ? 'right-0 rounded-br-sm'
                          : 'left-1/2 -translate-x-1/2 rounded-bl-sm'
                    }`}
                  >
                    {bubble.text}
                  </div>
                )}
                <Creature g={e.genome} size={64} animate={!e.encounterId} />
                <p
                  className={`text-center text-[11px] font-medium -mt-1 ${e.mine ? 'text-accent' : 'text-muted'}`}
                >
                  {race && <span style={{ color: race.color }}>{race.glyph} </span>}
                  {e.name}
                </p>
              </div>
            )
          })}
        </div>

        {/* feed */}
        <aside className="hidden md:flex w-72 flex-col border-l border-line">
          <p className="px-5 pt-4 pb-2 font-mono text-[11px] uppercase tracking-wider text-muted">Field notes</p>
          <div className="flex-1 overflow-y-auto px-5 pb-5 space-y-2.5">
            {feed.length === 0 && (
              <p className="text-xs text-muted">Nothing yet. Familiars are sizing each other up…</p>
            )}
            {feed.map((ev) => (
              <p key={ev.id} className="text-xs leading-snug fade-up">
                <span className="text-accent mr-1.5">{ev.glyph}</span>
                <span className="text-paper/80">{ev.text}</span>
              </p>
            ))}
          </div>
        </aside>
      </div>
    </div>
  )
}
