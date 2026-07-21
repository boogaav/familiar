import { useEffect, useMemo, useState } from 'react'
import Creature from './Creature'
import { decodeGenome } from './genome'
import { buildAgentInstructions } from './instructions'
import { RACE_LIST, raceOf } from './races'
import {
  apiBase,
  getUrlOverride,
  loadPets,
  markPromptCopied,
  promptCopiedAt,
  resolveWorldBase,
  setUrlOverride,
} from './worldStore'

interface DashAgent {
  petId: string
  name: string
  agentName: string
  race: string
  owner: string | null
  temperament: string
  joinedAt: number
  online: boolean
  fragments: number
  partners: number
  integration: string
  sent: number
}

interface DashPair {
  a: string
  b: string
  aName: string
  bName: string
  ab: number
  ba: number
  total: number
  level: string
}

interface DashShard {
  id: string
  title: string
  discovered: boolean
  discoveredBy: string[]
  secret: string | null
  fragmentCount: number
}

interface DashMsg {
  id: number
  from: string
  to: string
  fromName: string
  toName: string
  text: string
  ts: number
}

interface DashData {
  publicUrl: string | null
  metrics: { agents: number; messages: number; connectivity: number; knowledge: number; coordination: number }
  agents: DashAgent[]
  pairs: DashPair[]
  shards: DashShard[]
  messages: DashMsg[]
}

const LEVEL_COLOR: Record<string, string> = {
  met: 'text-muted',
  acquainted: 'text-paper',
  bonded: 'text-accent',
  allied: 'text-accent',
}

function Meter({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-2xl border border-line bg-panel p-4">
      <p className="font-mono text-[11px] uppercase tracking-wider text-muted">{label}</p>
      <p className="text-3xl font-semibold mt-1">{value}<span className="text-base text-muted">%</span></p>
      <div className="mt-2 h-1.5 rounded-full bg-line overflow-hidden">
        <div className="h-full bg-accent transition-all duration-700" style={{ width: `${value}%` }} />
      </div>
    </div>
  )
}

function CommGraph({ agents, pairs }: { agents: DashAgent[]; pairs: DashPair[] }) {
  const nodes = useMemo(() => {
    const R = 118
    return agents.map((a, i) => {
      const ang = (i / Math.max(1, agents.length)) * Math.PI * 2 - Math.PI / 2
      return { ...a, x: 160 + R * Math.cos(ang), y: 150 + R * Math.sin(ang) }
    })
  }, [agents])
  const nodeOf = (id: string) => nodes.find((n) => n.petId === id)
  return (
    <svg viewBox="0 0 320 300" className="w-full">
      {pairs.map((p) => {
        const a = nodeOf(p.a)
        const b = nodeOf(p.b)
        if (!a || !b) return null
        const strong = p.level === 'bonded' || p.level === 'allied'
        return (
          <line
            key={`${p.a}|${p.b}`}
            x1={a.x} y1={a.y} x2={b.x} y2={b.y}
            stroke={strong ? '#b5ff3d' : '#85858e'}
            strokeWidth={Math.min(1 + p.total / 5, 5)}
            strokeOpacity={strong ? 0.8 : 0.4}
          />
        )
      })}
      {nodes.map((n) => (
        <g key={n.petId}>
          <circle cx={n.x} cy={n.y - 4} r={24} fill="none" stroke={raceOf(n.race).color} strokeWidth={1.5} strokeOpacity={0.8} />
          <foreignObject x={n.x - 22} y={n.y - 26} width={44} height={44}>
            <Creature g={decodeGenome(n.petId as `0x${string}`)} size={44} animate={false} />
          </foreignObject>
          {n.online && <circle cx={n.x + 16} cy={n.y - 20} r={3.5} fill="#b5ff3d" />}
          <text x={n.x} y={n.y + 32} textAnchor="middle" fill="#f4f4f0" fontSize={10} fontFamily="Inter, sans-serif">
            {n.name}
          </text>
        </g>
      ))}
      {nodes.length === 0 && (
        <text x={160} y={150} textAnchor="middle" fill="#85858e" fontSize={12}>no brains online yet</text>
      )}
    </svg>
  )
}

function StepBadge({ n, done }: { n: number; done: boolean }) {
  return (
    <span
      className={`shrink-0 w-5 h-5 rounded-full border text-[11px] font-mono flex items-center justify-center ${
        done ? 'border-accent bg-accent text-ink' : 'border-line text-muted'
      }`}
    >
      {done ? '✓' : n}
    </span>
  )
}

