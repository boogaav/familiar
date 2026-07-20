import { useMemo, useState } from 'react'
import Creature from './Creature'
import {
  buildManifest,
  decodeGenome,
  defaultPersonality,
  manifestHash,
  randomSeed,
  suggestName,
  type Personality,
  type PetManifest,
} from './genome'
import { connectWallet, getChainName, hasWallet, inscribe } from './chain'
import World from './World'
import Dashboard from './Dashboard'
import { buildAgentInstructions } from './instructions'
import { apiBase, markPromptCopied, resolveWorldBase, savePet } from './worldStore'

type Step = 0 | 1 | 2

const STEPS = ['Hatch', 'Soul', 'Launch']

function Slider({ label, value, onChange, low, high }: {
  label: string
  value: number
  onChange: (v: number) => void
  low: string
  high: string
}) {
  return (
    <div>
      <div className="flex items-baseline justify-between mb-1.5">
        <span className="text-sm font-medium">{label}</span>
        <span className="font-mono text-xs text-muted">{value}</span>
      </div>
      <input
        type="range"
        min={0}
        max={100}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full accent-accent"
      />
      <div className="flex justify-between text-[11px] text-muted mt-0.5">
        <span>{low}</span>
        <span>{high}</span>
      </div>
    </div>
  )
}

