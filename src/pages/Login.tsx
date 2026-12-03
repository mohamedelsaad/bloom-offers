import { useState, type FormEvent } from 'react';
import { Lock, User } from 'lucide-react';
import { Logo } from '../components/Layout';
import { Button } from '../components/ui';
import { supabase, supabaseConfigured, usernameToEmail } from '../lib/supabase';

export function Login() {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const { error } = await supabase.auth.signInWithPassword({ email: usernameToEmail(username), password });
    setBusy(false);
    if (error) setError(/invalid/i.test(error.message) ? 'Wrong username or password.' : error.message);
  }

  return (
    <div className="flex min-h-full items-center justify-center bg-gradient-to-br from-bloom-700 via-bloom-600 to-bloom-800 p-4">
      <div className="w-full max-w-sm rounded-2xl bg-white p-8 shadow-2xl">
        <Logo className="mb-6 justify-center" />
        <h1 className="mb-1 text-center text-xl font-semibold">Sign in</h1>
        <p className="mb-6 text-center text-sm text-slate-500">Promotions, Shopify execution and SKU lists</p>
        {!supabaseConfigured && (
          <div className="mb-4 rounded-lg bg-amber-50 p-3 text-xs text-amber-800">
            Supabase is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY (see README).
          </div>
        )}
        <form onSubmit={submit} className="space-y-4">
          <div>
            <label className="label" htmlFor="u">Username</label>
            <div className="relative">
              <User className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <input id="u" className="input pl-9" autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} required autoFocus />
            </div>
          </div>
          <div>
            <label className="label" htmlFor="p">Password</label>
            <div className="relative">
              <Lock className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <input id="p" type="password" className="input pl-9" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
            </div>
          </div>
          {error && <p className="text-sm text-red-600">{error}</p>}
          <Button type="submit" variant="primary" className="w-full" loading={busy}>Sign in</Button>
        </form>
        <p className="mt-6 text-center text-xs text-slate-400">Bloom Pharmacy · internal use only</p>
      </div>
    </div>
  );
}
