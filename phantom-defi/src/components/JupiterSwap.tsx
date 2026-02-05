'use client'

import { useMemo, useState } from 'react'
import { useAccounts, usePhantom, useSolana } from '@phantom/react-sdk'
import { VersionedTransaction } from '@solana/web3.js'

interface WalletAccount {
  address: string
  addressType: string
}

const SOL_MINT = 'So11111111111111111111111111111111111111112'
const USDC_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'

function base64ToUint8Array(b64: string) {
  const bin = atob(b64)
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  return bytes
}

export default function JupiterSwap() {
  const { solana, isAvailable } = useSolana()
  const { isConnected } = usePhantom()
  const accounts = useAccounts() as WalletAccount[] | null

  const userPublicKey = accounts?.[0]?.address

  const [solAmount, setSolAmount] = useState<string>('0.01')
  const [slippageBps, setSlippageBps] = useState<number>(50)

  const [quote, setQuote] = useState<any | null>(null)
  const [isQuoting, setIsQuoting] = useState(false)
  const [isSwapping, setIsSwapping] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [lastTx, setLastTx] = useState<string | null>(null)

  const lamports = useMemo(() => {
    const n = Number(solAmount)
    if (!Number.isFinite(n) || n <= 0) return null
    return Math.round(n * 1e9)
  }, [solAmount])

  const getQuote = async () => {
    setError(null)
    setLastTx(null)
    setQuote(null)

    if (!isConnected || !userPublicKey) {
      setError('Connect your wallet first.')
      return
    }
    if (!lamports) {
      setError('Enter a valid SOL amount.')
      return
    }

    setIsQuoting(true)
    try {
      const url = new URL('https://quote-api.jup.ag/v6/quote')
      url.searchParams.set('inputMint', SOL_MINT)
      url.searchParams.set('outputMint', USDC_MINT)
      url.searchParams.set('amount', String(lamports))
      url.searchParams.set('slippageBps', String(slippageBps))

      const res = await fetch(url.toString())
      if (!res.ok) throw new Error(`Quote failed: ${res.status} ${res.statusText}`)
      const data = await res.json()
      setQuote(data)
    } catch (e: any) {
      setError(e?.message || String(e))
    } finally {
      setIsQuoting(false)
    }
  }

  const swap = async () => {
    setError(null)
    setLastTx(null)

    if (!isConnected || !userPublicKey) {
      setError('Connect your wallet first.')
      return
    }
    if (!quote) {
      setError('Get a quote first.')
      return
    }

    setIsSwapping(true)
    try {
      // Get a ready-to-sign swap transaction from Jupiter
      const res = await fetch('https://quote-api.jup.ag/v6/swap', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          quoteResponse: quote,
          userPublicKey,
          wrapAndUnwrapSol: true,
        }),
      })
      if (!res.ok) {
        const txt = await res.text().catch(() => '')
        throw new Error(`Swap txn build failed: ${res.status} ${res.statusText}${txt ? `\n${txt}` : ''}`)
      }
      const data = await res.json()
      const b64 = data?.swapTransaction
      if (!b64) throw new Error('Jupiter did not return swapTransaction')

      const bytes = base64ToUint8Array(b64)
      const tx = VersionedTransaction.deserialize(bytes)

      // Phantom React SDK: sign + send
      if (!isAvailable) throw new Error('Solana is not available for the current wallet')
      const result = await solana.signAndSendTransaction(tx as any)

      // Docs show result.hash
      const hash = (result as any)?.hash || (result as any)?.signature
      setLastTx(hash || 'sent')
    } catch (e: any) {
      setError(e?.message || String(e))
    } finally {
      setIsSwapping(false)
    }
  }

  const outAmountUi = useMemo(() => {
    const route0 = quote?.routePlan?.[0]
    const out = quote?.outAmount
    const outDecimals = quote?.outputMintDecimals ?? 6
    if (!out) return null
    const n = Number(out) / 10 ** outDecimals
    return n
  }, [quote])

  return (
    <div className="w-full max-w-xl mx-auto bg-bg-surface rounded-2xl shadow-lg border border-gray-200 p-6">
      <h2 className="text-xl font-semibold text-ink mb-2">Swap SOL → USDC (Jupiter)</h2>
      <p className="text-sm text-muted mb-4">
        This is a minimal DeFi demo: get a Jupiter quote, then sign & send the swap transaction with Phantom Embedded.
      </p>

      <div className="space-y-4">
        <div>
          <label className="block text-sm font-medium text-ink mb-1">Amount (SOL)</label>
          <input
            value={solAmount}
            onChange={(e) => setSolAmount(e.target.value)}
            inputMode="decimal"
            className="w-full px-3 py-2 rounded-lg border border-gray-200 bg-bg-page text-ink"
            placeholder="0.01"
          />
        </div>

        <div>
          <label className="block text-sm font-medium text-ink mb-1">Slippage (bps)</label>
          <input
            value={slippageBps}
            onChange={(e) => setSlippageBps(Number(e.target.value))}
            inputMode="numeric"
            className="w-full px-3 py-2 rounded-lg border border-gray-200 bg-bg-page text-ink"
            placeholder="50"
          />
          <p className="text-xs text-muted mt-1">50 bps = 0.5%</p>
        </div>

        <div className="flex gap-3">
          <button
            onClick={getQuote}
            disabled={isQuoting || isSwapping}
            className="flex-1 px-4 py-2 rounded-xl bg-brand text-white font-semibold disabled:opacity-50"
          >
            {isQuoting ? 'Quoting…' : 'Get quote'}
          </button>
          <button
            onClick={swap}
            disabled={!quote || isQuoting || isSwapping}
            className="flex-1 px-4 py-2 rounded-xl bg-phantom text-white font-semibold disabled:opacity-50"
          >
            {isSwapping ? 'Swapping…' : 'Swap'}
          </button>
        </div>

        {outAmountUi !== null && (
          <div className="p-3 rounded-lg bg-bg-page border border-gray-200 text-sm text-ink">
            Estimated output: <span className="font-semibold">{outAmountUi.toFixed(6)} USDC</span>
          </div>
        )}

        {lastTx && (
          <div className="p-3 rounded-lg bg-green-50 border border-green-200 text-sm text-green-900">
            Sent: {lastTx}{' '}
            {typeof lastTx === 'string' && lastTx.length > 20 ? (
              <a
                className="underline"
                href={`https://solscan.io/tx/${lastTx}`}
                target="_blank"
                rel="noreferrer"
              >
                View on Solscan
              </a>
            ) : null}
          </div>
        )}

        {error && (
          <div className="p-3 rounded-lg bg-orange/10 border border-orange/20 text-sm text-orange">
            {error}
          </div>
        )}

        {!userPublicKey && (
          <div className="text-xs text-muted">
            Not connected yet. Use the “Login with Phantom” button above.
          </div>
        )}
      </div>
    </div>
  )
}