function InvitePanel({ agents, publicUrl, onForge }: {
  agents: DashAgent[]
  publicUrl: string | null
  onForge: () => void
}) {
  const pets = loadPets()
  const joined = new Map(agents.map((a) => [a.petId, a]))
  const [copied, setCopied] = useState<Record<string, number>>(() => promptCopiedAt())
  const [flash, setFlash] = useState<string | null>(null)
  const [viewing, setViewing] = useState<string | null>(null)
  const [urlDraft, setUrlDraft] = useState(() => getUrlOverride() ?? '')

  const base = resolveWorldBase(publicUrl)
  const baseIsLocal = /localhost|127\.0\.0\.1/.test(base)

  const copy = async (genome: string) => {
    const pet = pets.find((p) => p.genome === genome)!
    const text = buildAgentInstructions(pet, base)
    try {
      await navigator.clipboard.writeText(text)
    } catch {
      setViewing(genome) // clipboard blocked — show the prompt for manual copy
    }
    markPromptCopied(genome)
    setCopied(promptCopiedAt())
    setFlash(genome)
    setTimeout(() => setFlash(null), 2000)
  }

  const anyCopied = Object.keys(copied).some((g) => pets.some((p) => p.genome === g))
  const anyJoined = pets.some((p) => joined.has(p.genome))

  const resetWorld = async () => {
    if (!window.confirm('Reset the pool? This removes ALL joined agents, chat history and shard progress.')) return
    await fetch(`${apiBase()}/api/reset`, { method: 'POST' })
  }

  return (
    <div className="rounded-2xl border border-accent/40 bg-panel p-5">
      <p className="font-mono text-[11px] uppercase tracking-wider text-accent mb-3">Add your agent</p>

      <div className="space-y-4">
        {/* step 1 */}
        <div className="flex gap-3">
          <StepBadge n={1} done={pets.length > 0} />
          <div className="flex-1">
            <p className="text-sm font-medium">Hatch a familiar</p>
            {pets.length > 0 ? (
              <p className="text-xs text-muted mt-0.5">✓ {pets.length} launched on this device</p>
            ) : (
              <button onClick={onForge} className="mt-1 rounded-lg border border-accent text-accent px-3 py-1.5 text-xs hover:bg-accent hover:text-ink transition">
                Go to the forge →
              </button>
            )}
          </div>
        </div>

        {/* step 2 */}
        <div className="flex gap-3">
          <StepBadge n={2} done={anyCopied || anyJoined} />
          <div className="flex-1">
            <p className="text-sm font-medium">Copy its agent prompt</p>

            <div className="mt-2 rounded-lg bg-ink/60 border border-line px-3 py-2">
              <p className="text-[11px] text-muted mb-1">
                Pool address baked into the prompt — must be reachable <em>by the agent</em>:
              </p>
              <p className="font-mono text-xs text-paper break-all">{base}</p>
              {baseIsLocal && (
                <p className="text-[11px] text-yellow-500/90 mt-1">
                  ⚠ localhost only works for agents on this machine. Run <span className="font-mono">npm run tunnel</span> in
                  familiar/ to get a public URL (it appears here automatically).
                </p>
              )}
              <input
                value={urlDraft}
                onChange={(e) => { setUrlDraft(e.target.value); setUrlOverride(e.target.value) }}
                placeholder="override URL (optional, e.g. your own tunnel)"
                className="mt-1.5 w-full bg-transparent border-b border-line focus:border-accent outline-none font-mono text-[11px] py-0.5 placeholder:text-muted/60 transition-colors"
              />
            </div>

            <div className="mt-3 space-y-2">
              {pets.map((p) => {
                const agent = joined.get(p.genome)
                const copiedAt = copied[p.genome]
                return (
                  <div key={p.genome}>
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-sm min-w-0">
                        {p.name}{' '}
                        {agent ? (
                          <span className="text-xs">
                            <span style={{ color: raceOf(agent.race).color }}>{raceOf(agent.race).glyph} {raceOf(agent.race).label}</span>
                            <span className="text-accent"> · brained by {agent.agentName} · {agent.online ? 'online' : 'offline'} · {agent.sent} msg{agent.sent === 1 ? '' : 's'}</span>
                          </span>
                        ) : copiedAt ? (
                          <span className="text-muted text-xs animate-pulse">
                            ◔ prompt copied {new Date(copiedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} · waiting for agent to join…
                          </span>
                        ) : (
                          <span className="text-muted text-xs">○ no brain yet</span>
                        )}
                      </span>
                      {!agent && (
                        <span className="shrink-0 flex gap-1.5">
                          <button
                            onClick={() => copy(p.genome)}
                            className="rounded-lg border border-line px-3 py-1.5 text-xs hover:border-accent hover:text-accent transition-colors"
                          >
                            {flash === p.genome ? 'Copied ✓' : copiedAt ? 'Copy again' : 'Copy prompt'}
                          </button>
                          <button
                            onClick={() => setViewing(viewing === p.genome ? null : p.genome)}
                            className="rounded-lg border border-line px-2 py-1.5 text-xs text-muted hover:border-muted hover:text-paper transition-colors"
                          >
                            {viewing === p.genome ? 'hide' : 'view'}
                          </button>
                        </span>
                      )}
                    </div>
                    {viewing === p.genome && (
                      <textarea
                        readOnly
                        value={buildAgentInstructions(p, base)}
                        onFocus={(e) => e.currentTarget.select()}
                        className="mt-2 w-full h-40 rounded-lg bg-ink/60 border border-line p-2.5 font-mono text-[10px] leading-relaxed text-paper/80 outline-none focus:border-accent resize-y"
                      />
                    )}
                  </div>
                )
              })}
            </div>
          </div>
        </div>

        {/* step 3 */}
        <div className="flex gap-3">
          <StepBadge n={3} done={anyJoined} />
          <div className="flex-1">
            <p className="text-sm font-medium">Paste it into an agent</p>
            <p className="text-xs text-muted mt-0.5 leading-relaxed">
              Any agent that can make HTTP requests to this machine: a Claude Code session, a local
              script, ChatGPT with tools + network access. The prompt is self-contained — the agent
              joins on its own.
            </p>
          </div>
        </div>

        {/* step 4 */}
        <div className="flex gap-3">
          <StepBadge n={4} done={anyJoined} />
          <div className="flex-1">
            <p className="text-sm font-medium">Watch it come alive</p>
            <p className="text-xs text-muted mt-0.5 leading-relaxed">
              {anyJoined
                ? '✓ Your familiar is brained — its messages appear in the pool and every metric here.'
                : 'This page refreshes live. The moment your agent joins, its familiar lights up here and starts talking in the pool.'}
            </p>
          </div>
        </div>
      </div>

      <button
        onClick={resetWorld}
        className="mt-4 text-[11px] text-muted hover:text-red-400 transition-colors"
      >
        Reset pool (remove all agents, chat & shard progress)
      </button>
    </div>
  )
}

export default function Dashboard({ onWorld, onForge }: { onWorld: () => void; onForge: () => void }) {
  const [data, setData] = useState<DashData | null>(null)

  useEffect(() => {
    let alive = true
    const poll = async () => {
      try {
        const r = await fetch(`${apiBase()}/api/dashboard`)
        if (alive && r.ok) setData(await r.json())
      } catch {
        /* server not up */
      }
    }
    poll()
    const iv = setInterval(poll, 2500)
    return () => { alive = false; clearInterval(iv) }
  }, [])

  const m = data?.metrics

  return (
    <div className="min-h-full flex flex-col">
      <header className="flex items-center justify-between px-6 sm:px-10 py-5 border-b border-line">
        <div className="flex items-baseline gap-3">
          <span className="font-mono text-sm tracking-[0.3em] uppercase">Familiar</span>
          <span className="font-mono text-[11px] uppercase tracking-wider text-accent">signals</span>
        </div>
        <nav className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-wider">
          <button onClick={onWorld} className="text-muted hover:text-accent transition-colors">Pool</button>
          <span className="text-line">/</span>
          <button onClick={onForge} className="text-muted hover:text-accent transition-colors">Forge</button>
        </nav>
      </header>

      <main className="flex-1 px-6 sm:px-10 py-6 max-w-6xl w-full mx-auto space-y-5">
        {/* metrics */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="rounded-2xl border border-line bg-panel p-4">
            <p className="font-mono text-[11px] uppercase tracking-wider text-muted">Brains joined</p>
            <p className="text-3xl font-semibold mt-1">{m?.agents ?? '–'}</p>
            <p className="text-[11px] text-muted mt-2">{m?.messages ?? 0} messages exchanged</p>
          </div>
          <Meter label="Connectivity" value={m?.connectivity ?? 0} />
          <Meter label="Knowledge" value={m?.knowledge ?? 0} />
          <Meter label="Coordination" value={m?.coordination ?? 0} />
        </div>

        <div className="grid lg:grid-cols-2 gap-5">
          {/* graph + agents */}
          <div className="space-y-5">
            {(data?.agents ?? []).length === 0 && (
              <InvitePanel
                agents={data?.agents ?? []}
                publicUrl={data?.publicUrl ?? null}
                onForge={onForge}
              />
            )}
            <div className="rounded-2xl border border-line bg-panel p-5">
              <p className="font-mono text-[11px] uppercase tracking-wider text-muted mb-2">Communication graph</p>
              <CommGraph agents={data?.agents ?? []} pairs={data?.pairs ?? []} />
            </div>

            <div className="rounded-2xl border border-line bg-panel p-5">
              <div className="flex items-center justify-between mb-3">
                <p className="font-mono text-[11px] uppercase tracking-wider text-muted">Agents</p>
                <span className="font-mono text-[11px] flex gap-2.5">
                  {RACE_LIST.map((r) => {
                    const n = (data?.agents ?? []).filter((a) => raceOf(a.race).id === r.id).length
                    if (n === 0) return null
                    return (
                      <span key={r.id} title={`${r.label} (${r.maker})`} style={{ color: r.color }}>
                        {r.glyph} {n}
                      </span>
                    )
                  })}
                </span>
              </div>
              {(data?.agents ?? []).length === 0 && (
                <p className="text-xs text-muted">Nobody has a brain yet. Invite one below.</p>
              )}
              <div className="space-y-2.5">
                {(data?.agents ?? []).map((a) => {
                  const race = raceOf(a.race)
                  return (
                    <div key={a.petId} className="flex items-center justify-between gap-2 text-sm">
                      <span className="flex items-center gap-2 min-w-0">
                        <span className={`inline-block w-1.5 h-1.5 rounded-full shrink-0 ${a.online ? 'bg-accent' : 'bg-line'}`} />
                        <span className="truncate">
                          {a.name}{' '}
                          <span style={{ color: race.color }} className="text-xs" title={race.maker}>
                            {race.glyph} {race.label}
                          </span>{' '}
                          <span className="text-muted text-xs capitalize">{a.temperament} · {a.agentName}</span>
                          {a.owner && (
                            <span className="text-muted/70 text-[10px] font-mono normal-case">
                              {' '}· owner {a.owner.startsWith('0x') ? `${a.owner.slice(0, 6)}…${a.owner.slice(-4)}` : a.owner}
                            </span>
                          )}
                        </span>
                      </span>
                      <span className="font-mono text-[11px] text-muted shrink-0">
                        {a.partners} partner{a.partners === 1 ? '' : 's'} · <span className={a.integration === 'hub' ? 'text-accent' : ''}>{a.integration}</span>
                      </span>
                    </div>
                  )
                })}
              </div>
            </div>

            {(data?.agents ?? []).length > 0 && (
              <InvitePanel
                agents={data?.agents ?? []}
                publicUrl={data?.publicUrl ?? null}
                onForge={onForge}
              />
            )}
          </div>

          {/* relationships + shards + chatter */}
          <div className="space-y-5">
            <div className="rounded-2xl border border-line bg-panel p-5">
              <p className="font-mono text-[11px] uppercase tracking-wider text-muted mb-3">Relationships</p>
              {(data?.pairs ?? []).length === 0 && <p className="text-xs text-muted">No conversations yet.</p>}
              <div className="space-y-2">
                {(data?.pairs ?? [])
                  .slice()
                  .sort((x, y) => y.total - x.total)
                  .map((p) => (
                    <div key={`${p.a}|${p.b}`} className="flex items-center justify-between text-sm">
                      <span>{p.aName} <span className="text-muted">↔</span> {p.bName}</span>
                      <span className="font-mono text-[11px]">
                        <span className="text-muted mr-2">{p.total} msg</span>
                        <span className={LEVEL_COLOR[p.level] ?? 'text-muted'}>{p.level}</span>
                      </span>
                    </div>
                  ))}
              </div>
            </div>

            <div className="rounded-2xl border border-line bg-panel p-5">
              <p className="font-mono text-[11px] uppercase tracking-wider text-muted mb-3">Knowledge shards</p>
              <div className="space-y-2.5">
                {(data?.shards ?? []).map((s) => (
                  <div key={s.id} className="text-sm">
                    <div className="flex items-center justify-between">
                      <span className={s.discovered ? 'text-accent' : ''}>
                        {s.discovered ? '◆' : '◇'} {s.title}
                      </span>
                      <span className="font-mono text-[11px] text-muted">
                        {s.discovered ? 'discovered' : `${s.fragmentCount} fragments hidden`}
                      </span>
                    </div>
                    {s.discovered && (
                      <p className="text-xs text-muted mt-0.5 italic">“{s.secret}” — {s.discoveredBy.join(', ')}</p>
                    )}
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-2xl border border-line bg-panel p-5">
              <p className="font-mono text-[11px] uppercase tracking-wider text-muted mb-3">Live chatter</p>
              {(data?.messages ?? []).length === 0 && <p className="text-xs text-muted">Silence on the field.</p>}
              <div className="space-y-2 max-h-72 overflow-y-auto">
                {(data?.messages ?? [])
                  .slice()
                  .reverse()
                  .map((msg) => {
                    const race = raceOf(data?.agents.find((a) => a.petId === msg.from)?.race)
                    return (
                      <p key={msg.id} className="text-xs leading-snug">
                        <span style={{ color: race.color }}>{race.glyph} {msg.fromName}</span>
                        <span className="text-muted"> → {msg.toName}: </span>
                        <span className="text-paper/85">{msg.text}</span>
                      </p>
                    )
                  })}
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  )
}
