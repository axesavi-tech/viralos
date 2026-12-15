-- Release 2 database rules: Shopify installs are reachable only with the server secret and only by the shop's managers.
\set ON_ERROR_STOP 1
reset role;
insert into auth.users(id,email) values ('f0000000-0000-0000-0000-00000000000f','shopowner@brand.in'),('f1000000-0000-0000-0000-00000000000f','editor2@brand.in') on conflict do nothing;
select set_config('request.jwt.claim.sub','f0000000-0000-0000-0000-00000000000f',false); set role authenticated;
select vx_bootstrap() as ws \gset
reset role;
insert into vx_members(workspace_id,user_id,role) values(:'ws','f1000000-0000-0000-0000-00000000000f','creative_editor');
select set_config('kathavi.ws', :'ws', false);
select set_config('kathavi.secret', :'secret', false);

set role anon;
do $$ begin
  begin perform vx_shopify_install('wrong-secret','iraaya.myshopify.com','sealed','read_products'); raise exception 'install without the secret';
  exception when raise_exception then if sqlerrm <> 'forbidden' then raise; end if; end;
  perform vx_shopify_install(current_setting('kathavi.secret'),'Iraaya.myshopify.com','v1.sealed-token','read_products,write_products');
  begin perform 1 from vx_shopify_installs; raise exception 'anon can read installs';
  exception when insufficient_privilege then null; end;
  begin perform vx_secret_ok('x'); raise exception 'secret check is callable';
  exception when insufficient_privilege then null; end;
  raise notice 'ok an install is saved only with the server secret, and never readable by clients';
end $$;
reset role;
do $$ begin
  if (select shop from vx_shopify_installs) <> 'iraaya.myshopify.com' then raise exception 'shop not lower-cased'; end if;
  begin insert into vx_shopify_installs(shop,token) values('not a shop','x'); raise exception 'bad shop accepted';
  exception when check_violation then null; end;
  raise notice 'ok shop domains are normalised and validated';
end $$;

-- linking: only a manager of the workspace, only with the secret
set role authenticated;
do $$ declare t text; begin
  begin perform vx_shopify_link(current_setting('kathavi.secret'),'iraaya.myshopify.com',current_setting('kathavi.ws')::uuid,'f1000000-0000-0000-0000-00000000000f'); raise exception 'editor linked a store';
  exception when raise_exception then if sqlerrm <> 'forbidden' then raise; end if; end;
  t := vx_shopify_link(current_setting('kathavi.secret'),'iraaya.myshopify.com',current_setting('kathavi.ws')::uuid,'f0000000-0000-0000-0000-00000000000f');
  if t <> 'v1.sealed-token' then raise exception 'token %', t; end if;
  raise notice 'ok only an owner, admin or brand manager can link the install to their workspace';
end $$;
reset role;

-- Shopify billing sets the workspace plan; an unknown plan is refused; cancelling ends it
set role anon;
do $$ begin
  begin perform vx_shopify_set_plan(current_setting('kathavi.secret'),'iraaya.myshopify.com','platinum','gid://shopify/AppSubscription/1'); raise exception 'unknown plan accepted';
  exception when raise_exception then if sqlerrm <> 'unknown_plan' then raise; end if; end;
  perform vx_shopify_set_plan(current_setting('kathavi.secret'),'iraaya.myshopify.com','growth','gid://shopify/AppSubscription/1');
end $$;
reset role;
do $$ begin
  if (select plan from vx_workspaces where id=current_setting('kathavi.ws')::uuid) <> 'growth' or (select plan_until from vx_workspaces where id=current_setting('kathavi.ws')::uuid) < now() + interval '30 days' then raise exception 'plan not set'; end if;
  raise notice 'ok an active Shopify subscription sets the workspace plan for 31 days';
end $$;

-- the linked workspace gets a Shopify connection; uninstall removes it and blanks the token; redact erases the shop
insert into vx_connections(workspace_id,provider,label,secret,meta) values(:'ws','shopify','Iraaya','v1.sealed-token','{"shop":"iraaya.myshopify.com"}');
insert into vx_connections(workspace_id,provider,label,secret,meta) values(:'ws','whatsapp','WhatsApp','v1.x','{"catalogId":"1234567890"}');
set role anon;
do $$ begin perform vx_shopify_uninstall(current_setting('kathavi.secret'),'iraaya.myshopify.com'); end $$;
reset role;
do $$ begin
  if exists(select 1 from vx_connections where provider='shopify') then raise exception 'connection kept after uninstall'; end if;
  if (select token from vx_shopify_installs where shop='iraaya.myshopify.com') <> '' then raise exception 'token kept after uninstall'; end if;
  if not exists(select 1 from vx_connections where provider='whatsapp') then raise exception 'whatsapp connection lost'; end if;
  if (select plan_until from vx_workspaces where id=current_setting('kathavi.ws')::uuid) > now() then raise exception 'plan kept after uninstall'; end if;
  raise notice 'ok uninstall drops the store connection and the token at once';
end $$;
set role anon;
do $$ begin perform vx_shopify_redact(current_setting('kathavi.secret'),'iraaya.myshopify.com'); end $$;
reset role;
do $$ begin
  if exists(select 1 from vx_shopify_installs) then raise exception 'shop data kept after redact'; end if;
  raise notice 'ok shop/redact erases the install';
end $$;
