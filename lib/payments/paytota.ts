import { createVerify } from 'node:crypto'

/**
 * Paytota gateway client (server only).
 *
 * - Purchases are created with the secret key (Bearer auth) and the guest is redirected to `checkout_url`.
 * - Paytota calls our webhook with the purchase JSON and an `X-Signature` header: a base64 RSA/SHA-256
 *   signature of the exact raw request body, verifiable with the account public key.
 * - Amounts are sent in minor units. `PAYTOTA_MINOR_UNIT_FACTOR` (default 100) converts whole UGX to what
 *   Paytota expects; set it to 1 if your account treats UGX as a zero-decimal currency.
 */

export type PaytotaPurchase = {
  id: string
  status?: string
  event_type?: string
  checkout_url?: string
  reference?: string
  currency?: string
  purchase?: { currency?: string; total?: number }
  payment?: { amount?: number; currency?: string } | null
}

export function paytotaConfigured() {
  return Boolean(process.env.PAYTOTA_SECRET_KEY && process.env.PAYTOTA_BRAND_ID)
}

function baseUrl() {
  return (process.env.PAYTOTA_BASE_URL || 'https://gate.paytota.com').replace(/\/$/, '')
}

export function minorUnitFactor() {
  const n = Number(process.env.PAYTOTA_MINOR_UNIT_FACTOR ?? 100)
  return Number.isFinite(n) && n >= 1 ? n : 100
}

export const toMinor = (amount: number) => Math.round(amount * minorUnitFactor())
export const fromMinor = (amount: number) => Math.round(amount / minorUnitFactor())

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${baseUrl()}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${process.env.PAYTOTA_SECRET_KEY}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
      ...init?.headers,
    },
    cache: 'no-store',
    signal: AbortSignal.timeout(20_000),
  })
  if (!res.ok) throw new Error(`Paytota responded ${res.status}`)
  return (await res.json()) as T
}

export async function createPurchase(input: {
  reference: string
  amount: number
  currency: string
  description: string
  email: string
  phone: string
  fullName: string
  successRedirect: string
  failureRedirect: string
  cancelRedirect: string
  callbackUrl: string
}): Promise<{ id: string; checkout_url: string }> {
  const body = {
    brand_id: process.env.PAYTOTA_BRAND_ID,
    reference: input.reference,
    client: { email: input.email, phone: input.phone, full_name: input.fullName },
    purchase: {
      currency: input.currency,
      products: [{ name: input.description.slice(0, 256), price: toMinor(input.amount), quantity: 1 }],
    },
    success_redirect: input.successRedirect,
    failure_redirect: input.failureRedirect,
    cancel_redirect: input.cancelRedirect,
    success_callback: input.callbackUrl,
  }
  const purchase = await api<PaytotaPurchase>('/api/v1/purchases/', { method: 'POST', body: JSON.stringify(body) })
  if (!purchase.id || !purchase.checkout_url) throw new Error('Paytota did not return a checkout link')
  return { id: purchase.id, checkout_url: purchase.checkout_url }
}

export async function getPurchase(id: string): Promise<PaytotaPurchase> {
  return api<PaytotaPurchase>(`/api/v1/purchases/${encodeURIComponent(id)}/`)
}

let cachedKey: { pem: string; at: number } | null = null

export function normalisePem(value: string) {
  let pem = value.trim()
  if ((pem.startsWith('"') && pem.endsWith('"')) || (pem.startsWith("'") && pem.endsWith("'"))) pem = pem.slice(1, -1)
  return pem.replace(/\\n/g, '\n').replace(/\r/g, '').trim()
}

async function publicKey(): Promise<string | null> {
  const fromEnv = process.env.PAYTOTA_WEBHOOK_PUBLIC_KEY ? normalisePem(process.env.PAYTOTA_WEBHOOK_PUBLIC_KEY) : ''
  // A truncated multi-line value in .env is common: only trust a complete PEM.
  if (fromEnv.includes('BEGIN PUBLIC KEY') && fromEnv.includes('END PUBLIC KEY')) return fromEnv
  const url = process.env.PAYTOTA_PUBLIC_KEY_URL
  if (!url) return null
  if (cachedKey && Date.now() - cachedKey.at < 60 * 60 * 1000) return cachedKey.pem
  try {
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${process.env.PAYTOTA_SECRET_KEY}` },
      cache: 'no-store',
      signal: AbortSignal.timeout(10_000),
    })
    if (!res.ok) return null
    const text = await res.text()
    let pem = text
    try {
      const parsed: unknown = JSON.parse(text)
      if (typeof parsed === 'string') pem = parsed
    } catch {
      /* plain PEM */
    }
    pem = normalisePem(pem)
    if (!pem.includes('BEGIN PUBLIC KEY')) return null
    cachedKey = { pem, at: Date.now() }
    return pem
  } catch {
    return null
  }
}

/** Verifies the webhook signature over the exact raw body. Fails closed. */
export function verifySignature(rawBody: string, signature: string | null, pem: string): boolean {
  if (!signature) return false
  try {
    const verifier = createVerify('RSA-SHA256')
    verifier.update(rawBody, 'utf8')
    verifier.end()
    return verifier.verify(pem, signature.trim(), 'base64')
  } catch {
    return false
  }
}

export async function verifyWebhook(rawBody: string, signature: string | null): Promise<boolean> {
  const pem = await publicKey()
  if (!pem) return false
  return verifySignature(rawBody, signature, pem)
}

export type NormalisedEvent = {
  eventId: string
  providerReference: string
  status: 'succeeded' | 'failed' | 'cancelled' | 'ignored'
  amount: number
  currency: string
}

/** Maps a Paytota purchase payload to our payment vocabulary. */
export function normaliseEvent(p: PaytotaPurchase): NormalisedEvent | null {
  if (!p || typeof p.id !== 'string' || !p.id) return null
  const status = String(p.status ?? '').toLowerCase()
  const type = String(p.event_type ?? '').toLowerCase()
  let mapped: NormalisedEvent['status'] = 'ignored'
  if (status === 'paid' || type === 'purchase.paid') mapped = 'succeeded'
  else if (status === 'cancelled' || type === 'purchase.cancelled') mapped = 'cancelled'
  // A single failed attempt (purchase.payment_failure) leaves the checkout open for a retry, so it is not terminal.
  else if (status === 'error' || status === 'expired') mapped = 'failed'
  const minor = Number(p.payment?.amount ?? p.purchase?.total ?? 0)
  return {
    eventId: `${p.id}:${mapped === 'ignored' ? status || type || 'unknown' : mapped}`,
    providerReference: p.id,
    status: mapped,
    amount: fromMinor(Number.isFinite(minor) ? minor : 0),
    currency: String(p.payment?.currency ?? p.purchase?.currency ?? p.currency ?? '').toUpperCase(),
  }
}
