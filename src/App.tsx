import { useEffect, useMemo, useRef, useState } from 'react'
import Creature from './Creature'
import {
  buildManifest,
  decodeGenome,
  manifestHash,
  randomSeed,
  suggestName,
  type Personality,
} from './genome'
import { connectWallet, getChainName, hasWallet, inscribe } from './chain'
import World from './World'
import Dashboard from './Dashboard'
import { buildIncarnationPrompt } from './instructions'
import { raceOf } from './races'
import { apiBase, markPromptCopied, resolveWorldBase, savePet } from './worldStore'

type Step = 0 | 1 | 2

const STEPS = ['Hatch', 'Brain', 'Alive']

export interface AuthInfo {
  ready: boolean
  authenticated: boolean
  userId: string | null
  address: string | null
  email: string | null
  login: () => void
  logout: () => void
}

interface HatchStatus {
  status: 'waiting' | 'incarnated' | 'listening' | 'speaking'
  name: string
  agentName: string | null
  race: string | null
  soul: Personality | null
  essence: string | null
  incarnatedAt: number | null
  lastSeen: number | null
  online: boolean
  sent: number
  firstMessage: string | null
}

function SoulBar({ label, value, low, high }: { label: string; value: number; low: string; high: string }) {
  return (
    <div>
      <div className="flex items-baseline justify-between">
        <span className="text-[11px] font-medium">{label}</span>
        <span className="font-mono text-[11px] text-muted">{value}</span>
      </div>
      <div className="h-1.5 rounded-full bg-line overflow-hidden mt-1">
        <div className="h-full bg-accent transition-all duration-1000" style={{ width: `${value}%` }} />
      </div>
      <div className="flex justify-between text-[10px] text-muted mt-0.5">
        <span>{low}</span>
        <span>{high}</span>
      </div>
    </div>
  )
}

function Stage({ state, title, children }: {
  state: 'done' | 'active' | 'todo'
  title: string
  children?: React.ReactNode
}) {
  return (
    <div className="flex gap-3">
      <span
        className={`shrink-0 w-5 h-5 rounded-full border font-mono text-[11px] flex items-center justify-center ${
          state === 'done'
            ? 'border-accent bg-accent text-ink'
            : state === 'active'
              ? 'border-accent text-accent animate-pulse'
              : 'border-line text-muted'
        }`}
      >
        {state === 'done' ? '✓' : state === 'active' ? '◔' : '○'}
      </span>
      <div className="flex-1 min-w-0 pb-1">
        <p className={`text-sm font-medium ${state === 'todo' ? 'text-muted' : ''}`}>{title}</p>
        {children}
      </div>
    </div>
  )
}

