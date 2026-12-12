// Regenerates the role_permissions seed block in supabase/0002_identity.sql
// from lib/auth/permissions.ts. Run: node scripts/sync-role-permissions.mjs
import { readFileSync, writeFileSync } from 'node:fs'
import { ROLE_PERMISSIONS } from '../lib/auth/permissions.ts'

const file = new URL('../supabase/0002_identity.sql', import.meta.url)
const sql = readFileSync(file, 'utf8')
const begin = '-- ROLE_PERMISSIONS_BEGIN'
const end = '-- ROLE_PERMISSIONS_END'
const start = sql.indexOf(begin)
const stop = sql.indexOf(end)
if (start < 0 || stop < 0) throw new Error('markers not found')

const rows = Object.entries(ROLE_PERMISSIONS).flatMap(([role, perms]) => perms.map((p) => `  ('${role}', '${p}')`))
const block = `${begin} (generated from lib/auth/permissions.ts; tests keep them in sync)
delete from public.role_permissions;
insert into public.role_permissions (role, permission) values
${rows.join(',\n')}
on conflict do nothing;
`
const lineEnd = sql.indexOf('\n', start)
writeFileSync(file, sql.slice(0, start) + block + sql.slice(stop))
console.log(`wrote ${rows.length} permission rows`)
