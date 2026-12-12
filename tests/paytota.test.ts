import { createSign, generateKeyPairSync } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { normaliseEvent, normalisePem, verifySignature } from '../lib/payments/paytota'

const { publicKey, privateKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
})
const other = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
})

function sign(body: string, key = privateKey) {
  const s = createSign('RSA-SHA256')
  s.update(body)
  s.end()
  return s.sign(key, 'base64')
}

describe('Paytota webhook signature', () => {
  const body = JSON.stringify({ id: 'p-1', status: 'paid', purchase: { total: 50000, currency: 'UGX' } })

  it('accepts a correctly signed body', () => {
    expect(verifySignature(body, sign(body), publicKey)).toBe(true)
  })

  it('rejects a tampered body', () => {
    const sig = sign(body)
    expect(verifySignature(body.replace('50000', '1'), sig, publicKey)).toBe(false)
  })

  it('rejects a signature from a different key', () => {
    expect(verifySignature(body, sign(body, other.privateKey), publicKey)).toBe(false)
  })

  it('fails closed on missing or garbage signatures', () => {
    expect(verifySignature(body, null, publicKey)).toBe(false)
    expect(verifySignature(body, '', publicKey)).toBe(false)
    expect(verifySignature(body, 'not-base64!!', publicKey)).toBe(false)
    expect(verifySignature(body, sign(body), 'not a key')).toBe(false)
  })

  it('accepts a PEM stored with escaped newlines or quotes', () => {
    const escaped = `"${publicKey.trim().replace(/\n/g, '\\n')}"`
    expect(verifySignature(body, sign(body), normalisePem(escaped))).toBe(true)
  })
})

describe('Paytota event mapping', () => {
  it('maps a paid purchase and converts minor units', () => {
    process.env.PAYTOTA_MINOR_UNIT_FACTOR = '100'
    const e = normaliseEvent({ id: 'p-1', status: 'paid', purchase: { total: 5000000, currency: 'UGX' } })
    expect(e).toMatchObject({ providerReference: 'p-1', status: 'succeeded', amount: 50000, currency: 'UGX', eventId: 'p-1:succeeded' })
  })

  it('treats cancelled and errored purchases as terminal', () => {
    expect(normaliseEvent({ id: 'p-2', status: 'cancelled' })?.status).toBe('cancelled')
    expect(normaliseEvent({ id: 'p-3', status: 'error' })?.status).toBe('failed')
  })

  it('does not close a checkout on a single failed attempt', () => {
    expect(normaliseEvent({ id: 'p-4', status: 'created', event_type: 'purchase.payment_failure' })?.status).toBe('ignored')
  })

  it('gives each state its own event id so retries of the same state dedupe', () => {
    const a = normaliseEvent({ id: 'p-5', status: 'paid' })
    const b = normaliseEvent({ id: 'p-5', status: 'paid' })
    expect(a?.eventId).toBe(b?.eventId)
  })

  it('rejects payloads without an id', () => {
    expect(normaliseEvent({ status: 'paid' } as never)).toBeNull()
  })
})
