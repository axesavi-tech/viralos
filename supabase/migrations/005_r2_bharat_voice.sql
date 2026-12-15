-- Kathavi Release 2 "Bharat Voice": Shopify App Store installs and WhatsApp catalogue connection. Safe to re-run.

-- WhatsApp Business (catalogue id + number) is a connection like the stores and Meta.
alter table public.vx_connections drop constraint if exists vx_connections_provider_check;
alter table public.vx_connections add constraint vx_connections_provider_check check (provider in ('meta','shopify','woocommerce','bigcommerce','wix','feed','whatsapp'));

-- One shared check of the server secret for functions that webhooks call without a signed-in user.
create or replace function public.vx_secret_ok(p_secret text) returns boolean language sql stable security definer set search_path=public, extensions as $$
  select p_secret is not null and encode(extensions.digest(p_secret,'sha256'),'hex') = (select value from vx_private where key='server_secret_sha256') $$;
revoke execute on function public.vx_secret_ok(text) from public, anon, authenticated;

-- Shopify App Store installs. A merchant can install before they have a Kathavi account, so the install is stored first
-- and linked to a workspace when they sign in. The offline token is sealed (AES-256-GCM) by the server before it arrives.
create table if not exists public.vx_shopify_installs(
  shop text primary key check (shop ~ '^[a-z0-9][a-z0-9-]*\.myshopify\.com$'),
  token text not null, scopes text not null default '',
  workspace_id uuid references public.vx_workspaces(id) on delete set null,
  plan text, subscription_id text,
  installed_at timestamptz not null default now(), uninstalled_at timestamptz, updated_at timestamptz not null default now());
alter table public.vx_shopify_installs enable row level security; -- no client policies: only the functions below touch it
revoke all on public.vx_shopify_installs from anon, authenticated;

create or replace function public.vx_shopify_install(p_secret text, p_shop text, p_token text, p_scopes text) returns void language plpgsql security definer set search_path=public as $$
begin
  if not vx_secret_ok(p_secret) then raise exception 'forbidden'; end if;
  insert into vx_shopify_installs(shop, token, scopes) values (lower(p_shop), p_token, coalesce(p_scopes,''))
  on conflict (shop) do update set token=excluded.token, scopes=excluded.scopes, uninstalled_at=null, updated_at=now();
end $$;

-- Links an install to a workspace the caller manages; returns the sealed token so the server can save the store connection.
create or replace function public.vx_shopify_link(p_secret text, p_shop text, ws uuid, uid uuid) returns text language plpgsql security definer set search_path=public as $$
declare t text;
begin
  if not vx_secret_ok(p_secret) then raise exception 'forbidden'; end if;
  if not exists(select 1 from vx_members where workspace_id=ws and user_id=uid and role in ('owner','admin','brand_manager')) then raise exception 'forbidden'; end if;
  update vx_shopify_installs set workspace_id=ws, updated_at=now() where shop=lower(p_shop) and uninstalled_at is null and (workspace_id is null or workspace_id=ws) returning token into t;
  if t is null then raise exception 'not_installed'; end if;
  insert into vx_audit(workspace_id,user_id,action,meta) values(ws,uid,'shopify_app_linked',jsonb_build_object('shop',lower(p_shop)));
  return t;
end $$;

-- Shopify billing decides the plan of the linked workspace: an active subscription sets the tier for 31 days (renewed by
-- each app_subscriptions/update webhook); a cancelled one ends it. Monthly credits then flow through vx_grant_monthly.
create or replace function public.vx_shopify_set_plan(p_secret text, p_shop text, p_plan text, p_subscription text) returns void language plpgsql security definer set search_path=public as $$
declare ws uuid;
begin
  if not vx_secret_ok(p_secret) then raise exception 'forbidden'; end if;
  if p_plan is not null and p_plan not in ('creator','growth','professional','agency') then raise exception 'unknown_plan'; end if;
  update vx_shopify_installs set plan=p_plan, subscription_id=p_subscription, updated_at=now() where shop=lower(p_shop) returning workspace_id into ws;
  if ws is null then return; end if;
  if p_plan is null then update vx_workspaces set plan_until=least(coalesce(plan_until, now()), now()) where id=ws;
  else update vx_workspaces set plan=p_plan, plan_until=now() + interval '31 days' where id=ws; end if;
  insert into vx_audit(workspace_id,action,meta) values(ws,'shopify_plan',jsonb_build_object('plan',p_plan,'subscription',p_subscription));
end $$;

-- app/uninstalled: stop using the token at once and remove the store connection it created.
create or replace function public.vx_shopify_uninstall(p_secret text, p_shop text) returns void language plpgsql security definer set search_path=public as $$
declare ws uuid;
begin
  if not vx_secret_ok(p_secret) then raise exception 'forbidden'; end if;
  update vx_shopify_installs set uninstalled_at=now(), token='', plan=null, subscription_id=null, updated_at=now() where shop=lower(p_shop) returning workspace_id into ws;
  if ws is not null then
    delete from vx_connections where workspace_id=ws and provider='shopify' and meta->>'shop'=lower(p_shop);
    update vx_workspaces set plan_until=least(coalesce(plan_until, now()), now()) where id=ws and exists(select 1 from vx_audit where workspace_id=ws and action='shopify_plan');
  end if;
end $$;

-- shop/redact (48 h after uninstall): erase everything Kathavi holds for that shop.
create or replace function public.vx_shopify_redact(p_secret text, p_shop text) returns void language plpgsql security definer set search_path=public as $$
declare ws uuid;
begin
  if not vx_secret_ok(p_secret) then raise exception 'forbidden'; end if;
  select workspace_id into ws from vx_shopify_installs where shop=lower(p_shop);
  if ws is not null then delete from vx_connections where workspace_id=ws and provider='shopify' and meta->>'shop'=lower(p_shop); end if;
  delete from vx_shopify_installs where shop=lower(p_shop);
end $$;

do $$ declare f text; begin
  foreach f in array array['vx_shopify_install(text,text,text,text)','vx_shopify_link(text,text,uuid,uuid)','vx_shopify_set_plan(text,text,text,text)','vx_shopify_uninstall(text,text)','vx_shopify_redact(text,text)'] loop
    execute format('revoke execute on function public.%s from public', f);
    execute format('grant execute on function public.%s to anon, authenticated', f); -- callable, but useless without the server secret
  end loop; end $$;
