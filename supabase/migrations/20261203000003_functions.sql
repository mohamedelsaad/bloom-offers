-- Transactional write paths used by the app.

-- ---------------------------------------------------------------------------
-- ingest_version: save one uploaded sheet version and its diff atomically.
--
-- p jsonb = {
--   campaign_month: 'YYYY-MM-01', campaign_title, label, file_name, file_sha256,
--   storage_path, issued_on, base_version_id, parse_report,
--   rows: [{ offer_id|null, change_type, field_changes, critical, match_method,
--            match_score, revision: {...offer_revisions columns...} }],
--   removed: [{ offer_id, change_type: 'cancelled'|'expired_dropped' }]
-- }
-- ---------------------------------------------------------------------------
create or replace function public.ingest_version(p jsonb)
returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_campaign uuid;
  v_version uuid;
  v_seq int;
  v_row jsonb;
  v_rev jsonb;
  v_offer uuid;
  v_revision uuid;
  v_base uuid := nullif(p->>'base_version_id', '')::uuid;
  v_latest uuid;
begin
  insert into campaigns (month, title)
  values ((p->>'campaign_month')::date, nullif(p->>'campaign_title', ''))
  on conflict (month) do update set title = coalesce(campaigns.title, excluded.title)
  returning id into v_campaign;

  -- The diff was computed in the browser against the latest version. Refuse if
  -- someone else uploaded in the meantime, so the diff is never stale.
  select id into v_latest from sheet_versions where campaign_id = v_campaign order by seq desc limit 1;
  if v_latest is distinct from v_base then
    raise exception 'A newer version was uploaded for this month while you were reviewing. Reload and upload again.'
      using errcode = 'P0001';
  end if;

  if exists (select 1 from sheet_versions where campaign_id = v_campaign and file_sha256 = p->>'file_sha256') then
    raise exception 'This exact file was already uploaded for this month.' using errcode = 'P0001';
  end if;

  select coalesce(max(seq), 0) + 1 into v_seq from sheet_versions where campaign_id = v_campaign;

  insert into sheet_versions (campaign_id, seq, label, file_name, file_sha256, storage_path, issued_on, base_version_id, parse_report)
  values (v_campaign, v_seq, p->>'label', p->>'file_name', p->>'file_sha256', nullif(p->>'storage_path', ''),
          (p->>'issued_on')::date, v_base, coalesce(p->'parse_report', '{}'::jsonb))
  returning id into v_version;

  for v_row in select * from jsonb_array_elements(coalesce(p->'rows', '[]'::jsonb)) loop
    v_rev := v_row->'revision';
    v_offer := nullif(v_row->>'offer_id', '')::uuid;

    if v_offer is null then
      insert into offers (campaign_id, identity_key, brand, scope, channel_code, status, first_version_id, last_version_id, status_changed_version_id)
      values (v_campaign, v_rev->>'identity_key', v_rev->>'brand', coalesce(v_rev->>'scope', ''), v_rev->>'channel_code',
              'active', v_version, v_version, v_version)
      returning id into v_offer;
    elsif not exists (select 1 from offers where id = v_offer and campaign_id = v_campaign) then
      raise exception 'Offer % does not belong to this campaign', v_offer;
    end if;

    insert into offer_revisions (
      offer_id, version_id, row_no, sheet_name, raw, description, brand, brand_key, scope, scope_key, identity_key,
      is_incentive, mechanic_raw, mechanic_type, mechanic_canon, mechanic_label, discount_pct, buy_qty, get_qty, get_pct,
      fixed_amount, mix_match, channel_raw, channel_code, channel_label, channel_group, needs_shopify, start_date, end_date,
      terms, terms_key, notes, notes_key, funding, flags, critical_hash, full_hash)
    values (
      v_offer, v_version, (v_rev->>'row_no')::int, v_rev->>'sheet_name', coalesce(v_rev->'raw', '{}'::jsonb),
      v_rev->>'description', v_rev->>'brand', v_rev->>'brand_key', coalesce(v_rev->>'scope', ''), coalesce(v_rev->>'scope_key', ''),
      v_rev->>'identity_key', coalesce((v_rev->>'is_incentive')::boolean, false), coalesce(v_rev->>'mechanic_raw', ''),
      v_rev->>'mechanic_type', v_rev->>'mechanic_canon', v_rev->>'mechanic_label', (v_rev->>'discount_pct')::numeric,
      (v_rev->>'buy_qty')::int, (v_rev->>'get_qty')::int, (v_rev->>'get_pct')::numeric, (v_rev->>'fixed_amount')::numeric,
      coalesce((v_rev->>'mix_match')::boolean, false), coalesce(v_rev->>'channel_raw', ''), v_rev->>'channel_code',
      v_rev->>'channel_label', v_rev->>'channel_group', (v_rev->>'needs_shopify')::boolean,
      (v_rev->>'start_date')::date, (v_rev->>'end_date')::date, coalesce(v_rev->>'terms', ''), coalesce(v_rev->>'terms_key', ''),
      coalesce(v_rev->>'notes', ''), coalesce(v_rev->>'notes_key', ''), coalesce(v_rev->'funding', '[]'::jsonb),
      coalesce(v_rev->'flags', '[]'::jsonb), v_rev->>'critical_hash', v_rev->>'full_hash')
    returning id into v_revision;

    update offers set
      current_revision_id = v_revision,
      last_version_id = v_version,
      brand = v_rev->>'brand',
      scope = coalesce(v_rev->>'scope', ''),
      identity_key = v_rev->>'identity_key',
      channel_code = v_rev->>'channel_code',
      status_changed_version_id = case when status <> 'active' then v_version else status_changed_version_id end,
      status = 'active'
    where id = v_offer;

    insert into diff_items (version_id, base_version_id, offer_id, change_type, field_changes, critical, match_method, match_score)
    values (v_version, v_base, v_offer, v_row->>'change_type', coalesce(v_row->'field_changes', '[]'::jsonb),
            coalesce((v_row->>'critical')::boolean, false), v_row->>'match_method', (v_row->>'match_score')::numeric);
  end loop;

  for v_row in select * from jsonb_array_elements(coalesce(p->'removed', '[]'::jsonb)) loop
    v_offer := (v_row->>'offer_id')::uuid;
    update offers set status = v_row->>'change_type', status_changed_version_id = v_version
    where id = v_offer and campaign_id = v_campaign;
    insert into diff_items (version_id, base_version_id, offer_id, change_type, critical, match_method)
    values (v_version, v_base, v_offer, v_row->>'change_type', v_row->>'change_type' = 'cancelled', 'none');
  end loop;

  -- Log a post-execution alert for every Done offer whose live content no longer matches what was set up.
  insert into execution_events (offer_id, event, payload)
  select o.offer_id, 'alert_raised', jsonb_build_object('version_id', v_version, 'status', o.status)
  from offer_overview o
  where o.campaign_id = v_campaign and o.needs_update
    and exists (select 1 from diff_items d where d.version_id = v_version and d.offer_id = o.offer_id
                and d.change_type in ('modified', 'cancelled', 'reinstated'));

  return v_version;
