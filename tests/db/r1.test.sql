-- Release 1 database rules, checked as real signed-in roles under row-level security.
\set ON_ERROR_STOP 1
set client_min_messages = notice;
reset role;
insert into auth.users(id,email) values
 ('a0000000-0000-0000-0000-00000000000a','owner@brand.in'),('b0000000-0000-0000-0000-00000000000b','editor@brand.in'),
 ('c0000000-0000-0000-0000-00000000000c','outsider@x.in'),('d0000000-0000-0000-0000-00000000000d','manager@brand.in'),
 ('e0000000-0000-0000-0000-00000000000e','owner2@other.in') on conflict do nothing;
insert into vx_admins(user_id) values(:'owner') on conflict do nothing;

-- owner A creates a workspace the way the app does (vx_bootstrap), then adds an editor and a brand manager
select set_config('request.jwt.claim.sub','a0000000-0000-0000-0000-00000000000a',false); set role authenticated;
select vx_bootstrap() as ws \gset
reset role;
insert into vx_members(workspace_id,user_id,role) values(:'ws','b0000000-0000-0000-0000-00000000000b','creative_editor'),(:'ws','d0000000-0000-0000-0000-00000000000d','brand_manager');
select set_config('kathavi.ws', :'ws', false);

-- fidelity reports
select set_config('request.jwt.claim.sub','b0000000-0000-0000-0000-00000000000b',false); set role authenticated;
do $$ begin
  insert into vx_fidelity(workspace_id,asset_path,original_ref,score,verdict,report,created_by)
  values(current_setting('kathavi.ws')::uuid, current_setting('kathavi.ws')||'/image/x.png','https://cdn.x/p.jpg',62,'reject','{}', auth.uid());
  raise notice 'ok editor can record a fidelity report';
end $$;
do $$ begin
  begin insert into vx_fidelity(workspace_id,asset_path,original_ref,score,verdict,report,created_by)
    values(current_setting('kathavi.ws')::uuid,'p','o',101,'pass','{}',auth.uid()); raise exception 'score 101 accepted';
  exception when check_violation then raise notice 'ok fidelity score must be 0-100'; end;
  begin insert into vx_fidelity(workspace_id,asset_path,original_ref,score,verdict,report,created_by)
    values(current_setting('kathavi.ws')::uuid,'p','o',90,'pass','{}','a0000000-0000-0000-0000-00000000000a'); raise exception 'spoofed author accepted';
  exception when insufficient_privilege then raise notice 'ok a report cannot be filed in someone else''s name'; end;
end $$;
reset role;
select set_config('request.jwt.claim.sub','c0000000-0000-0000-0000-00000000000c',false); set role authenticated;
do $$ begin
  if (select count(*) from vx_fidelity) <> 0 then raise exception 'outsider sees another workspace''s reports'; end if;
  begin insert into vx_fidelity(workspace_id,asset_path,original_ref,score,verdict,report,created_by)
    values(current_setting('kathavi.ws')::uuid,'p','o',90,'pass','{}',auth.uid()); raise exception 'outsider wrote a report';
  exception when insufficient_privilege then null; end;
  raise notice 'ok outsiders can neither read nor write a workspace''s reports';
end $$;
reset role;

-- approvals: who may approve, and overriding a rejected check
select set_config('request.jwt.claim.sub','b0000000-0000-0000-0000-00000000000b',false); set role authenticated;
do $$ begin
  begin insert into vx_approvals(workspace_id,asset_path,verdict,approved_by) values(current_setting('kathavi.ws')::uuid,'p','pass',auth.uid());
    raise exception 'creative editor approved';
  exception when insufficient_privilege then raise notice 'ok a creative editor cannot approve'; end;
end $$;
reset role;
select set_config('request.jwt.claim.sub','d0000000-0000-0000-0000-00000000000d',false); set role authenticated;
do $$ begin
  insert into vx_approvals(workspace_id,asset_path,verdict,edited,approved_by) values(current_setting('kathavi.ws')::uuid,'p1','review',false,auth.uid());
  raise notice 'ok a brand manager can approve a flagged (review) image';
  begin insert into vx_approvals(workspace_id,asset_path,verdict,override_reason,approved_by) values(current_setting('kathavi.ws')::uuid,'p2','reject','Lighting only, checked',auth.uid());
    raise exception 'brand manager overrode a rejected check';
  exception when insufficient_privilege then raise notice 'ok only an owner or admin can override a rejected check'; end;
end $$;
reset role;
select set_config('request.jwt.claim.sub','a0000000-0000-0000-0000-00000000000a',false); set role authenticated;
do $$ begin
  begin insert into vx_approvals(workspace_id,asset_path,verdict,approved_by) values(current_setting('kathavi.ws')::uuid,'p2','reject',auth.uid());
    raise exception 'override without a reason';
  exception when insufficient_privilege then raise notice 'ok an override needs a written reason'; end;
  insert into vx_approvals(workspace_id,asset_path,verdict,override_reason,edited,approved_by) values(current_setting('kathavi.ws')::uuid,'p2','reject','Lighting only, checked against the saree',true,auth.uid());
  raise notice 'ok an owner can override with a reason';
end $$;
reset role;

