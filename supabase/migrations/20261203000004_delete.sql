-- Delete a whole campaign (month) or the latest uploaded sheet version.
--
-- The history tables are append-only for signed-in users (see 0002_security.sql),
-- so deletes go through these two functions. They run as the table owner
-- (security definer), check that the caller is signed in, and remove every
-- dependent row in the right order so nothing is left orphaned.
-- Both return the storage paths of the original Excel files so the app can
-- remove them from the promo-files bucket.

-- Internal helper: remove offers and everything that hangs off them.
create or replace function public._purge_offers(p_offers uuid[])
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if coalesce(array_length(p_offers, 1), 0) = 0 then return; end if;
  delete from reminders where offer_id = any(p_offers);          -- reminder_log rows keep history (offer_id set null)
  delete from offer_sku_links where offer_id = any(p_offers);
  update reconciliations set offer_id = null where offer_id = any(p_offers);
  delete from execution_events where offer_id = any(p_offers);
  delete from shopify_execution where offer_id = any(p_offers);
  update offers set current_revision_id = null where id = any(p_offers);
  delete from diff_items where offer_id = any(p_offers);
  delete from offer_revisions where offer_id = any(p_offers);
  delete from offers where id = any(p_offers);
end;
$$;

-- Delete a whole month: all its sheet versions, offers, revisions, diffs and Shopify ticks.
-- SKU lists are kept (they are only detached from the month).
create or replace function public.delete_campaign(p_campaign uuid)
returns text[]
language plpgsql
security definer
set search_path = public
as $$
declare
  v_paths text[];
  v_offers uuid[];
begin
  if auth.uid() is null then raise exception 'Not signed in' using errcode = '42501'; end if;
  if not exists (select 1 from campaigns where id = p_campaign) then raise exception 'Campaign not found'; end if;

  select coalesce(array_agg(storage_path) filter (where storage_path is not null), '{}')
    into v_paths from sheet_versions where campaign_id = p_campaign;
  select coalesce(array_agg(id), '{}') into v_offers from offers where campaign_id = p_campaign;

  perform _purge_offers(v_offers);
  delete from diff_items where version_id in (select id from sheet_versions where campaign_id = p_campaign);
  update sku_lists set campaign_id = null where campaign_id = p_campaign;
  delete from sheet_versions where campaign_id = p_campaign;
  delete from campaigns where id = p_campaign;
  return v_paths;
end;
$$;

-- Delete the newest sheet version of a month and roll every offer back to how
-- the previous version left it. Only the newest version can be deleted, because
-- later versions were compared against the ones before them. Deleting the only
-- version deletes the month.
create or replace function public.delete_latest_version(p_version uuid)
returns text[]
language plpgsql
security definer
set search_path = public
as $$
declare
  v sheet_versions%rowtype;
  v_latest uuid;
  v_new_offers uuid[];
  r record;
  v_prev offer_revisions%rowtype;
  v_status text;
  v_status_ver uuid;
begin
  if auth.uid() is null then raise exception 'Not signed in' using errcode = '42501'; end if;
  select * into v from sheet_versions where id = p_version;
  if not found then raise exception 'Version not found'; end if;

  select id into v_latest from sheet_versions where campaign_id = v.campaign_id order by seq desc limit 1;
  if v_latest <> p_version then
    raise exception 'Only the newest version of a month can be deleted. Delete the newer versions first.' using errcode = 'P0001';
  end if;

  if not exists (select 1 from sheet_versions where campaign_id = v.campaign_id and id <> p_version) then
    return delete_campaign(v.campaign_id);
  end if;

  -- Offers that first appeared in this version disappear completely.
  select coalesce(array_agg(id), '{}') into v_new_offers from offers where first_version_id = p_version;
  perform _purge_offers(v_new_offers);

  -- Every other offer this version touched goes back to its state before it.
  for r in
    select distinct d.offer_id from diff_items d where d.version_id = p_version
    union
    select o.id from offers o where o.last_version_id = p_version or o.status_changed_version_id = p_version
  loop
    select rv.* into v_prev
    from offer_revisions rv join sheet_versions sv on sv.id = rv.version_id
    where rv.offer_id = r.offer_id and sv.seq < v.seq
    order by sv.seq desc, rv.row_no
    limit 1;
    if not found then
      perform _purge_offers(array[r.offer_id]);
      continue;
    end if;

    -- Status = what the latest earlier diff said (removed -> cancelled/expired, otherwise active).
    select case when d.change_type in ('cancelled', 'expired_dropped') then d.change_type else 'active' end, d.version_id
      into v_status, v_status_ver
    from diff_items d join sheet_versions sv on sv.id = d.version_id
    where d.offer_id = r.offer_id and sv.seq < v.seq
      and d.change_type in ('added', 'reinstated', 'cancelled', 'expired_dropped')
    order by sv.seq desc
    limit 1;

    -- A Done tick placed on a revision from the deleted version moves back to the restored revision.
    update shopify_execution s set done_revision_id = v_prev.id
    where s.offer_id = r.offer_id
      and s.done_revision_id in (select id from offer_revisions where offer_id = r.offer_id and version_id = p_version);

    update offers set
      current_revision_id = v_prev.id,
      last_version_id = v_prev.version_id,
      brand = v_prev.brand,
      scope = v_prev.scope,
      identity_key = v_prev.identity_key,
      channel_code = v_prev.channel_code,
      status = coalesce(v_status, 'active'),
      status_changed_version_id = coalesce(v_status_ver, first_version_id)
    where id = r.offer_id;
  end loop;

  delete from execution_events
  where event = 'alert_raised' and payload->>'version_id' = p_version::text;
  delete from diff_items where version_id = p_version;
  delete from offer_revisions where version_id = p_version;
  update sheet_versions set base_version_id = null where base_version_id = p_version;
  delete from sheet_versions where id = p_version;

  return case when v.storage_path is null then '{}'::text[] else array[v.storage_path] end;
end;
$$;

revoke execute on function public._purge_offers(uuid[]) from public, anon, authenticated;
revoke execute on function public.delete_campaign(uuid), public.delete_latest_version(uuid) from public, anon;
grant execute on function public.delete_campaign(uuid), public.delete_latest_version(uuid) to authenticated;

-- Let signed-in users remove the original Excel files of a deleted version.
drop policy if exists "promo files delete" on storage.objects;
create policy "promo files delete" on storage.objects for delete to authenticated using (bucket_id = 'promo-files');
