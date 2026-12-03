-- Bloom Promo & SKU Diff Manager: core schema
-- Run in the Supabase SQL editor (or `supabase db push`). Safe to run once on an empty project.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- Campaigns and sheet versions
-- ---------------------------------------------------------------------------
create table public.campaigns (
  id uuid primary key default gen_random_uuid(),
  month date not null unique check (extract(day from month) = 1),
  title text,
  created_at timestamptz not null default now()
);

create table public.sheet_versions (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns(id) on delete restrict,
  seq int not null,
  label text not null,
  file_name text not null,
  file_sha256 text not null,
  storage_path text,
  issued_on date not null,
  base_version_id uuid references public.sheet_versions(id),
  parse_report jsonb not null default '{}'::jsonb,
  uploaded_by uuid default auth.uid(),
  uploaded_at timestamptz not null default now(),
  unique (campaign_id, seq),
  unique (campaign_id, file_sha256)
);

-- ---------------------------------------------------------------------------
-- Offers: a stable identity that lives across versions
-- ---------------------------------------------------------------------------
create table public.offers (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns(id) on delete restrict,
  identity_key text not null,
  brand text not null,
  scope text not null default '',
  channel_code text not null,
  status text not null default 'active' check (status in ('active', 'cancelled', 'expired_dropped')),
  first_version_id uuid not null references public.sheet_versions(id),
  last_version_id uuid not null references public.sheet_versions(id),
  current_revision_id uuid,
  status_changed_version_id uuid references public.sheet_versions(id),
  created_at timestamptz not null default now()
);
create index offers_campaign_idx on public.offers(campaign_id);

create table public.offer_revisions (
  id uuid primary key default gen_random_uuid(),
  offer_id uuid not null references public.offers(id) on delete restrict,
  version_id uuid not null references public.sheet_versions(id) on delete restrict,
  row_no int not null,
  sheet_name text,
  raw jsonb not null default '{}'::jsonb,
  description text not null,
  brand text not null,
  brand_key text not null,
  scope text not null default '',
  scope_key text not null default '',
  identity_key text not null,
  is_incentive boolean not null default false,
  mechanic_raw text not null default '',
  mechanic_type text not null,
  mechanic_canon text not null,
  mechanic_label text not null,
  discount_pct numeric,
  buy_qty int,
  get_qty int,
  get_pct numeric,
  fixed_amount numeric,
  mix_match boolean not null default false,
  channel_raw text not null default '',
  channel_code text not null,
  channel_label text not null,
  channel_group text not null check (channel_group in ('online', 'all_branches', 'in_store')),
  needs_shopify boolean not null,
  start_date date,
  end_date date,
  terms text not null default '',
  terms_key text not null default '',
  notes text not null default '',
  notes_key text not null default '',
  funding jsonb not null default '[]'::jsonb,
  flags jsonb not null default '[]'::jsonb,
  critical_hash text not null,
  full_hash text not null,
  created_at timestamptz not null default now(),
  unique (offer_id, version_id, row_no)
);
create index offer_revisions_version_idx on public.offer_revisions(version_id);
create index offer_revisions_offer_idx on public.offer_revisions(offer_id);
create index offer_revisions_dates_idx on public.offer_revisions(start_date, end_date);

alter table public.offers
  add constraint offers_current_revision_fk foreign key (current_revision_id) references public.offer_revisions(id);

create table public.diff_items (
  id uuid primary key default gen_random_uuid(),
  version_id uuid not null references public.sheet_versions(id) on delete restrict,
  base_version_id uuid references public.sheet_versions(id),
  offer_id uuid not null references public.offers(id) on delete restrict,
  change_type text not null check (change_type in ('added', 'modified', 'unchanged', 'reinstated', 'cancelled', 'expired_dropped')),
  field_changes jsonb not null default '[]'::jsonb,
  critical boolean not null default false,
  match_method text,
  match_score numeric,
  created_at timestamptz not null default now()
);
create index diff_items_version_idx on public.diff_items(version_id);
create index diff_items_offer_idx on public.diff_items(offer_id);

