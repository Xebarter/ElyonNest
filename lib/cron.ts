import { timingSafeEqual } from 'node:crypto'

/** Cron endpoints accept only "Authorization: Bearer <CRON_SECRET>". Fails closed when the secret is unset. */
export function isCronAuthorised(request: Request) {
  const secret = process.env.CRON_SECRET
  if (!secret || secret.length < 16) return false
  const header = request.headers.get('authorization') ?? ''
  const expected = Buffer.from(`Bearer ${secret}`)
  const given = Buffer.from(header)
  return given.length === expected.length && timingSafeEqual(given, expected)
}
