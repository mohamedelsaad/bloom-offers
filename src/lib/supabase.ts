import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const supabaseConfigured = Boolean(url && anonKey);

export const supabase = createClient(url || 'http://localhost:54321', anonKey || 'missing-anon-key', {
  auth: { persistSession: true, autoRefreshToken: true, storageKey: 'bloom-promo-auth' },
});

export const USERNAME_DOMAIN = (import.meta.env.VITE_USERNAME_DOMAIN as string | undefined) || 'bloompharmacy.com';

/** "mohamed" -> "mohamed@bloompharmacy.com"; a full email is used as typed. */
export function usernameToEmail(username: string): string {
  const u = username.trim().toLowerCase();
  return u.includes('@') ? u : `${u}@${USERNAME_DOMAIN}`;
}

export function errorMessage(e: unknown): string {
  if (!e) return 'Unknown error';
  if (typeof e === 'string') return e;
  if (e instanceof Error) return e.message;
  const m = (e as { message?: string }).message;
  return m ?? JSON.stringify(e);
}