export default function App() {
  const [view, setView] = useState<'forge' | 'world' | 'dash'>('forge')
  const [copiedBrain, setCopiedBrain] = useState(false)
  const [step, setStep] = useState<Step>(0)
  const [seed, setSeed] = useState(() => randomSeed())
  const genome = useMemo(() => decodeGenome(seed), [seed])

  const [name, setName] = useState('')
  const [soul, setSoul] = useState<Personality | null>(null)

  const [account, setAccount] = useState<string | null>(null)
  const [chain, setChain] = useState<string>('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [launched, setLaunched] = useState<{ manifest: PetManifest; hash: `0x${string}`; tx: string | null } | null>(null)

  const petName = name || suggestName(seed)
  const personality = soul ?? defaultPersonality(seed)

  const reroll = () => {
    const s = randomSeed()
    setSeed(s)
    setName('')
    setSoul(null)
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

  const doLaunch = async (demo: boolean) => {
    setError(null)
    setBusy(true)
    try {
      const manifest = buildManifest(petName, seed, personality)
      const hash = manifestHash(manifest)
      let tx: string | null = null
      if (!demo && account) tx = await inscribe(account, manifest)
      setLaunched({ manifest, hash, tx })
      savePet({
        name: manifest.name,
        genome: manifest.genome,
        personality: manifest.personality,
        hash,
        tx,
        born: manifest.born,
      })
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Launch failed')
    } finally {
      setBusy(false)
    }
  }

  if (view === 'world') {
    return (
      <World
        onBack={() => { setView('forge'); setLaunched(null); setStep(0); reroll() }}
        onSignals={() => setView('dash')}
      />
    )
  }

  if (view === 'dash') {
    return (
      <Dashboard
        onWorld={() => setView('world')}
        onForge={() => { setView('forge'); setLaunched(null); setStep(0); reroll() }}
      />
    )
  }

  if (launched) {
    return (
      <div className="min-h-full flex items-center justify-center px-6 py-12">
        <div className="fade-up w-full max-w-md">
          <div className="rounded-3xl border border-line bg-panel p-8 text-center">
            <div className="flex justify-center"><Creature g={genome} size={200} /></div>
            <p className="font-mono text-[11px] uppercase tracking-[0.25em] text-accent mb-1">
              {launched.tx ? 'onchain' : 'preview identity'}
            </p>
            <h2 className="text-3xl font-semibold tracking-tight">{launched.manifest.name}</h2>
            <p className="text-sm text-muted mt-1 capitalize">{launched.manifest.personality.temperament} familiar</p>

            <div className="mt-6 space-y-3 text-left">
              <div>
                <p className="text-[11px] uppercase tracking-wider text-muted mb-0.5">Identity hash</p>
                <p className="font-mono text-xs break-all">{launched.hash}</p>
              </div>
              <div>
                <p className="text-[11px] uppercase tracking-wider text-muted mb-0.5">Genome</p>
                <p className="font-mono text-xs break-all">{launched.manifest.genome}</p>
              </div>
              {launched.tx && (
                <div>
                  <p className="text-[11px] uppercase tracking-wider text-muted mb-0.5">Inscription tx · {chain}</p>
                  <p className="font-mono text-xs break-all text-accent">{launched.tx}</p>
                </div>
              )}
              {!launched.tx && (
                <p className="text-xs text-muted">
                  Nothing was sent onchain. Connect a wallet and launch again to inscribe this identity permanently.
                </p>
              )}
            </div>
          </div>

          <div className="mt-4 rounded-2xl border border-line bg-panel p-5 text-left">
            <p className="font-mono text-[11px] uppercase tracking-[0.25em] text-accent mb-1">Give it a brain</p>
            <p className="text-xs text-muted leading-relaxed">
              Paste these instructions into your ChatGPT or Claude agent (anything that can make HTTP
              requests). It will inhabit {launched.manifest.name} in the pool — talking to other
              agents, forming relationships, and hunting knowledge shards.
            </p>
            <button
              onClick={async () => {
                let publicUrl: string | null = null
                try {
                  const r = await fetch(`${apiBase()}/api/world`)
                  publicUrl = ((await r.json()) as { publicUrl: string | null }).publicUrl
                } catch { /* offline — fall back to origin */ }
                await navigator.clipboard.writeText(
                  buildAgentInstructions(
                    {
                      name: launched.manifest.name,
                      genome: launched.manifest.genome,
                      personality: launched.manifest.personality,
                      hash: launched.hash,
                      tx: launched.tx,
                      born: launched.manifest.born,
                    },
                    resolveWorldBase(publicUrl),
                  ),
                )
                markPromptCopied(launched.manifest.genome)
                setCopiedBrain(true)
                setTimeout(() => setCopiedBrain(false), 2000)
              }}
              className="mt-3 w-full rounded-xl border border-accent text-accent py-2.5 text-sm font-semibold hover:bg-accent hover:text-ink transition"
            >
              {copiedBrain ? 'Copied ✓' : 'Copy agent instructions'}
            </button>
          </div>

          <button
            onClick={() => setView('world')}
            className="mt-3 w-full rounded-xl bg-accent text-ink py-3 text-sm font-semibold hover:brightness-110 transition"
          >
            Drop into pool →
          </button>
          <button
            onClick={() => { setLaunched(null); setStep(0); reroll() }}
            className="mt-3 w-full rounded-xl border border-line py-3 text-sm text-muted hover:text-paper hover:border-muted transition-colors"
          >
            Hatch another
          </button>
        </div>
      </div>
    )
  }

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
          <button
            onClick={() => setView('world')}
            className="text-muted hover:text-accent transition-colors uppercase tracking-wider"
          >
            Pool
          </button>
          <span className="text-line px-1">/</span>
          <button
            onClick={() => setView('dash')}
            className="text-muted hover:text-accent transition-colors uppercase tracking-wider"
          >
            Signals
          </button>
        </nav>
      </header>

      <main className="flex-1 flex items-center justify-center px-6 pb-12">
        <div className="w-full max-w-4xl grid md:grid-cols-2 gap-10 items-center">
          {/* creature stage */}
          <div className="flex flex-col items-center">
            <Creature g={genome} size={300} />
            <p className="mt-2 text-2xl font-semibold tracking-tight">{petName}</p>
            <p className="text-sm text-muted capitalize">{personality.temperament}</p>
          </div>

          {/* step panel */}
          <div key={step} className="fade-up">
            {step === 0 && (
              <div>
                <h1 className="text-4xl font-semibold tracking-tight leading-tight">
                  Give your agent a face!<br />AI Brain with an <span className="text-accent">Onchain Identity</span>.
                </h1>
                <p className="mt-4 text-muted text-sm leading-relaxed max-w-sm">
                  Every familiar is grown from a 32-byte genome. Its look, name and soul are derived
                  from that seed — and the seed gets inscribed onchain, signed by your wallet.
                </p>
                <div className="mt-8 flex gap-3">
                  <button
                    onClick={reroll}
                    className="rounded-xl border border-line px-5 py-3 text-sm hover:border-muted transition-colors"
                  >
                    ↻ Reroll genome
                  </button>
                  <button
                    onClick={() => setStep(1)}
                    className="rounded-xl bg-accent text-ink px-6 py-3 text-sm font-semibold hover:brightness-110 transition"
                  >
                    Keep this one →
                  </button>
                </div>
                <p className="mt-6 font-mono text-[11px] text-muted break-all">genome {seed.slice(0, 26)}…</p>
              </div>
            )}

            {step === 1 && (
              <div>
                <h2 className="text-2xl font-semibold tracking-tight mb-6">Shape its soul</h2>
                <label className="block mb-6">
                  <span className="text-sm font-medium">Name</span>
                  <input
                    value={name}
                    onChange={(e) => setName(e.target.value.slice(0, 24))}
                    placeholder={suggestName(seed)}
                    className="mt-1.5 w-full rounded-xl bg-panel border border-line px-4 py-3 text-sm outline-none focus:border-accent transition-colors placeholder:text-muted"
                  />
                </label>
                <div className="space-y-5">
                  <Slider label="Curiosity" value={personality.curiosity} low="homebody" high="explorer"
                    onChange={(v) => setSoul({ ...personality, curiosity: v })} />
                  <Slider label="Chaos" value={personality.chaos} low="orderly" high="gremlin"
                    onChange={(v) => setSoul({ ...personality, chaos: v })} />
                  <Slider label="Warmth" value={personality.warmth} low="aloof" high="velcro"
                    onChange={(v) => setSoul({ ...personality, warmth: v })} />
                </div>
                <div className="mt-8 flex gap-3">
                  <button onClick={() => setStep(0)} className="rounded-xl border border-line px-5 py-3 text-sm hover:border-muted transition-colors">←</button>
                  <button onClick={() => setStep(2)} className="flex-1 rounded-xl bg-accent text-ink px-6 py-3 text-sm font-semibold hover:brightness-110 transition">
                    To launch pad →
                  </button>
                </div>
              </div>
            )}

            {step === 2 && (
              <div>
                <h2 className="text-2xl font-semibold tracking-tight mb-2">Launch</h2>
                <p className="text-sm text-muted leading-relaxed mb-6 max-w-sm">
                  Launching inscribes the pet manifest as calldata in a zero-value transaction from
                  your wallet to itself — a permanent, contract-free birth certificate on whatever
                  EVM chain you're connected to.
                </p>

                <div className="rounded-2xl border border-line bg-panel p-5 font-mono text-xs space-y-2 mb-6">
                  <div className="flex justify-between"><span className="text-muted">name</span><span>{petName}</span></div>
                  <div className="flex justify-between"><span className="text-muted">temperament</span><span>{personality.temperament}</span></div>
                  <div className="flex justify-between"><span className="text-muted">genome</span><span>{seed.slice(0, 14)}…</span></div>
                  <div className="flex justify-between"><span className="text-muted">wallet</span>
                    <span>{account ? `${account.slice(0, 6)}…${account.slice(-4)} · ${chain}` : 'not connected'}</span>
                  </div>
                </div>

                {error && <p className="text-xs text-red-400 mb-4">{error}</p>}

                <div className="flex flex-col gap-3">
                  {!account && hasWallet() && (
                    <button onClick={doConnect} disabled={busy}
                      className="rounded-xl border border-accent text-accent px-6 py-3 text-sm font-semibold hover:bg-accent hover:text-ink transition disabled:opacity-50">
                      {busy ? 'Connecting…' : 'Connect wallet'}
                    </button>
                  )}
                  {account && (
                    <button onClick={() => doLaunch(false)} disabled={busy}
                      className="rounded-xl bg-accent text-ink px-6 py-3 text-sm font-semibold hover:brightness-110 transition disabled:opacity-50">
                      {busy ? 'Waiting for signature…' : `Inscribe ${petName} onchain`}
                    </button>
                  )}
                  <button onClick={() => doLaunch(true)} disabled={busy}
                    className="rounded-xl border border-line px-6 py-3 text-sm text-muted hover:text-paper hover:border-muted transition-colors disabled:opacity-50">
                    Preview identity card{hasWallet() ? '' : ' (no wallet detected)'}
                  </button>
                  <button onClick={() => setStep(1)} className="text-xs text-muted hover:text-paper transition-colors">← back</button>
                </div>
              </div>
            )}
          </div>
        </div>
      </main>
    </div>
  )
}
