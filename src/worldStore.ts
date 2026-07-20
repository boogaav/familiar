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
