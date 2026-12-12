import { createClient } from '@supabase/supabase-js'

/**
 * Cookie-free anonymous client for public pages. Row level security still decides what it can read
 * (only published branches and confirmed content), and pages using it can be cached and revalidated.
 */
export function createPublicClient() {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
}