-- ---------------------------------------------------------------------------
-- Shopify execution tracking
-- ---------------------------------------------------------------------------
create table public.shopify_execution (
  offer_id uuid primary key references public.offers(id) on delete restrict,
  is_done boolean not null default false,
  done_at timestamptz,
  done_by uuid,
  done_revision_id uuid references public.offer_revisions(id),
  note text,
  updated_at timestamptz not null default now()
);

create table public.execution_events (
  id bigint generated always as identity primary key,
  offer_id uuid not null references public.offers(id) on delete restrict,
  event text not null check (event in ('marked_done', 'unmarked_done', 'updated_on_shopify', 'alert_raised', 'note')),
  payload jsonb not null default '{}'::jsonb,
  actor uuid default auth.uid(),
  at timestamptz not null default now()
);
create index execution_events_offer_idx on public.execution_events(offer_id, at desc);

-- ---------------------------------------------------------------------------
-- SKU lists
-- ---------------------------------------------------------------------------
create table public.sku_lists (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid references public.campaigns(id),
  name text not null,
  kind text not null check (kind in ('included', 'excluded', 'shopify_collection', 'catalog')),
  created_at timestamptz not null default now()
);

create table public.sku_list_versions (
  id uuid primary key default gen_random_uuid(),
  sku_list_id uuid not null references public.sku_lists(id) on delete restrict,
  seq int not null,
  source text not null check (source in ('xlsx', 'paste', 'shopify_csv')),
  file_name text,
  item_count int not null default 0,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  unique (sku_list_id, seq)
);

create table public.sku_items (
  id bigint generated always as identity primary key,
  list_version_id uuid not null references public.sku_list_versions(id) on delete restrict,
  bloom_code text,
  barcode text,
  sku_name text not null default '',
  brand text,
  check (bloom_code is not null or barcode is not null)
);
create index sku_items_version_idx on public.sku_items(list_version_id);

