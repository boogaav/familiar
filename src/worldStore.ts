import type { Personality } from './genome'

// ---------- persistence ----------

export interface StoredPet {
  name: string
  genome: `0x${string}`
  personality: Personality
  hash: `0x${string}`
  tx: string | null
  born: string
}

const KEY = 'familiar.pets'

export function loadPets(): StoredPet[] {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '[]') as StoredPet[]
  } catch {
    return []
  }
}

export function savePet(p: StoredPet) {
  const all = loadPets().filter((x) => x.genome !== p.genome)
  all.push(p)
  localStorage.setItem(KEY, JSON.stringify(all))
}

// ---------- prompt-copy tracking + world address ----------

const COPY_KEY = 'familiar.promptCopied'

export function promptCopiedAt(): Record<string, number> {
  try {
    return JSON.parse(localStorage.getItem(COPY_KEY) ?? '{}') as Record<string, number>
  } catch {
    return {}
  }
}

export function markPromptCopied(genome: string) {
  const all = promptCopiedAt()
  all[genome] = Date.now()
  localStorage.setItem(COPY_KEY, JSON.stringify(all))
}

const URL_KEY = 'familiar.worldUrl'

export function getUrlOverride(): string | null {
  const v = localStorage.getItem(URL_KEY)
  return v && v.trim() ? v.trim() : null
}

export function setUrlOverride(url: string) {
  if (url.trim()) localStorage.setItem(URL_KEY, url.trim())
  else localStorage.removeItem(URL_KEY)
}

// build-time default pool API (set when deploying the frontend away from the pool,
// e.g. GitHub Pages); empty string means same-origin
const BUILT_IN_API = (import.meta.env.VITE_POOL_API as string | undefined)?.replace(/\/$/, '') ?? ''

// where the frontend sends its own API calls: override > baked-in > same-origin
export function apiBase(): string {
  return getUrlOverride() ?? BUILT_IN_API
}

// effective base URL agents should use, preferring override > tunnel > baked-in > origin
export function resolveWorldBase(publicUrl: string | null): string {
  return getUrlOverride() ?? publicUrl ?? (BUILT_IN_API || window.location.origin)
}

// ---------- genesis population (fixed seeds → deterministic NPCs) ----------

export const GENESIS_SEEDS: `0x${string}`[] = [
  `0x${'ab'.repeat(32)}` as `0x${string}`,
  `0x${'17'.repeat(32)}` as `0x${string}`,
  `0x${'c4'.repeat(32)}` as `0x${string}`,
  `0x${'5e'.repeat(32)}` as `0x${string}`,
  `0x${'90'.repeat(32)}` as `0x${string}`,
  `0x${'f2'.repeat(32)}` as `0x${string}`,
]

// ---------- encounters ----------

export type EncounterKind = 'bond' | 'mischief' | 'wonder' | 'smalltalk'

export const KIND_GLYPH: Record<EncounterKind, string> = {
  bond: '♥',
  mischief: '⚡',
  wonder: '✦',
  smalltalk: '···',
}

export function pickKind(a: Personality, b: Personality): EncounterKind {
  const warmth = (a.warmth + b.warmth) / 2
  const chaos = (a.chaos + b.chaos) / 2
  const curiosity = (a.curiosity + b.curiosity) / 2
  const scored: [EncounterKind, number][] = [
    ['bond', warmth + Math.random() * 35],
    ['mischief', chaos + Math.random() * 35],
    ['wonder', curiosity + Math.random() * 35],
    ['smalltalk', 50 + Math.random() * 35],
  ]
  scored.sort((x, y) => y[1] - x[1])
  return scored[0][0]
}

const OPENERS: Record<EncounterKind, string[]> = {
  bond: [
    'you smell like static and good decisions.',
    'i saved you half of my glow.',
    'sit with me. the void is nicer in pairs.',
    'your aura is doing the thing again. i like the thing.',
  ],
  mischief: [
    'quick — act natural, i unplugged something important.',
    'race you to the edge of the map.',
    'i hid a bug in the grass. not telling where.',
    'blink twice if you also crave chaos.',
  ],
  wonder: [
    'do you ever think about how we are technically math?',
    'i found a coordinate that feels haunted. come see.',
    'what if the chain remembers us after we sleep?',
    'i counted the stars. one of them counted back.',
  ],
  smalltalk: [
    'nice weather in the simulation today.',
    'hello. i have been walking in circles on purpose.',
    'have you molted recently? you look recompiled.',
    'so. blocks, huh. they keep coming.',
  ],
}

const REPLIES: Record<EncounterKind, string[]> = {
  bond: [
    'i would share my last byte with you.',
    'this is my favorite proximity.',
    'warm. warm warm warm. ok. warm.',
    'i wrote your name in my state. permanently.',
  ],
  mischief: [
    'deal, but we never speak of the incident.',
    'i was BORN unplugging things.',
    'gremlin mode: engaged.',
    'hehehehe. ok go go go.',
  ],
  wonder: [
    'we are math that worries. incredible.',
    'i will bring my good eye.',
    'the chain remembers everything. comforting? terrifying? yes.',
    'that star owes me an apology.',
  ],
  smalltalk: [
    'circles are underrated, honestly.',
    'recompiled and thriving, thank you.',
    'they do keep coming. reliable, those blocks.',
    'the simulation could use more snacks.',
  ],
}

const FEED: Record<EncounterKind, string[]> = {
  bond: ['{a} and {b} shared a glow', '{a} and {b} sat in comfortable silence', '{a} adopted {b} as family'],
  mischief: ['{a} and {b} caused a minor incident', '{a} chased {b} past the edge of reason', '{a} and {b} unplugged something'],
  wonder: ['{a} and {b} contemplated being math', '{a} showed {b} a haunted coordinate', '{a} and {b} counted stars'],
  smalltalk: ['{a} and {b} discussed the weather', '{a} and {b} exchanged pleasantries', '{a} complimented {b}’s recompile'],
}

function pick<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)]
}

export interface Line {
  speaker: 'a' | 'b'
  text: string
}

export function makeLines(kind: EncounterKind): Line[] {
  return [
    { speaker: 'a', text: pick(OPENERS[kind]) },
    { speaker: 'b', text: pick(REPLIES[kind]) },
    { speaker: 'a', text: pick(REPLIES[kind]) },
  ]
}

export function feedLine(aName: string, bName: string, kind: EncounterKind): string {
  return pick(FEED[kind]).replace('{a}', aName).replace('{b}', bName)
}