-- events: members write their own, only managers read
select set_config('request.jwt.claim.sub','b0000000-0000-0000-0000-00000000000b',false); set role authenticated;
do $$ begin
  insert into vx_events(workspace_id,user_id,name,props) values(current_setting('kathavi.ws')::uuid,auth.uid(),'asset_generated','{"format":"post"}');
  insert into vx_events(workspace_id,user_id,name,props) values(current_setting('kathavi.ws')::uuid,auth.uid(),'copy_generated','{"language":"hi"}');
  if (select count(*) from vx_events) <> 0 then raise exception 'editor can read analytics'; end if;
  begin insert into vx_events(workspace_id,user_id,name) values(current_setting('kathavi.ws')::uuid,auth.uid(),'Bad Name!'); raise exception 'bad event name';
  exception when check_violation then null; end;
  raise notice 'ok members log events (checked names), cannot read workspace analytics';
end $$;
reset role;
select set_config('request.jwt.claim.sub','a0000000-0000-0000-0000-00000000000a',false); set role authenticated;
do $$ begin
  if (select count(*) from vx_events) <> 2 then raise exception 'owner sees % events', (select count(*) from vx_events); end if;
  raise notice 'ok owners read their workspace analytics';
end $$;
reset role;

-- brand memory
select set_config('request.jwt.claim.sub','b0000000-0000-0000-0000-00000000000b',false); set role authenticated;
do $$ begin
  insert into vx_brand_memory(workspace_id,brand_id,kind,facet,value,created_by) values(current_setting('kathavi.ws')::uuid,'iraaya','avoid','copy','Never call the saree "cheap"',auth.uid());
  begin insert into vx_brand_memory(workspace_id,brand_id,kind,facet,value,created_by) values(current_setting('kathavi.ws')::uuid,'iraaya','love','copy','x',auth.uid()); raise exception 'bad kind';
  exception when check_violation then null; end;
  begin delete from vx_brand_memory; if found then raise exception 'editor deleted memory'; end if; end;
  raise notice 'ok brand memory: editors add signals, only managers can delete';
end $$;
reset role;

-- design partners and discounted payments
insert into vx_partner_codes(code,discount_pct,months,max_uses,note) values('IRAAYA-DP01',50,12,1,'first design partner');
select set_config('request.jwt.claim.sub','a0000000-0000-0000-0000-00000000000a',false); set role authenticated;
do $$ declare r jsonb; pay jsonb; full_price int; begin
  begin perform 1 from vx_partner_codes; if found then raise exception 'partner codes readable by a customer'; end if; end;
  r := vx_redeem_partner(current_setting('kathavi.ws')::uuid, ' iraaya-dp01 ');
  if (r->>'discount_pct')::int <> 50 then raise exception 'discount %', r; end if;
  begin perform vx_redeem_partner(current_setting('kathavi.ws')::uuid, 'IRAAYA-DP01'); raise exception 'redeemed twice';
  exception when raise_exception then if sqlerrm <> 'already_partner' then raise; end if; end;
  select (value->'pack_500'->>'inr_minor')::int into full_price from vx_settings where key='products';
  pay := vx_create_payment(current_setting('kathavi.ws')::uuid, 'razorpay', 'order_test_1', 'pack_500');
  if (pay->>'amount_minor')::int <> full_price / 2 then raise exception 'partner price % (full %)', pay, full_price; end if;
  raise notice 'ok partner code redeems once, case-insensitively, and halves the price';
end $$;
reset role;
select set_config('request.jwt.claim.sub','e0000000-0000-0000-0000-00000000000e',false); set role authenticated;
select vx_bootstrap() as ws2 \gset
do $$ begin
  begin perform vx_redeem_partner((select id from vx_workspaces limit 1), 'IRAAYA-DP01'); raise exception 'used up code accepted';
  exception when raise_exception then if sqlerrm not in ('invalid_code','forbidden') then raise; end if; end;
  raise notice 'ok a single-use code cannot be reused by another brand';
end $$;
reset role;

-- release metrics: platform owner only
select set_config('request.jwt.claim.sub','a0000000-0000-0000-0000-00000000000a',false); set role authenticated;
do $$ begin
  begin perform vx_release_metrics(30); raise exception 'non-admin read platform metrics';
  exception when raise_exception then if sqlerrm <> 'forbidden' then raise; end if; end;
  raise notice 'ok platform metrics are hidden from customers';
end $$;
reset role;
select set_config('request.jwt.claim.sub', :'owner', false); set role authenticated;
do $$ declare m jsonb; begin
  m := vx_release_metrics(30);
  if (m->>'approvals')::int <> 2 or (m->>'approved_without_edits')::int <> 1 or (m->>'overrides')::int <> 1 then raise exception 'metrics %', m; end if;
  if (m->>'non_english_share')::numeric <> 1 then raise exception 'language share %', m; end if;
  raise notice 'ok release metrics count approvals, edits, overrides and language share';
end $$;
reset role;

-- signed-out callers reach none of the new functions
set role anon;
do $$ begin
  begin perform vx_redeem_partner(gen_random_uuid(), 'X'); raise exception 'anon called vx_redeem_partner';
  exception when insufficient_privilege then null; end;
  begin perform vx_release_metrics(1); raise exception 'anon called vx_release_metrics';
  exception when insufficient_privilege then null; end;
  begin perform vx_create_payment(gen_random_uuid(),'razorpay','o','pack_500'); raise exception 'anon called vx_create_payment';
  exception when insufficient_privilege then null; end;
  raise notice 'ok signed-out callers cannot run release functions';
end $$;
reset role;
