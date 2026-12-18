import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY;

if (!url || !key) {
  // Shown on screen by App when missing, so a bad deploy is obvious.
  console.error('Insight: Supabase settings are missing.');
}

export const supabase = createClient(url ?? 'http://invalid.local', key ?? 'missing', {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: false,
    // Separate storage key so it never mixes with the app's login on the same browser.
    storageKey: 'insight-auth',
  },
});

export const configured = Boolean(url && key);
