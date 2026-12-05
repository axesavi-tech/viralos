-- Kathavi Release 1 "Product-True": fidelity reports, approvals, product analytics, brand memory, design partners.
-- Safe to re-run. Every table is workspace-scoped and protected by row-level security like the core tables.

-- 1. Fidelity: one report per generated image checked against its product photo.
create table if not exists public.vx_fidelity(
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.vx_workspaces(id) on delete cascade,
  asset_path text not null check (char_length(asset_path) <= 400),
  original_ref text not null check (char_length(original_ref) <= 1000),
  score smallint not null check (score between 0 and 100),
  verdict text not null check (verdict in ('pass','review','reject')),
  report jsonb not null,
  locked_from uuid references public.vx_fidelity(id) on delete set null,
  created_by uuid, created_at timestamptz not null default now());
create index if not exists vx_fidelity_asset on public.vx_fidelity(workspace_id, asset_path, created_at desc);
alter table public.vx_fidelity enable row level security;
drop policy if exists fid_sel on public.vx_fidelity; drop policy if exists fid_ins on public.vx_fidelity;
create policy fid_sel on public.vx_fidelity for select to authenticated using (vx_is_member(workspace_id) or vx_is_admin());
create policy fid_ins on public.vx_fidelity for insert to authenticated with check (vx_can_write(workspace_id) and created_by = auth.uid());

-- 2. Approvals: who approved which asset, whether it was edited first, and any override of a failed check.
create table if not exists public.vx_approvals(
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.vx_workspaces(id) on delete cascade,
  asset_path text not null check (char_length(asset_path) <= 400),
  item_id text check (char_length(item_id) <= 200),
  fidelity_id uuid references public.vx_fidelity(id) on delete set null,
  verdict text check (verdict in ('pass','review','reject')),
  edited boolean not null default false,
  override_reason text check (char_length(override_reason) <= 300),
  approved_by uuid not null, approved_at timestamptz not null default now());
create index if not exists vx_approvals_asset on public.vx_approvals(workspace_id, asset_path, approved_at desc);
alter table public.vx_approvals enable row level security;
drop policy if exists apr_sel on public.vx_approvals; drop policy if exists apr_ins on public.vx_approvals;
create policy apr_sel on public.vx_approvals for select to authenticated using (vx_is_member(workspace_id) or vx_is_admin());
-- only roles that may approve; an override of a rejected check needs an owner or admin
create policy apr_ins on public.vx_approvals for insert to authenticated with check (
  approved_by = auth.uid()
  and vx_role(workspace_id) in ('owner','admin','brand_manager','marketing_manager','approver')
  and (coalesce(verdict,'pass') <> 'reject' or (vx_can_manage(workspace_id) and char_length(coalesce(override_reason,'')) >= 8)));

-- 3. Product analytics: a fixed vocabulary of events, so the exit criteria (active brands, paying brands,
--    "approved without edits") are measured, not guessed.
create table if not exists public.vx_events(
  id bigserial primary key,
  workspace_id uuid not null references public.vx_workspaces(id) on delete cascade,
  user_id uuid,
  name text not null check (name ~ '^[a-z][a-z0-9_]{2,40}$'),
  props jsonb not null default '{}' check (pg_column_size(props) <= 4000),
  created_at timestamptz not null default now());
create index if not exists vx_events_ws_time on public.vx_events(workspace_id, created_at desc);
create index if not exists vx_events_name_time on public.vx_events(name, created_at desc);
alter table public.vx_events enable row level security;
drop policy if exists evt_sel on public.vx_events; drop policy if exists evt_ins on public.vx_events;
create policy evt_sel on public.vx_events for select to authenticated using (vx_can_manage(workspace_id) or vx_is_admin());
create policy evt_ins on public.vx_events for insert to authenticated with check (vx_is_member(workspace_id) and user_id = auth.uid());

-- 4. Brand memory: every accept, edit and reject becomes a signal the next prompt learns from.
create table if not exists public.vx_brand_memory(
  id bigserial primary key,
  workspace_id uuid not null references public.vx_workspaces(id) on delete cascade,
  brand_id text not null check (char_length(brand_id) <= 120),
  kind text not null check (kind in ('approve','edit','reject','prefer','avoid')),
  facet text not null check (facet in ('tone','copy','colour','layout','template','imagery','music','format','language','claim','other')),
  value text not null check (char_length(value) between 1 and 300),
  note text check (char_length(note) <= 300),
  created_by uuid, created_at timestamptz not null default now());
create index if not exists vx_brand_memory_brand on public.vx_brand_memory(workspace_id, brand_id, created_at desc);
alter table public.vx_brand_memory enable row level security;
drop policy if exists bm_sel on public.vx_brand_memory; drop policy if exists bm_ins on public.vx_brand_memory; drop policy if exists bm_del on public.vx_brand_memory;
create policy bm_sel on public.vx_brand_memory for select to authenticated using (vx_is_member(workspace_id));
create policy bm_ins on public.vx_brand_memory for insert to authenticated with check (vx_can_write(workspace_id) and created_by = auth.uid());
create policy bm_del on public.vx_brand_memory for delete to authenticated using (vx_can_manage(workspace_id));

-- 5. Design partners: invite codes that unlock a price lock (default 50% for 12 months) for the first 20 brands.
create table if not exists public.vx_partner_codes(
  code text primary key check (code ~ '^[A-Z0-9-]{6,32}$'),
  discount_pct smallint not null default 50 check (discount_pct between 0 and 90),
  months smallint not null default 12 check (months between 1 and 36),
  max_uses smallint not null default 1 check (max_uses between 1 and 100),
  uses smallint not null default 0,
  note text, created_at timestamptz not null default now());
