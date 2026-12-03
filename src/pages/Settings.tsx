import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Mail, Send } from 'lucide-react';
import { CHANNEL_GROUP_LABELS, CHANNEL_RULES } from '../config/channels';
import { BRAND_ALIASES } from '../config/brands';
import { PageHeader } from '../components/Layout';
import { Badge, Button, Card, useToast } from '../components/ui';
import { getReminderSettings, invokeReminderFunction, listReminderLog, saveReminderSettings } from '../data/api';
import { fmtDate, fmtDateTime } from '../lib/dates';
import { errorMessage, supabase } from '../lib/supabase';

export function Settings() {
  return (
    <>
      <PageHeader title="Settings" />
      <div className="grid gap-4 xl:grid-cols-2">
        <ReminderSettingsCard />
        <PasswordCard />
        <ChannelRulesCard />
        <AliasesCard />
      </div>
    </>
  );
}

function ReminderSettingsCard() {
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ['reminder-settings'], queryFn: getReminderSettings });
  const log = useQuery({ queryKey: ['reminder-log'], queryFn: () => listReminderLog(10) });
  const [recipients, setRecipients] = useState('');
  const [appUrl, setAppUrl] = useState('');
  useEffect(() => {
    if (q.data) {
      setRecipients(q.data.recipients.join(', '));
      setAppUrl(q.data.app_url || window.location.href.split('#')[0]);
    }
  }, [q.data]);
  const list = recipients.split(/[,;\s]+/).map((s) => s.trim()).filter(Boolean);
  const invalid = list.filter((e) => !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e));
  const save = useMutation({
    mutationFn: () => saveReminderSettings({ recipients: list, app_url: appUrl }),
    onSuccess: () => { toast('Saved'); qc.invalidateQueries({ queryKey: ['reminder-settings'] }); },
    onError: (e) => toast(errorMessage(e), 'error'),
  });
  const test = useMutation({
    mutationFn: async (body: Record<string, unknown>) => {
      const r = await invokeReminderFunction(body);
      if (r.error) throw new Error(r.error);
      return r;
    },
    onSuccess: (r) => { toast(r.sent !== undefined ? `Sent ${r.sent} reminder(s)` : 'Test email sent'); qc.invalidateQueries({ queryKey: ['reminder-log'] }); },
    onError: (e) => toast(`Email failed: ${errorMessage(e)}`, 'error'),
  });
  return (
    <Card title={<span className="flex items-center gap-2"><Mail className="h-4 w-4" />Email reminders</span>}>
      <div className="space-y-3">
        <div>
          <label className="label">Recipients (comma separated)</label>
          <input className="input" value={recipients} onChange={(e) => setRecipients(e.target.value)} placeholder="you@bloompharmacy.com" />
          {invalid.length > 0 && <p className="mt-1 text-xs text-red-600">Not valid: {invalid.join(', ')}</p>}
        </div>
        <div>
          <label className="label">App link used in emails</label>
          <input className="input" value={appUrl} onChange={(e) => setAppUrl(e.target.value)} />
        </div>
        <p className="text-xs text-slate-500">Reminders go out once a day at 08:00 Cairo time (09:00 in summer time) as a single digest email. Set a reminder on any offer from its details panel.</p>
        <div className="flex flex-wrap gap-2">
          <Button variant="primary" onClick={() => save.mutate()} loading={save.isPending} disabled={invalid.length > 0}>Save</Button>
          <Button onClick={() => test.mutate({ test: true })} loading={test.isPending && test.variables?.test === true}><Send className="h-4 w-4" />Send test email</Button>
          <Button onClick={() => test.mutate({})} loading={test.isPending && !test.variables?.test}>Send today's due reminders now</Button>
        </div>
        {log.data && log.data.length > 0 && (
          <div>
            <div className="label mt-2">Recent sends</div>
            <ul className="space-y-1 text-xs">
              {log.data.map((l) => (
                <li key={l.id} className="flex flex-wrap gap-2">
                  <Badge tone={l.status === 'sent' ? 'green' : 'red'}>{l.status}</Badge>
                  <span>for {fmtDate(l.fire_date)}</span>
                  <span className="text-slate-400">{fmtDateTime(l.sent_at)}</span>
                  {l.error && <span className="text-red-600">{l.error}</span>}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </Card>
  );
}

function PasswordCard() {
  const toast = useToast();
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const m = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.auth.updateUser({ password: pw });
      if (error) throw error;
    },
    onSuccess: () => { toast('Password changed'); setPw(''); setPw2(''); },
    onError: (e) => toast(errorMessage(e), 'error'),
  });
  return (
    <Card title="Change password">
      <div className="space-y-3">
        <input type="password" className="input" placeholder="New password (min. 10 characters)" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="new-password" />
        <input type="password" className="input" placeholder="Repeat new password" value={pw2} onChange={(e) => setPw2(e.target.value)} autoComplete="new-password" />
        <Button variant="primary" disabled={pw.length < 10 || pw !== pw2} loading={m.isPending} onClick={() => m.mutate()}>Change password</Button>
      </div>
    </Card>
  );
}

function ChannelRulesCard() {
  return (
    <Card title="Branch → channel rules">
      <p className="mb-3 text-sm text-slate-600">Edit <code className="rounded bg-slate-100 px-1">src/config/channels.ts</code> and redeploy to change these. Values like "ALMAZA ONLY" are treated as a single branch (no Shopify action).</p>
      <table className="w-full border-separate border-spacing-0 text-sm">
        <thead><tr><th className="th">Channel</th><th className="th">Group</th><th className="th">Shopify</th><th className="th">Matches</th></tr></thead>
        <tbody>
          {CHANNEL_RULES.map((r) => (
            <tr key={r.code}>
              <td className="td font-medium">{r.label}</td>
              <td className="td">{CHANNEL_GROUP_LABELS[r.group]}</td>
              <td className="td">{r.needsShopify ? <Badge tone="green">Yes</Badge> : <Badge>No</Badge>}</td>
              <td className="td text-xs text-slate-500">{r.match.filter((m) => typeof m === 'string').join(' · ')}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}

function AliasesCard() {
  return (
    <Card title="Brand aliases">
      <p className="mb-3 text-sm text-slate-600">Spellings treated as the same brand when matching versions. Edit <code className="rounded bg-slate-100 px-1">src/config/brands.ts</code>.</p>
      <ul className="grid grid-cols-1 gap-1 text-sm sm:grid-cols-2">
        {Object.entries(BRAND_ALIASES).map(([a, b]) => <li key={a}><span className="text-slate-500">{a}</span> → <span className="font-medium">{b}</span></li>)}
      </ul>
    </Card>
  );
}
