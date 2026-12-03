-- Row Level Security: only signed-in users can read or write anything.
-- Public sign-ups must also be switched off in Authentication > Providers > Email.

do $$
declare t text;
begin
  foreach t in array array[
    'campaigns', 'sheet_versions', 'offers', 'offer_revisions', 'diff_items',
    'shopify_execution', 'execution_events', 'sku_lists', 'sku_list_versions',
    'sku_items', 'offer_sku_links', 'reconciliations', 'reminders', 'reminder_log', 'app_settings'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "signed-in full access" on public.%I', t);
    execute format(
      'create policy "signed-in full access" on public.%I for all to authenticated using (true) with check (true)', t);
  end loop;
end $$;

-- Table and function privileges for signed-in users. Newer Supabase projects no
-- longer grant these automatically, which shows up as "permission denied".
grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;
grant execute on all functions in schema public to authenticated;

-- History tables are append-only for the app: no updates or deletes from the browser.
revoke update, delete on public.offer_revisions, public.diff_items, public.execution_events,
  public.sku_items, public.sku_list_versions, public.reminder_log from authenticated;
revoke delete on public.sheet_versions, public.offers from authenticated;
revoke all on all tables in schema public from anon;

-- Private bucket for the original uploaded Excel files (audit trail).
insert into storage.buckets (id, name, public)
values ('promo-files', 'promo-files', false)
on conflict (id) do nothing;

drop policy if exists "promo files read" on storage.objects;
drop policy if exists "promo files insert" on storage.objects;
create policy "promo files read" on storage.objects for select to authenticated using (bucket_id = 'promo-files');
create policy "promo files insert" on storage.objects for insert to authenticated with check (bucket_id = 'promo-files');