alter table public.vx_partner_codes enable row level security;
drop policy if exists pc_admin on public.vx_partner_codes;
create policy pc_admin on public.vx_partner_codes for all to authenticated using (vx_is_admin()) with check (vx_is_admin());

alter table public.vx_workspaces add column if not exists partner_code text;
alter table public.vx_workspaces add column if not exists partner_discount_pct smallint not null default 0;
alter table public.vx_workspaces add column if not exists partner_until timestamptz;

-- Redeem a code for a workspace (owner/admin only). Atomic: a code cannot be over-used by two people at once.
create or replace function public.vx_redeem_partner(ws uuid, p_code text) returns jsonb language plpgsql security definer set search_path=public as $$
declare pc record;
begin
  if not vx_can_manage(ws) then raise exception 'forbidden'; end if;
  if exists(select 1 from vx_workspaces where id=ws and partner_code is not null) then raise exception 'already_partner'; end if;
  select * into pc from vx_partner_codes where code=upper(trim(p_code)) for update;
  if pc is null or pc.uses >= pc.max_uses then raise exception 'invalid_code'; end if;
  update vx_partner_codes set uses=uses+1 where code=pc.code;
  update vx_workspaces set partner_code=pc.code, partner_discount_pct=pc.discount_pct, partner_until=now() + make_interval(months => pc.months) where id=ws;
  insert into vx_audit(workspace_id,user_id,action,meta) values(ws,auth.uid(),'partner_redeemed',jsonb_build_object('code',pc.code,'discount',pc.discount_pct,'months',pc.months));
  return jsonb_build_object('discount_pct',pc.discount_pct,'until',now() + make_interval(months => pc.months));
end $$;

-- Payments honour the partner discount while it lasts (credit packs and plans alike).
create or replace function public.vx_create_payment(ws uuid, gw text, order_id text, product text) returns jsonb language plpgsql security definer set search_path=public as $$
declare p jsonb; amt integer; cr integer; pl text; cur text; disc smallint;
begin
  if not vx_can_write(ws) then raise exception 'forbidden'; end if;
  select value->product into p from vx_settings where key='products';
  if p is null then raise exception 'unknown_product'; end if;
  cur := case when gw='stripe' then 'usd' else 'inr' end;
  amt := (p->>(case when gw='stripe' then 'usd_minor' else 'inr_minor' end))::int; cr := (p->>'credits')::int; pl := p->>'plan';
  select case when partner_until > now() then partner_discount_pct else 0 end into disc from vx_workspaces where id=ws;
  if coalesce(disc,0) > 0 then amt := greatest(100, round(amt * (100 - disc) / 100.0)::int); end if;
  insert into vx_payments(workspace_id,gateway,order_id,product,amount_minor,currency,credits,plan,created_by) values(ws,gw,order_id,product,amt,cur,cr,pl,auth.uid());
  return jsonb_build_object('amount_minor',amt,'currency',cur,'credits',cr,'plan',pl,'discount_pct',coalesce(disc,0));
end $$;

-- 6. Exit-criteria metrics for the platform owner: R1 asks for 20 active brands, 10 paying, ≥70% approved without edits.
create or replace function public.vx_release_metrics(days integer default 30) returns jsonb language plpgsql stable security definer set search_path=public as $$
declare since timestamptz := now() - make_interval(days => greatest(1, least(days, 365)));
begin
  if not vx_is_admin() then raise exception 'forbidden'; end if;
  return jsonb_build_object(
    'window_days', days,
    'active_brands', (select count(distinct workspace_id) from vx_events where created_at >= since and name in ('asset_generated','asset_approved','asset_published')),
    'paying_brands', (select count(distinct workspace_id) from vx_payments where status='paid' and paid_at >= now() - interval '35 days'),
    'approvals', (select count(*) from vx_approvals where approved_at >= since),
    'approved_without_edits', (select count(*) from vx_approvals where approved_at >= since and not edited),
    'fidelity_checks', (select count(*) from vx_fidelity where created_at >= since),
    'fidelity_pass_rate', (select round(avg(case when verdict='pass' then 1 else 0 end)::numeric, 3) from vx_fidelity where created_at >= since),
    'overrides', (select count(*) from vx_approvals where approved_at >= since and override_reason is not null),
    'non_english_share', (select round(avg(case when coalesce(props->>'language','en') not in ('en','') then 1 else 0 end)::numeric, 3) from vx_events where created_at >= since and name='copy_generated'));
end $$;

revoke truncate, trigger, references on public.vx_fidelity, public.vx_approvals, public.vx_events, public.vx_brand_memory, public.vx_partner_codes from anon, authenticated;
grant select, insert on public.vx_fidelity, public.vx_approvals, public.vx_events to authenticated;
grant select, insert, delete on public.vx_brand_memory to authenticated;
grant select, insert, update, delete on public.vx_partner_codes to authenticated;
grant usage, select on sequence public.vx_events_id_seq, public.vx_brand_memory_id_seq to authenticated;
revoke execute on function public.vx_redeem_partner(uuid, text), public.vx_release_metrics(integer), public.vx_create_payment(uuid, text, text, text) from public, anon;
grant execute on function public.vx_redeem_partner(uuid, text), public.vx_release_metrics(integer), public.vx_create_payment(uuid, text, text, text) to authenticated;
