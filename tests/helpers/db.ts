import { readdirSync, readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { btree_gist } from '@electric-sql/pglite/contrib/btree_gist'
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto'

const SUPABASE_DIR = new URL('../../supabase/', import.meta.url)

// Minimal stand-ins for the parts of Supabase our migrations rely on.
const STUBS = `
create schema if not exists extensions;
create schema if not exists auth;
create schema if not exists storage;
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
end $$;
create table auth.users (
  id uuid primary key default gen_random_uuid(),
  email text unique,
  raw_user_meta_data jsonb not null default '{}'::jsonb
);
create or replace function auth.uid() returns uuid language sql stable as
  $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create table storage.buckets (
  id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]
);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text);
alter table storage.objects enable row level security;
grant usage on schema auth, storage, extensions to anon, authenticated, service_role;
grant execute on function auth.uid() to anon, authenticated, service_role;
grant all on all tables in schema storage to anon, authenticated, service_role;
`

export type Db = PGlite

export async function createDb(opts: { upTo?: string } = {}): Promise<Db> {
  const db = new PGlite({ extensions: { btree_gist, pgcrypto } })
  await db.exec(STUBS)
  const files = readdirSync(SUPABASE_DIR)
    .filter((f) => /^\d{4}_.*\.sql$/.test(f))
    .sort()
  for (const file of files) {
    if (opts.upTo && file > opts.upTo) break
    const sql = readFileSync(new URL(file, SUPABASE_DIR), 'utf8')
    try {
      await db.exec(sql)
    } catch (error) {
      throw new Error(`Migration ${file} failed: ${(error as Error).message}`)
    }
  }
  return db
}

export async function createUser(db: Db, email: string): Promise<string> {
  const res = await db.query<{ id: string }>('insert into auth.users (email) values ($1) returning id', [email])
  return res.rows[0]!.id
}

export async function assign(db: Db, userId: string, role: string, branchId: string | null) {
  await db.query('insert into public.staff_assignments (user_id, branch_id, role) values ($1, $2, $3)', [userId, branchId, role])
}

export async function branchId(db: Db, slug: string): Promise<string> {
  const res = await db.query<{ id: string }>('select id from public.branches where slug = $1', [slug])
  return res.rows[0]!.id
}

export type Actor = { userId: string | null; role?: 'anon' | 'authenticated' | 'service_role' }

/** Runs statements as an API caller (RLS applies, like PostgREST) and commits. */
export async function as<T>(db: Db, actor: Actor, fn: (tx: { query: PGlite['query'] }) => Promise<T>): Promise<T> {
  const role = actor.role ?? (actor.userId ? 'authenticated' : 'anon')
  return db.transaction(async (tx) => {
    await tx.exec(`set local role ${role}`)
    await tx.exec(`select set_config('request.jwt.claim.sub', '${actor.userId ?? ''}', true)`)
    return fn(tx as unknown as { query: PGlite['query'] })
  })
}

/** True when running the callback is rejected by Postgres (RLS violation, constraint, etc.). */
export async function rejects(promise: Promise<unknown>): Promise<boolean> {
  try {
    await promise
    return false
  } catch {
    return true
  }
}
