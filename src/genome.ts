import { keccak256, toHex } from 'viem'

// A pet is fully determined by a 32-byte seed. Every trait below is a pure
// function of that seed, so the onchain hash provably commits to the creature.
export interface Genome {
  seed: `0x${string}`
  hue: number
  hue2: number
  bodyRoundness: number // 0..1
  eyeCount: 1 | 2 | 3
  eyeSize: number // 0..1
  earType: 0 | 1 | 2 | 3 // none / horns / bunny / antenna
  pattern: 0 | 1 | 2 // none / spots / stripe
  mouth: 0 | 1 | 2 // smile / open / w
  aura: number // 0..1
}

export interface Personality {
  curiosity: number
  chaos: number
  warmth: number
  temperament: string
}

export const TEMPERAMENTS = [
  'dreamy', 'feral', 'stoic', 'mischievous', 'gentle',
  'cosmic', 'anxious-but-brave', 'regal', 'unhinged', 'zen',
]

const NAME_A = ['Mo', 'Zu', 'Pip', 'Lu', 'Bex', 'Nim', 'Osk', 'Yara', 'Kip', 'Fen', 'Glo', 'Rune', 'Tofu', 'Vex', 'Wisp', 'Echo']
const NAME_B = ['bit', 'zzle', 'lo', 'ka', 'mir', 'nix', 'sha', 'boo', 'wick', 'let', 'moss', 'byte', 'ling', 'dust', 'pop', 'ora']

function bytesOf(seed: `0x${string}`): number[] {
  const h = keccak256(seed)
  const out: number[] = []
  for (let i = 2; i < h.length; i += 2) out.push(parseInt(h.slice(i, i + 2), 16))
  return out
}

export function randomSeed(): `0x${string}` {
  const b = new Uint8Array(32)
  crypto.getRandomValues(b)
  return toHex(b)
}

export function decodeGenome(seed: `0x${string}`): Genome {
  const b = bytesOf(seed)
  return {
    seed,
    hue: Math.round((b[0] / 255) * 360),
    hue2: Math.round(((b[0] / 255) * 360 + 40 + (b[1] / 255) * 80) % 360),
    bodyRoundness: 0.35 + (b[2] / 255) * 0.65,
    eyeCount: ([1, 2, 2, 2, 2, 3, 3, 2][b[3] % 8]) as 1 | 2 | 3,
    eyeSize: 0.4 + (b[4] / 255) * 0.6,
    earType: (b[5] % 4) as 0 | 1 | 2 | 3,
    pattern: (b[6] % 3) as 0 | 1 | 2,
    mouth: (b[7] % 3) as 0 | 1 | 2,
    aura: b[8] / 255,
  }
}

export function suggestName(seed: `0x${string}`): string {
  const b = bytesOf(seed)
  return NAME_A[b[9] % NAME_A.length] + NAME_B[b[10] % NAME_B.length]
}

export function defaultPersonality(seed: `0x${string}`): Personality {
  const b = bytesOf(seed)
  return {
    curiosity: b[11] % 101,
    chaos: b[12] % 101,
    warmth: b[13] % 101,
    temperament: TEMPERAMENTS[b[14] % TEMPERAMENTS.length],
  }
}

export interface PetManifest {
  standard: 'familiar/v1'
  name: string
  genome: `0x${string}`
  personality: Personality
  born: string
}

export function buildManifest(name: string, seed: `0x${string}`, p: Personality): PetManifest {
  return {
    standard: 'familiar/v1',
    name,
    genome: seed,
    personality: p,
    born: new Date().toISOString(),
  }
}

export function manifestHash(m: PetManifest): `0x${string}` {
  return keccak256(toHex(JSON.stringify(m)))
}
