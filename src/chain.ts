import { toHex } from 'viem'
import type { PetManifest } from './genome'

// Onchain identity = a self-inscription: a 0-value transaction from the
// owner's wallet to itself whose calldata is the pet manifest JSON. The tx
// hash becomes the pet's permanent birth certificate. No contract required,
// works on any EVM chain the wallet is connected to.

type EthProvider = {
  request: (args: { method: string; params?: unknown[] }) => Promise<unknown>
}

declare global {
  interface Window {
    ethereum?: EthProvider
  }
}

export function hasWallet(): boolean {
  return typeof window !== 'undefined' && !!window.ethereum
}

export async function connectWallet(): Promise<string> {
  if (!window.ethereum) throw new Error('No wallet found')
  const accounts = (await window.ethereum.request({ method: 'eth_requestAccounts' })) as string[]
  if (!accounts?.length) throw new Error('No account authorized')
  return accounts[0]
}

export async function getChainName(): Promise<string> {
  if (!window.ethereum) return 'unknown'
  const idHex = (await window.ethereum.request({ method: 'eth_chainId' })) as string
  const id = parseInt(idHex, 16)
  const known: Record<number, string> = {
    1: 'Ethereum',
    8453: 'Base',
    42161: 'Arbitrum',
    10: 'Optimism',
    137: 'Polygon',
    11155111: 'Sepolia',
    84532: 'Base Sepolia',
  }
  return known[id] ?? `chain ${id}`
}

export async function inscribe(account: string, manifest: PetManifest): Promise<string> {
  if (!window.ethereum) throw new Error('No wallet found')
  const data = toHex(JSON.stringify(manifest))
  const txHash = (await window.ethereum.request({
    method: 'eth_sendTransaction',
    params: [{ from: account, to: account, value: '0x0', data }],
  })) as string
  return txHash
}
