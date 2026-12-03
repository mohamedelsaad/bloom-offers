// Supabase Edge Function: send-reminders
//
// Called once a day by pg_cron (Authorization: Bearer <CRON_SECRET>) and on
// demand from the app's Settings page by a signed-in user (test email / run now).
// Sends ONE digest email per day listing every reminder due today (Cairo time).
//
// Secrets (supabase secrets set ...):
//   RESEND_API_KEY   required
//   CRON_SECRET      required, long random string, same value as in reminders_cron.sql
//   REMINDER_FROM    optional, e.g. "Bloom Promo Manager <promos@yourdomain.com>"
// SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY are provided automatically.

import { createClient } from 'npm:@supabase/supabase-js@2';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY')!;
const RESEND_API_KEY = Deno.env.get('RESEND_API_KEY') ?? '';
const CRON_SECRET = Deno.env.get('CRON_SECRET') ?? '';
const FROM = Deno.env.get('REMINDER_FROM') ?? 'Bloom Promo Manager <onboarding@resend.dev>';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const TRIGGER_LABEL: Record<string, string> = {
  day_before_start: 'Starts tomorrow',
  on_start: 'Starts today',
  on_end: 'Ends today: deactivate',
  custom: 'Reminder',
};

interface DueRow {
  reminder_id: string;
  offer_id: string;
  trigger: string;
  fire_date: string;
  extra_recipients: string[];
  description: string;
  mechanic_label: string;
  channel_label: string;
  start_date: string | null;
  end_date: string | null;
  needs_shopify: boolean;
  is_done: boolean;
  needs_update: boolean;
  excluded_sku_count: number;
  included_sku_count: number;
  notes: string;
  campaign_month: string;
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
}

function esc(s: unknown): string {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

function fmt(d: string | null): string {
  if (!d) return '—';
  const [y, m, day] = d.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, day)).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
}

function skuText(r: DueRow): string {
  if (r.excluded_sku_count > 0) return `🚫 ${r.excluded_sku_count} excluded SKUs`;
  if (r.included_sku_count > 0) return `✅ ${r.included_sku_count} included SKUs only`;
  return 'No SKU conditions';
}

function digestHtml(rows: DueRow[], appUrl: string): string {
  const items = rows
    .map((r) => {
      const status = r.needs_update
        ? '<span style="color:#b22025;font-weight:600">⚠️ Modified after Shopify setup</span>'
        : r.is_done
          ? '✔ Done on Shopify'
          : r.needs_shopify
            ? '○ Not yet on Shopify'
            : 'In-store only';
      const link = appUrl ? `<a href="${esc(appUrl)}#/offers?offer=${r.offer_id}" style="color:#b22025">Open</a>` : '';
      return `<tr>
        <td style="padding:10px;border-bottom:1px solid #eee"><strong>${esc(TRIGGER_LABEL[r.trigger] ?? 'Reminder')}</strong></td>
        <td style="padding:10px;border-bottom:1px solid #eee" dir="auto"><strong>${esc(r.description)}</strong><br>
          <span style="color:#555">${esc(r.mechanic_label)}</span></td>
        <td style="padding:10px;border-bottom:1px solid #eee">${fmt(r.start_date)} → ${fmt(r.end_date)}</td>
        <td style="padding:10px;border-bottom:1px solid #eee">${esc(r.channel_label)}</td>
        <td style="padding:10px;border-bottom:1px solid #eee">${skuText(r)}</td>
        <td style="padding:10px;border-bottom:1px solid #eee">${status} ${link}</td>
      </tr>`;
    })
    .join('');
  return `<div style="font-family:Arial,Helvetica,sans-serif;color:#222">
    <div style="background:#b22025;color:#fff;padding:16px 20px;font-size:18px;font-weight:bold">Bloom Promo Manager: today's reminders</div>
    <table style="border-collapse:collapse;width:100%;font-size:14px">
      <thead><tr style="text-align:left;background:#fafafa">
        <th style="padding:10px">When</th><th style="padding:10px">Offer</th><th style="padding:10px">Dates</th>
        <th style="padding:10px">Channel</th><th style="padding:10px">SKU conditions</th><th style="padding:10px">Shopify</th>
      </tr></thead><tbody>${items}</tbody></table>
    <p style="color:#888;font-size:12px;padding:0 20px">Sent automatically. Change reminders on each offer in the app.</p>
  </div>`;
}

async function sendEmail(to: string[], subject: string, html: string): Promise<{ id?: string; error?: string }> {
  if (!RESEND_API_KEY) return { error: 'RESEND_API_KEY is not set' };
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: FROM, to, subject, html }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) return { error: `${res.status} ${JSON.stringify(body)}` };
  return { id: (body as { id?: string }).id };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);

  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
  let mode: 'cron' | 'user' | null = null;
  if (CRON_SECRET && token === CRON_SECRET) mode = 'cron';
  else if (token) {
    const userClient = createClient(SUPABASE_URL, ANON_KEY, { global: { headers: { Authorization: `Bearer ${token}` } } });
    const { data } = await userClient.auth.getUser(token);
    if (data?.user) mode = 'user';
  }
  if (!mode) return json({ error: 'Unauthorized' }, 401);

  const body = (await req.json().catch(() => ({}))) as { test?: boolean };
  const admin = createClient(SUPABASE_URL, SERVICE_KEY);

  const { data: settingsRow } = await admin.from('app_settings').select('value').eq('key', 'reminders').maybeSingle();
  const settings = (settingsRow?.value ?? {}) as { recipients?: string[]; app_url?: string };
  const recipients = (settings.recipients ?? []).filter((e) => /.+@.+\..+/.test(e));

  if (body.test && mode === 'user') {
    if (!recipients.length) return json({ error: 'Add at least one recipient in Settings first.' }, 400);
    const r = await sendEmail(recipients, 'Bloom Promo Manager: test email', `<p>Reminder emails are set up correctly.</p>`);
    return r.error ? json({ error: r.error }, 502) : json({ ok: true, id: r.id });
  }

  const { data: due, error } = await admin.from('reminders_due').select('*');
  if (error) return json({ error: error.message }, 500);
  const rows = (due ?? []) as DueRow[];
  if (!rows.length) return json({ ok: true, sent: 0 });

  const allTo = Array.from(new Set([...recipients, ...rows.flatMap((r) => r.extra_recipients ?? [])]));
  if (!allTo.length) return json({ error: 'No recipients configured.' }, 400);

  rows.sort((a, b) => (a.trigger === 'on_end' ? 1 : 0) - (b.trigger === 'on_end' ? 1 : 0) || a.description.localeCompare(b.description));
  const subject = `Bloom promos today: ${rows.length} reminder${rows.length > 1 ? 's' : ''}`;
  const result = await sendEmail(allTo, subject, digestHtml(rows, settings.app_url ?? ''));

  await admin.from('reminder_log').insert(
    rows.map((r) => ({
      reminder_id: r.reminder_id, offer_id: r.offer_id, fire_date: r.fire_date, recipients: allTo,
      provider_id: result.id ?? null, status: result.error ? 'failed' : 'sent', error: result.error ?? null,
    })),
  );
  if (result.error) return json({ error: result.error }, 502);

  for (const r of rows) {
    await admin.from('reminders').update({ last_sent_for: r.fire_date, last_sent_at: new Date().toISOString() }).eq('id', r.reminder_id);
  }
  return json({ ok: true, sent: rows.length, id: result.id });
});