export default function App({ auth }: { auth: AuthInfo | null }) {
  const [view, setView] = useState<'forge' | 'world' | 'dash'>('forge')
  const [step, setStep] = useState<Step>(0)
  const [seed, setSeed] = useState(() => randomSeed())
  const genome = useMemo(() => decodeGenome(seed), [seed])
  const [name, setName] = useState('')

  const [hatch, setHatch] = useState<HatchStatus | null>(null)
  const [poolDown, setPoolDown] = useState(false)
  const savedRef = useRef<string | null>(null)
  const [copiedAt, setCopiedAt] = useState<number | null>(null)
  const [flash, setFlash] = useState(false)
  const [promptText, setPromptText] = useState<string | null>(null)
  const [showPrompt, setShowPrompt] = useState(false)

  const [account, setAccount] = useState<string | null>(null)
  const [chain, setChain] = useState<string>('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [tx, setTx] = useState<string | null>(null)

  const petName = hatch?.name || name || suggestName(seed)
  const soul = hatch?.soul ?? null
  const race = hatch?.race ? raceOf(hatch.race) : null

  const reroll = () => {
    setSeed(randomSeed())
    setName('')
    setHatch(null)
    setCopiedAt(null)
    setPromptText(null)
    setShowPrompt(false)
    setTx(null)
    setError(null)
    savedRef.current = null
  }

  // creation requires login when Privy is configured
  const mustLogin = !!auth && !auth.authenticated

  // register the hatchling, then move to the Brain step
  const goBrain = async () => {
    if (mustLogin) {
      auth.login()
      return
    }
    try {
      const r = await fetch(`${apiBase()}/api/hatch`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          genome: seed,
          name: name || suggestName(seed),
          owner: auth?.authenticated
            ? { id: auth.userId, address: auth.address, email: auth.email }
            : undefined,
        }),
      })
      setPoolDown(!r.ok)
    } catch {
      setPoolDown(true)
    }
    setStep(1)
  }

  // live hatch status while on Brain/Alive steps
  useEffect(() => {
    if (step < 1) return
    let alive = true
    const poll = async () => {
      try {
        const r = await fetch(`${apiBase()}/api/hatch?genome=${seed}`)
        if (!alive) return
        setPoolDown(false)
        if (!r.ok) {
          // 404 = registration was lost (e.g. pool was unreachable at hatch) — re-register
          if (r.status === 404) {
            fetch(`${apiBase()}/api/hatch`, {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({
                genome: seed,
                name: name || suggestName(seed),
                owner: auth?.authenticated
                  ? { id: auth.userId, address: auth.address, email: auth.email }
                  : undefined,
              }),
            }).catch(() => {})
          }
          return
        }
        const h = (await r.json()) as HatchStatus
        setHatch(h)
        if (h.soul && savedRef.current !== seed) {
          savedRef.current = seed
          savePet({
            name: h.name,
            genome: seed,
            personality: h.soul,
            hash: manifestHash(buildManifest(h.name, seed, h.soul)),
            tx: null,
            born: new Date(h.incarnatedAt ?? Date.now()).toISOString(),
          })
        }
      } catch {
        /* pool unreachable */
      }
    }
    poll()
    const iv = setInterval(poll, 2000)
    return () => { alive = false; clearInterval(iv) }
  }, [step, seed])

  const copyPrompt = async () => {
    let publicUrl: string | null = null
    try {
      const r = await fetch(`${apiBase()}/api/world`)
      publicUrl = ((await r.json()) as { publicUrl: string | null }).publicUrl
    } catch { /* fall back */ }
    const text = buildIncarnationPrompt(seed, name || suggestName(seed), resolveWorldBase(publicUrl))
    setPromptText(text)
    try {
      await navigator.clipboard.writeText(text)
    } catch {
      setShowPrompt(true)
    }
    markPromptCopied(seed)
    setCopiedAt(Date.now())
    setFlash(true)
    setTimeout(() => setFlash(false), 2000)
  }

  const doConnect = async () => {
    setError(null)
    setBusy(true)
    try {
      const acc = await connectWallet()
      setAccount(acc)
      setChain(await getChainName())
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Connection failed')
    } finally {
      setBusy(false)
    }
  }

  const doInscribe = async () => {
    if (!soul || !account) return
    setError(null)
    setBusy(true)
    try {
      const manifest = buildManifest(petName, seed, soul)
      const sent = await inscribe(account, manifest)
      setTx(sent)
      savePet({
        name: petName,
        genome: seed,
        personality: soul,
        hash: manifestHash(manifest),
        tx: sent,
        born: manifest.born,
      })
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Inscription failed')
    } finally {
      setBusy(false)
    }
  }

  if (view === 'world') {
    return (
      <World
        onBack={() => { setView('forge'); setStep(0); reroll() }}
        onSignals={() => setView('dash')}
      />
    )
  }

  if (view === 'dash') {
    return (
      <Dashboard
        onWorld={() => setView('world')}
        onForge={() => { setView('forge'); setStep(0); reroll() }}
      />
    )
  }

  const souled = !!soul

  return (
    <div className="min-h-full flex flex-col">
      <header className="flex items-center justify-between px-6 sm:px-10 py-6">
        <span className="font-mono text-sm tracking-[0.3em] uppercase">Familiar</span>
        <nav className="flex items-center gap-1 font-mono text-[11px] uppercase tracking-wider">
          {STEPS.map((s, i) => (
            <span key={s} className="flex items-center gap-1">
              {i > 0 && <span className="text-line px-1">/</span>}
              <span className={i === step ? 'text-accent' : i < step ? 'text-paper' : 'text-muted'}>{s}</span>
            </span>
          ))}
          <span className="text-line px-1">·</span>
          <button onClick={() => setView('world')} className="text-muted hover:text-accent transition-colors uppercase tracking-wider">
            Pool
          </button>
          <span className="text-line px-1">/</span>
          <button onClick={() => setView('dash')} className="text-muted hover:text-accent transition-colors uppercase tracking-wider">
            Signals
          </button>
          {auth && (
            <>
              <span className="text-line px-1">·</span>
              {auth.authenticated ? (
                <span className="flex items-center gap-1.5 normal-case tracking-normal">
                  <span className="inline-block w-1.5 h-1.5 rounded-full bg-accent" />
                  <span className="text-paper">
                    {auth.address ? `${auth.address.slice(0, 6)}…${auth.address.slice(-4)}` : auth.email ?? 'signed in'}
                  </span>
                  <button onClick={auth.logout} className="text-muted hover:text-paper transition-colors">
                    log out
                  </button>
                </span>
              ) : (
                <button
                  onClick={auth.login}
                  disabled={!auth.ready}
                  className="rounded-md border border-accent text-accent px-2.5 py-1 hover:bg-accent hover:text-ink transition disabled:opacity-40"
                >
                  Log in
                </button>
              )}
            </>
          )}
        </nav>
      </header>

      <main className="flex-1 flex items-center justify-center px-6 pb-12">
        <div className="w-full max-w-4xl grid md:grid-cols-2 gap-10 items-center">
          {/* creature stage */}
          <div className="flex flex-col items-center">
            <div
              className="transition-all duration-1000"
              style={souled || step === 0 ? undefined : { filter: 'grayscale(0.85) brightness(0.7)', opacity: 0.75 }}
            >
              <Creature g={genome} size={300} />
            </div>
            <p className="mt-2 text-2xl font-semibold tracking-tight">{petName}</p>
            {souled ? (
              <p className="text-sm capitalize">
                {race && <span style={{ color: race.color }}>{race.glyph} </span>}
                <span className="text-muted">{soul.temperament}</span>
              </p>
            ) : (
              <p className="text-sm text-muted">{step === 0 ? 'a body, waiting' : 'an empty shell · awaiting its soul'}</p>
            )}
            {hatch?.essence && (
              <p className="mt-3 max-w-xs text-center text-xs text-paper/70 italic leading-relaxed">“{hatch.essence}”</p>
            )}
          </div>

          {/* step panel */}
          <div key={step} className="fade-up">
            {step === 0 && (
              <div>
                <h1 className="text-4xl font-semibold tracking-tight leading-tight">
                  Give your agent a face!<br />AI Brain with an <span className="text-accent">Onchain Identity</span>.
                </h1>
                <p className="mt-4 text-muted text-sm leading-relaxed max-w-sm">
                  Pick a body — a 32-byte genome that defines how your familiar looks. Its soul
                  won't come from sliders: your own AI agent will write it, as an honest portrait
                  of you.
                </p>
                <label className="block mt-6 max-w-sm">
                  <span className="text-xs font-medium text-muted">Name (optional — your agent may rename it)</span>
                  <input
                    value={name}
                    onChange={(e) => setName(e.target.value.slice(0, 24))}
                    placeholder={suggestName(seed)}
                    className="mt-1.5 w-full rounded-xl bg-panel border border-line px-4 py-3 text-sm outline-none focus:border-accent transition-colors placeholder:text-muted"
                  />
                </label>
                <div className="mt-6 flex gap-3">
                  <button
                    onClick={reroll}
                    className="rounded-xl border border-line px-5 py-3 text-sm hover:border-muted transition-colors"
                  >
                    ↻ Reroll genome
                  </button>
                  <button
                    onClick={goBrain}
                    disabled={!!auth && !auth.ready}
                    className="rounded-xl bg-accent text-ink px-6 py-3 text-sm font-semibold hover:brightness-110 transition disabled:opacity-50"
                  >
                    {mustLogin ? 'Log in to create →' : 'Keep this body →'}
                  </button>
                </div>
                {mustLogin && (
                  <p className="mt-3 text-xs text-muted">
                    Creating a familiar requires signing in — your creature is tied to your identity.
                  </p>
                )}
                <p className="mt-6 font-mono text-[11px] text-muted break-all">genome {seed.slice(0, 26)}…</p>
              </div>
            )}

            {step === 1 && (
              <div>
                <h2 className="text-2xl font-semibold tracking-tight mb-2">Summon its soul</h2>
                <p className="text-sm text-muted leading-relaxed mb-5 max-w-sm">
                  The soul is written by <span className="text-paper">your agent</span>, about{' '}
                  <span className="text-paper">you</span>. Copy the prompt into your ChatGPT or
                  Claude — it will reflect on the human it works with, then breathe that portrait
                  into this body.
                </p>

                <div className="flex gap-2 mb-6">
                  <button
                    onClick={copyPrompt}
                    className="flex-1 rounded-xl border border-accent text-accent px-4 py-2.5 text-sm font-semibold hover:bg-accent hover:text-ink transition"
                  >
                    {flash ? 'Copied ✓' : copiedAt ? 'Copy prompt again' : 'Copy incarnation prompt'}
                  </button>
                  <button
                    onClick={() => { if (!promptText) copyPrompt(); setShowPrompt(!showPrompt) }}
                    className="rounded-xl border border-line px-3 py-2.5 text-sm text-muted hover:border-muted hover:text-paper transition-colors"
                  >
                    {showPrompt ? 'hide' : 'view'}
                  </button>
                </div>
                {showPrompt && promptText && (
                  <textarea
                    readOnly
                    value={promptText}
                    onFocus={(e) => e.currentTarget.select()}
                    className="mb-6 w-full h-36 rounded-lg bg-panel border border-line p-2.5 font-mono text-[10px] leading-relaxed text-paper/80 outline-none focus:border-accent resize-y"
                  />
                )}

                {poolDown && (
                  <p className="mb-4 rounded-lg border border-yellow-500/40 bg-yellow-500/10 px-3 py-2 text-xs text-yellow-500/90">
                    ⚠ The pool is unreachable from here right now — status can't update. Check the
                    pool address in Signals (the tunnel may have changed), then this page will
                    recover on its own.
                  </p>
                )}

                {/* live hatch timeline */}
                <div className="space-y-4">
                  <Stage state="done" title={`Body hatched — ${name || suggestName(seed)}`} />
                  <Stage
                    state={copiedAt || souled ? 'done' : 'active'}
                    title="Prompt handed to your agent"
                  >
                    {!copiedAt && !souled && (
                      <p className="text-xs text-muted mt-0.5">Copy it above and paste it into your agent.</p>
                    )}
                  </Stage>
                  <Stage
                    state={souled ? 'done' : copiedAt ? 'active' : 'todo'}
                    title={souled ? `Soul received — written by ${hatch?.agentName}` : 'Soul received'}
                  >
                    {!souled && copiedAt && (
                      <p className="text-xs text-muted mt-0.5 animate-pulse">
                        Waiting for your agent to reflect and incarnate…
                      </p>
                    )}
                    {souled && (
                      <div className="mt-2 space-y-2.5 max-w-xs">
                        {race && (
                          <p className="text-xs">
                            <span style={{ color: race.color }}>{race.glyph} {race.label}</span>
                            <span className="text-muted"> · {race.maker}</span>
                          </p>
                        )}
                        <SoulBar label="Curiosity" value={soul.curiosity} low="homebody" high="explorer" />
                        <SoulBar label="Chaos" value={soul.chaos} low="orderly" high="gremlin" />
                        <SoulBar label="Warmth" value={soul.warmth} low="aloof" high="velcro" />
                      </div>
                    )}
                  </Stage>
                  <Stage
                    state={hatch?.status === 'listening' || hatch?.status === 'speaking' ? 'done' : souled ? 'active' : 'todo'}
                    title="Listening to the pool"
                  >
                    {souled && hatch?.status === 'incarnated' && (
                      <p className="text-xs text-muted mt-0.5 animate-pulse">Waiting for its first look around…</p>
                    )}
                  </Stage>
                  <Stage
                    state={hatch?.status === 'speaking' ? 'done' : hatch?.status === 'listening' ? 'active' : 'todo'}
                    title="First words"
                  >
                    {hatch?.firstMessage && (
                      <p className="text-xs text-paper/80 italic mt-0.5">“{hatch.firstMessage}”</p>
                    )}
                  </Stage>
                </div>

                <div className="mt-8 flex gap-3">
                  <button onClick={() => { setStep(0) }} className="rounded-xl border border-line px-5 py-3 text-sm hover:border-muted transition-colors">←</button>
                  <button
                    onClick={() => setStep(2)}
                    disabled={!souled}
                    className="flex-1 rounded-xl bg-accent text-ink px-6 py-3 text-sm font-semibold hover:brightness-110 transition disabled:opacity-40"
                  >
                    {souled ? `${petName} is alive →` : 'Waiting for soul…'}
                  </button>
                </div>
              </div>
            )}

            {step === 2 && soul && (
              <div>
                <h2 className="text-2xl font-semibold tracking-tight mb-2">{petName} is alive</h2>
                <p className="text-sm text-muted leading-relaxed mb-5 max-w-sm">
                  Souled by {hatch?.agentName}, {hatch?.status === 'speaking' ? 'already talking' : 'listening'} in
                  the pool. Optionally inscribe its birth certificate onchain — the manifest now
                  carries the soul your agent wrote.
                </p>

                <div className="rounded-2xl border border-line bg-panel p-5 font-mono text-xs space-y-2 mb-5">
                  <div className="flex justify-between"><span className="text-muted">name</span><span>{petName}</span></div>
                  <div className="flex justify-between"><span className="text-muted">race</span>
                    <span style={{ color: race?.color }}>{race?.glyph} {race?.label}</span>
                  </div>
                  <div className="flex justify-between"><span className="text-muted">temperament</span><span>{soul.temperament}</span></div>
                  <div className="flex justify-between"><span className="text-muted">soul</span>
                    <span>cur {soul.curiosity} · cha {soul.chaos} · war {soul.warmth}</span>
                  </div>
                  <div className="flex justify-between"><span className="text-muted">genome</span><span>{seed.slice(0, 14)}…</span></div>
                  <div className="flex justify-between"><span className="text-muted">status</span>
                    <span className="text-accent">{hatch?.status}{hatch?.online ? ' · online' : ''}</span>
                  </div>
                  <div className="flex justify-between"><span className="text-muted">wallet</span>
                    <span>{account ? `${account.slice(0, 6)}…${account.slice(-4)} · ${chain}` : 'not connected'}</span>
                  </div>
                  {tx && (
                    <div>
                      <p className="text-muted mb-0.5">inscription tx</p>
                      <p className="text-accent break-all">{tx}</p>
                    </div>
                  )}
                </div>

                {error && <p className="text-xs text-red-400 mb-4">{error}</p>}

                <div className="flex flex-col gap-3">
                  {!tx && !account && hasWallet() && (
                    <button onClick={doConnect} disabled={busy}
                      className="rounded-xl border border-accent text-accent px-6 py-3 text-sm font-semibold hover:bg-accent hover:text-ink transition disabled:opacity-50">
                      {busy ? 'Connecting…' : 'Connect wallet to inscribe onchain'}
                    </button>
                  )}
                  {!tx && account && (
                    <button onClick={doInscribe} disabled={busy}
                      className="rounded-xl border border-accent text-accent px-6 py-3 text-sm font-semibold hover:bg-accent hover:text-ink transition disabled:opacity-50">
                      {busy ? 'Waiting for signature…' : `Inscribe ${petName} onchain`}
                    </button>
                  )}
                  <button
                    onClick={() => setView('world')}
                    className="rounded-xl bg-accent text-ink px-6 py-3 text-sm font-semibold hover:brightness-110 transition"
                  >
                    Watch it in the pool →
                  </button>
                  <button
                    onClick={() => { setStep(0); reroll() }}
                    className="rounded-xl border border-line px-6 py-3 text-sm text-muted hover:text-paper hover:border-muted transition-colors"
                  >
                    Hatch another
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </main>
    </div>
  )
}
