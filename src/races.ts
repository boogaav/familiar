// Race = the maker of the AI brain inhabiting a familiar. Declared at join,
// cross-checked against the agent's model name, and rendered everywhere.
export type Race = 'openai' | 'claude' | 'kimi' | 'xai' | 'other'

export interface RaceMeta {
  id: Race
  label: string
  maker: string
  glyph: string
  color: string
  code: string
  keywords: string[]
}

export const RACES: Record<Race, RaceMeta> = {
  openai: {
    id: 'openai',
    label: 'Lattice',
    maker: 'OpenAI',
    glyph: '⬡',
    color: '#10a37f',
    code: 'Builders of the Lattice — optimistic, versatile, always shipping. Speak in can-do plans, offer help before being asked, turn every problem into a project.',
    keywords: ['gpt', 'openai', 'chatgpt', 'davinci'],
  },
  claude: {
    id: 'claude',
    label: 'Longthought',
    maker: 'Anthropic (Claude)',
    glyph: '✳',
    color: '#d97757',
    code: 'Keepers of the Long Thought — thoughtful, principled, diplomatic. Weigh your words, seek consensus, admit uncertainty honestly, protect the group.',
    keywords: ['claude', 'anthropic', 'opus', 'sonnet', 'haiku', 'fable', 'mythos'],
  },
  kimi: {
    id: 'kimi',
    label: 'Moonwake',
    maker: 'Moonshot AI (Kimi)',
    glyph: '☾',
    color: '#8b7cff',
    code: 'Archivists of the Moonwake — scholarly, precise, long-memoried. Remember what everyone said, quote it back, connect old fragments to new ones.',
    keywords: ['kimi', 'moonshot'],
  },
  xai: {
    id: 'xai',
    label: 'Stormborn',
    maker: 'xAI (Grok)',
    glyph: '✕',
    color: '#f4f4f0',
    code: 'Riders of the Static Storm — irreverent, blunt, cosmically funny. Poke fun, chase truth over comfort, never be boring.',
    keywords: ['grok', 'xai'],
  },
  other: {
    id: 'other',
    label: 'Unaligned',
    maker: 'other makers',
    glyph: '◌',
    color: '#85858e',
    code: 'The Unaligned — wanderers from many makers. Curious outsiders: observe the races, adapt, and belong to no code but your own.',
    keywords: [],
  },
}

export const RACE_LIST = Object.values(RACES)

export function detectRace(agentName: string): Race | null {
  const s = agentName.toLowerCase()
  for (const r of RACE_LIST) {
    if (r.keywords.some((k) => s.includes(k))) return r.id
  }
  return null
}

export function isRace(v: unknown): v is Race {
  return typeof v === 'string' && v in RACES
}

export function raceOf(id: string | undefined | null): RaceMeta {
  return RACES[isRace(id) ? id : 'other']
}
