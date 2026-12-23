import { createClient } from '@supabase/supabase-js';
import { DEMO_MODE, createDemoSupabase } from '@/lib/demo';
import { trackingFetch } from '@/lib/errorReporter';

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL;
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY;

if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
  throw new Error('Missing Supabase environment variables. Check .env.local');
}

// Demo mode (test copy only): a made-up person whose data stays in this
// browser. The real database is never contacted while it is on.
const realClient = () => createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
  // Logs server errors to the Maintenance tab in Insight.
  global: { fetch: trackingFetch },
});

export const supabase: ReturnType<typeof realClient> = DEMO_MODE
  ? (createDemoSupabase() as ReturnType<typeof realClient>)
  : realClient();
