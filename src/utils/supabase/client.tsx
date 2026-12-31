import { createClient as createSupabaseClient } from '@supabase/supabase-js';
import { supabaseUrl, publicAnonKey } from './info';
import { Database } from './database.types';
import { withGatewayCodes } from './gatewayFetch';

// Singleton Supabase client for frontend
let supabaseClient: ReturnType<typeof createSupabaseClient<Database>> | null = null;

export function createClient() {
  if (supabaseClient) {
    return supabaseClient;
  }

  supabaseClient = createSupabaseClient<Database>(supabaseUrl, publicAnonKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
    global: { fetch: withGatewayCodes((input, init) => fetch(input, init)) },
  });

  return supabaseClient;
}