create table public.offer_sku_links (
  offer_id uuid not null references public.offers(id) on delete cascade,
  sku_list_id uuid not null references public.sku_lists(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (offer_id, sku_list_id)
);

create table public.reconciliations (
  id uuid primary key default gen_random_uuid(),
  sku_list_id uuid not null references public.sku_lists(id),
  sku_list_version_id uuid not null references public.sku_list_versions(id),
  offer_id uuid references public.offers(id),
  collection_count int not null,
  result jsonb not null,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Reminders and settings
-- ---------------------------------------------------------------------------
create table public.reminders (
  id uuid primary key default gen_random_uuid(),
  offer_id uuid not null references public.offers(id) on delete cascade,
  trigger text not null check (trigger in ('day_before_start', 'on_start', 'on_end', 'custom')),
  offset_days int not null default 0,
  enabled boolean not null default true,
  extra_recipients text[] not null default '{}',
  last_sent_for date,
  last_sent_at timestamptz,
  created_at timestamptz not null default now(),
  unique (offer_id, trigger, offset_days)
);

create table public.reminder_log (
  id bigint generated always as identity primary key,
  reminder_id uuid references public.reminders(id) on delete set null,
  offer_id uuid references public.offers(id) on delete set null,
  fire_date date not null,
  recipients text[] not null,
  provider_id text,
  status text not null,
  error text,
  sent_at timestamptz not null default now()
);

create table public.app_settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);

insert into public.app_settings (key, value) values
  ('reminders', jsonb_build_object('recipients', jsonb_build_array(), 'app_url', ''))
on conflict (key) do nothing;

-- ---------------------------------------------------------------------------
-- Helpers and views
-- ---------------------------------------------------------------------------
create or replace function public.reminder_fire_date(p_trigger text, p_offset int, p_start date, p_end date)
returns date language sql immutable as $$
  select case p_trigger
    when 'day_before_start' then p_start - 1
    when 'on_start' then p_start
    when 'on_end' then p_end
    when 'custom' then p_start + coalesce(p_offset, 0)
  end
$$;

create or replace function public.cairo_today() returns date language sql stable as $$
  select (now() at time zone 'Africa/Cairo')::date
$$;

-- One row per offer with its current content, Shopify state and alert state.
create or replace view public.offer_overview with (security_invoker = true) as
select
  o.id as offer_id,
  o.campaign_id,
  c.month as campaign_month,
  o.identity_key,
  o.status,
  o.first_version_id,
  o.last_version_id,
  o.status_changed_version_id,
  r.id as revision_id,
  r.version_id as revision_version_id,
  r.row_no,
  r.description,
  r.brand,
  r.brand_key,
  r.scope,
  r.scope_key,
  r.is_incentive,
  r.mechanic_raw,
  r.mechanic_type,
  r.mechanic_canon,
  r.mechanic_label,
  r.discount_pct,
  r.channel_raw,
  r.channel_code,
  r.channel_label,
  r.channel_group,
  r.needs_shopify,
  r.start_date,
  r.end_date,
  r.terms,
  r.terms_key,
  r.notes,
  r.notes_key,
  r.funding,
  r.flags,
  r.critical_hash,
  coalesce(e.is_done, false) as is_done,
  e.done_at,
  e.done_revision_id,
  e.note as shopify_note,
  dr.critical_hash as done_critical_hash,
  (coalesce(e.is_done, false) and (o.status = 'cancelled' or dr.critical_hash is distinct from r.critical_hash)) as needs_update,
  (select count(*) from public.offer_sku_links l join public.sku_lists s on s.id = l.sku_list_id where l.offer_id = o.id and s.kind = 'excluded') as excluded_lists,
  (select count(*) from public.offer_sku_links l join public.sku_lists s on s.id = l.sku_list_id where l.offer_id = o.id and s.kind = 'included') as included_lists,
  (select coalesce(sum(v.item_count), 0) from public.offer_sku_links l
     join public.sku_lists s on s.id = l.sku_list_id
     join lateral (select item_count from public.sku_list_versions v where v.sku_list_id = s.id order by seq desc limit 1) v on true
     where l.offer_id = o.id and s.kind = 'excluded') as excluded_sku_count,
  (select coalesce(sum(v.item_count), 0) from public.offer_sku_links l
     join public.sku_lists s on s.id = l.sku_list_id
     join lateral (select item_count from public.sku_list_versions v where v.sku_list_id = s.id order by seq desc limit 1) v on true
     where l.offer_id = o.id and s.kind = 'included') as included_sku_count,
  (select count(*) from public.reminders m where m.offer_id = o.id and m.enabled) as active_reminders,
  (select d.change_type from public.diff_items d where d.offer_id = o.id and d.version_id = o.last_version_id order by d.created_at desc limit 1) as last_change,
  (select d.field_changes from public.diff_items d where d.offer_id = o.id and d.version_id = o.last_version_id order by d.created_at desc limit 1) as last_field_changes,
  (select count(*) from public.offer_revisions x where x.offer_id = o.id) as revision_count
from public.offers o
join public.campaigns c on c.id = o.campaign_id
join public.offer_revisions r on r.id = o.current_revision_id
left join public.shopify_execution e on e.offer_id = o.id
left join public.offer_revisions dr on dr.id = e.done_revision_id;

-- Reminders that should go out today (Cairo time), following the offer's CURRENT dates.
create or replace view public.reminders_due with (security_invoker = true) as
select
  m.id as reminder_id,
  m.trigger,
  m.offset_days,
  m.extra_recipients,
  public.reminder_fire_date(m.trigger, m.offset_days, v.start_date, v.end_date) as fire_date,
  v.*
from public.reminders m
join public.offer_overview v on v.offer_id = m.offer_id
where m.enabled
  and v.status = 'active'
  and public.reminder_fire_date(m.trigger, m.offset_days, v.start_date, v.end_date) = public.cairo_today()
  and m.last_sent_for is distinct from public.cairo_today();