end;
$$;

-- ---------------------------------------------------------------------------
-- Done on Shopify toggles
-- ---------------------------------------------------------------------------
create or replace function public.set_offer_done(p_offer uuid, p_done boolean, p_note text default null)
returns void
language plpgsql
security invoker
set search_path = public
as $$
declare v_rev uuid;
begin
  select current_revision_id into v_rev from offers where id = p_offer;
  if v_rev is null then raise exception 'Offer not found'; end if;

  insert into shopify_execution (offer_id, is_done, done_at, done_by, done_revision_id, note, updated_at)
  values (p_offer, p_done, case when p_done then now() end, case when p_done then auth.uid() end,
          case when p_done then v_rev end, p_note, now())
  on conflict (offer_id) do update set
    is_done = excluded.is_done,
    done_at = excluded.done_at,
    done_by = excluded.done_by,
    done_revision_id = excluded.done_revision_id,
    note = coalesce(excluded.note, shopify_execution.note),
    updated_at = now();

  insert into execution_events (offer_id, event, payload)
  values (p_offer, case when p_done then 'marked_done' else 'unmarked_done' end, jsonb_build_object('revision_id', v_rev));
end;
$$;

-- "I updated Shopify to match the new sheet": moves the baseline to the current revision and clears the alert.
create or replace function public.confirm_offer_updated(p_offer uuid)
returns void
language plpgsql
security invoker
set search_path = public
as $$
declare v_rev uuid; v_old uuid; v_status text;
begin
  select current_revision_id, status into v_rev, v_status from offers where id = p_offer;
  select done_revision_id into v_old from shopify_execution where offer_id = p_offer;
  if v_status = 'cancelled' then
    -- Offer removed from the sheet: confirming means it was switched off on Shopify.
    update shopify_execution set is_done = false, done_revision_id = null, updated_at = now() where offer_id = p_offer;
  else
    update shopify_execution set done_revision_id = v_rev, done_at = now(), done_by = auth.uid(), updated_at = now()
    where offer_id = p_offer and is_done;
  end if;
  insert into execution_events (offer_id, event, payload)
  values (p_offer, 'updated_on_shopify', jsonb_build_object('from_revision_id', v_old, 'to_revision_id', v_rev, 'status', v_status));
end;
$$;

-- Save a new version of a SKU list in one call.
create or replace function public.add_sku_list_version(p_list uuid, p_source text, p_file_name text, p_items jsonb)
returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare v_id uuid; v_seq int;
begin
  select coalesce(max(seq), 0) + 1 into v_seq from sku_list_versions where sku_list_id = p_list;
  insert into sku_list_versions (sku_list_id, seq, source, file_name, item_count)
  values (p_list, v_seq, p_source, p_file_name, jsonb_array_length(p_items))
  returning id into v_id;
  insert into sku_items (list_version_id, bloom_code, barcode, sku_name, brand)
  select v_id, nullif(i->>'bloomCode', ''), nullif(i->>'barcode', ''), coalesce(i->>'name', ''), nullif(i->>'brand', '')
  from jsonb_array_elements(p_items) i;
  return v_id;
end;
$$;

grant execute on function public.ingest_version(jsonb), public.set_offer_done(uuid, boolean, text),
  public.confirm_offer_updated(uuid), public.add_sku_list_version(uuid, text, text, jsonb) to authenticated;
revoke execute on function public.ingest_version(jsonb), public.set_offer_done(uuid, boolean, text),
  public.confirm_offer_updated(uuid), public.add_sku_list_version(uuid, text, text, jsonb) from anon, public;
