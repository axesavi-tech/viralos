-- Release 1 "Idea to story" database rules, checked as real signed-in roles under row-level security.
\set ON_ERROR_STOP 1
set client_min_messages = notice;
reset role;
insert into auth.users(id,email) values
 ('f1000000-0000-0000-0000-0000000000f1','founder@idea.in'),('f2000000-0000-0000-0000-0000000000f2','viewer@idea.in'),
 ('f3000000-0000-0000-0000-0000000000f3','stranger@x.in'),('f4000000-0000-0000-0000-0000000000f4','editor@idea.in') on conflict do nothing;

select set_config('request.jwt.claim.sub','f1000000-0000-0000-0000-0000000000f1',false); set role authenticated;
select vx_bootstrap() as ws \gset
reset role;
insert into vx_members(workspace_id,user_id,role) values(:'ws','f2000000-0000-0000-0000-0000000000f2','viewer'),(:'ws','f4000000-0000-0000-0000-0000000000f4','creative_editor');
select set_config('kathavi.ws', :'ws', false);
select set_config('kathavi.secret', :'secret', false);

-- ventures
select set_config('request.jwt.claim.sub','f1000000-0000-0000-0000-0000000000f1',false); set role authenticated;
do $$ declare v uuid; begin
  insert into vx_ventures(workspace_id,name,language,created_by) values(current_setting('kathavi.ws')::uuid,'Kora','or',auth.uid()) returning id into v;
  perform set_config('kathavi.v', v::text, false);
  raise notice 'ok a founder creates a venture in Odia';
  begin insert into vx_ventures(workspace_id,name,created_by,pass_id) values(current_setting('kathavi.ws')::uuid,'Free ride',auth.uid(),gen_random_uuid()); raise exception 'pass set on insert';
  exception when insufficient_privilege then raise notice 'ok an Idea Pass cannot be set by hand on a new venture'; end;
  begin update vx_ventures set pass_id = gen_random_uuid() where id = v; raise exception 'pass set by update';
  exception when raise_exception then raise notice 'ok an Idea Pass cannot be attached by a plain update'; end;
  begin insert into vx_ventures(workspace_id,name,language,created_by) values(current_setting('kathavi.ws')::uuid,'x','fr',auth.uid()); raise exception 'french accepted';
  exception when check_violation then raise notice 'ok only the nine Indian languages and English'; end;
end $$;
reset role;
select set_config('request.jwt.claim.sub','f2000000-0000-0000-0000-0000000000f2',false); set role authenticated;
do $$ begin
  if (select count(*) from vx_ventures) <> 1 then raise exception 'viewer cannot see the venture'; end if;
  begin insert into vx_ventures(workspace_id,name,created_by) values(current_setting('kathavi.ws')::uuid,'v',auth.uid()); raise exception 'viewer created a venture';
  exception when insufficient_privilege then raise notice 'ok a viewer can read ventures but not create them'; end;
end $$;
reset role;
select set_config('request.jwt.claim.sub','f3000000-0000-0000-0000-0000000000f3',false); set role authenticated;
do $$ begin
  if (select count(*) from vx_ventures) + (select count(*) from vx_artifacts) <> 0 then raise exception 'stranger sees ventures'; end if;
  begin insert into vx_artifacts(workspace_id,venture_id,stage,kind,version,body,created_by) values(current_setting('kathavi.ws')::uuid,current_setting('kathavi.v')::uuid,'spark','idea_card',1,'v1.x',auth.uid()); raise exception 'stranger wrote';
  exception when insufficient_privilege then raise notice 'ok outsiders can neither read nor write a venture'; end;
end $$;
reset role;

-- artifacts: only drafts are written; locking is the only change; a locked artifact never changes
select set_config('request.jwt.claim.sub','f1000000-0000-0000-0000-0000000000f1',false); set role authenticated;
do $$ declare a uuid; begin
  begin insert into vx_artifacts(workspace_id,venture_id,stage,kind,version,body,created_by) values(current_setting('kathavi.ws')::uuid,current_setting('kathavi.v')::uuid,'spark','idea_card',1,'plain text',auth.uid()); raise exception 'unsealed accepted';
  exception when check_violation then raise notice 'ok artifacts must arrive sealed'; end;
  begin insert into vx_artifacts(workspace_id,venture_id,stage,kind,version,body,status,created_by) values(current_setting('kathavi.ws')::uuid,current_setting('kathavi.v')::uuid,'spark','idea_card',1,'v1.a','locked',auth.uid()); raise exception 'born locked';
  exception when insufficient_privilege then raise notice 'ok an artifact cannot be born locked (it must be a decision)'; end;
  insert into vx_artifacts(workspace_id,venture_id,stage,kind,version,body,created_by) values(current_setting('kathavi.ws')::uuid,current_setting('kathavi.v')::uuid,'spark','idea_card',1,'v1.a',auth.uid()) returning id into a;
  begin update vx_artifacts set body='v1.b' where id=a; raise exception 'draft rewritten';
  exception when raise_exception then raise notice 'ok a draft is never rewritten: a change is a new version'; end;
  update vx_artifacts set status='locked' where id=a;
  if (select locked_by from vx_artifacts where id=a) <> auth.uid() then raise exception 'locked_by not set'; end if;
  raise notice 'ok locking records who decided and when';
  update vx_artifacts set status='rejected' where id=a;
  if (select status from vx_artifacts where id=a) <> 'locked' then raise exception 'locked artifact changed'; end if;
  raise notice 'ok a locked artifact cannot be changed';
end $$;
reset role;

-- evidence: people log what they heard; sales and behaviour come only from systems
select set_config('request.jwt.claim.sub','f4000000-0000-0000-0000-0000000000f4',false); set role authenticated;
do $$ declare a uuid; begin
  insert into vx_assumptions(workspace_id,venture_id,category,claim,impact,created_by) values(current_setting('kathavi.ws')::uuid,current_setting('kathavi.v')::uuid,'price','v1.c',5,auth.uid()) returning id into a;
  insert into vx_evidence(workspace_id,venture_id,assumption_id,level,direction,note,source_ref,created_by) values(current_setting('kathavi.ws')::uuid,current_setting('kathavi.v')::uuid,a,'conversation','supports','v1.n','note:asha',auth.uid());
  raise notice 'ok an editor logs a real conversation against an assumption';
  begin insert into vx_evidence(workspace_id,venture_id,assumption_id,level,direction,note,created_by) values(current_setting('kathavi.ws')::uuid,current_setting('kathavi.v')::uuid,a,'sales','supports','v1.n',auth.uid()); raise exception 'typed sales';
  exception when insufficient_privilege then raise notice 'ok nobody can type sales or behaviour into the ledger'; end;
  begin delete from vx_evidence; if (select count(*) from vx_evidence) = 0 then raise exception 'editor deleted evidence'; end if;
    raise notice 'ok only owners and admins can delete evidence'; end;
end $$;
reset role;

-- decisions are history; model-call detail is for managers
select set_config('request.jwt.claim.sub','f1000000-0000-0000-0000-0000000000f1',false); set role authenticated;
do $$ begin
  insert into vx_decisions(workspace_id,venture_id,stage,verdict,body,decided_by) values(current_setting('kathavi.ws')::uuid,current_setting('kathavi.v')::uuid,'spark','accept','v1.d',auth.uid());
  begin update vx_decisions set verdict='reject'; raise exception 'decision edited';
  exception when insufficient_privilege then raise notice 'ok a decision, once logged, cannot be edited'; end;
  begin delete from vx_decisions; raise exception 'decision deleted';
  exception when insufficient_privilege then raise notice 'ok a decision cannot be deleted'; end;
  insert into vx_model_calls(workspace_id,venture_id,task,provider,model,tokens_in,tokens_out,cost_inr,ok,created_by) values(current_setting('kathavi.ws')::uuid,current_setting('kathavi.v')::uuid,'spark_draft','anthropic','claude-sonnet-5-5',2000,800,1.69,true,auth.uid());
end $$;
reset role;
select set_config('request.jwt.claim.sub','f2000000-0000-0000-0000-0000000000f2',false); set role authenticated;
do $$ begin
  if (select count(*) from vx_model_calls) <> 0 then raise exception 'viewer sees model calls'; end if;
  if vx_venture_spend(current_setting('kathavi.v')::uuid) <> 1.69 then raise exception 'spend wrong'; end if;
  raise notice 'ok members see what a venture has spent, not the per-call detail';
end $$;
reset role;

-- interviews: a private link, consent first, answers only through the secret-guarded functions
select set_config('request.jwt.claim.sub','f1000000-0000-0000-0000-0000000000f1',false); set role authenticated;
insert into vx_interviews(workspace_id,venture_id,token,language,guide,label,created_by) values(:'ws',current_setting('kathavi.v')::uuid,'tok_abcdefghijklmnopqrstuvwxyz01','or','v1.g','Teacher, Pune',auth.uid());
do $$ begin
  begin update vx_interviews set token='tok_zzzzzzzzzzzzzzzzzzzzzzzzzzzzzz' where token='tok_abcdefghijklmnopqrstuvwxyz01'; raise exception 'token changed';
  exception when raise_exception or check_violation then raise notice 'ok only an interview''s status can change'; end;
  begin insert into vx_interview_answers(interview_id,workspace_id,question,kind,transcript) select id,workspace_id,0,'text','v1.t' from vx_interviews; raise exception 'member wrote an answer';
  exception when insufficient_privilege then raise notice 'ok answers cannot be written directly, even by the founder'; end;
end $$;
reset role;
set role anon;
do $$ begin
  begin perform vx_interview_answer('tok_abcdefghijklmnopqrstuvwxyz01','wrong',0::smallint,'text','v1.t',null,0); raise exception 'no secret';
  exception when raise_exception then if sqlerrm <> 'forbidden' then raise; end if; raise notice 'ok answering needs the server secret'; end;
  begin perform vx_interview_answer('tok_abcdefghijklmnopqrstuvwxyz01',current_setting('kathavi.secret'),0::smallint,'text','v1.t',null,0); raise exception 'no consent';
  exception when raise_exception then if sqlerrm <> 'no_consent' then raise; end if; raise notice 'ok no answer is kept before the respondent consents'; end;
  if not vx_interview_consent('tok_abcdefghijklmnopqrstuvwxyz01',current_setting('kathavi.secret')) then raise exception 'consent failed'; end if;
  perform vx_interview_answer('tok_abcdefghijklmnopqrstuvwxyz01',current_setting('kathavi.secret'),0::smallint,'voice','v1.t','od-IN',22.5);
  if (vx_interview_open('tok_abcdefghijklmnopqrstuvwxyz01',current_setting('kathavi.secret'))->>'consented')::boolean is not true then raise exception 'open'; end if;
  if vx_interview_open('tok_nope_nope_nope_nope_nope_nope',current_setting('kathavi.secret')) is not null then raise exception 'unknown token opened'; end if;
  raise notice 'ok a respondent consents, answers by voice and the link opens only for its own token';
  begin perform 1 from vx_interview_answers; raise exception 'anon reads answers';
  exception when insufficient_privilege then raise notice 'ok respondents cannot read anyone''s answers'; end;
  if not vx_interview_finish('tok_abcdefghijklmnopqrstuvwxyz01',current_setting('kathavi.secret')) then raise exception 'finish'; end if;
end $$;
reset role;
select set_config('request.jwt.claim.sub','f2000000-0000-0000-0000-0000000000f2',false); set role authenticated;
do $$ begin
  if vx_venture_spend(current_setting('kathavi.v')::uuid) <> 1.69 + 22.5 / 60.0 * 0.5 then raise exception 'spend without voice: %', vx_venture_spend(current_setting('kathavi.v')::uuid); end if;
  raise notice 'ok voice transcription counts toward the venture''s AI spend';
end $$;
reset role;
select set_config('kathavi.interview_ok','yes',false); -- the test itself ages the link
update vx_interviews set expires_at = now() - interval '1 day' where token='tok_abcdefghijklmnopqrstuvwxyz01';
select set_config('kathavi.interview_ok','',false);
set role anon;
do $$ begin
  begin perform vx_interview_answer('tok_abcdefghijklmnopqrstuvwxyz01',current_setting('kathavi.secret'),1::smallint,'text','v1.t',null,0); raise exception 'expired accepted';
  exception when raise_exception then if sqlerrm <> 'interview_closed' then raise; end if; raise notice 'ok an expired link takes no more answers'; end;
end $$;
reset role;

-- Idea Pass: bought, granted by the paid order, attached once
select set_config('request.jwt.claim.sub','f1000000-0000-0000-0000-0000000000f1',false); set role authenticated;
do $$ begin
  begin perform vx_use_pass(current_setting('kathavi.v')::uuid); raise exception 'pass without buying';
  exception when raise_exception then if sqlerrm <> 'no_pass' then raise; end if; raise notice 'ok no Idea Pass without buying one'; end;
  if (vx_create_payment(current_setting('kathavi.ws')::uuid,'razorpay','order_idea_1','idea_pass')->>'amount_minor')::int <> 199900 then raise exception 'price'; end if;
  raise notice 'ok the Idea Pass costs ₹1,999';
end $$;
reset role;
select vx_complete_payment('order_idea_1', :'secret', 199900, '{}'::jsonb);
select set_config('request.jwt.claim.sub','f1000000-0000-0000-0000-0000000000f1',false); set role authenticated;
do $$ declare r jsonb; begin
  if (select count(*) from vx_venture_passes) <> 1 then raise exception 'pass not granted'; end if;
  begin insert into vx_venture_passes(workspace_id) values(current_setting('kathavi.ws')::uuid); raise exception 'pass minted';
  exception when insufficient_privilege then raise notice 'ok a pass comes only from a paid order'; end;
  r := vx_use_pass(current_setting('kathavi.v')::uuid);
  if (r->>'already')::boolean or (select pass_id from vx_ventures where id = current_setting('kathavi.v')::uuid) is null then raise exception 'not attached'; end if;
  if (select expires_at from vx_venture_passes) < now() + interval '44 days' then raise exception 'not 45 days'; end if;
  r := vx_use_pass(current_setting('kathavi.v')::uuid);
  if not (r->>'already')::boolean then raise exception 'attached twice'; end if;
  raise notice 'ok a paid pass attaches to one venture for 45 days, once';
end $$;
reset role;
do $$ begin
  if not exists(select 1 from vx_settings where key='plans' and value->'tiers' ? 'founder') then raise exception 'founder tier'; end if;
  if (select (value->'plan_founder'->>'inr_minor')::int from vx_settings where key='products') <> 249900 then raise exception 'founder price'; end if;
  raise notice 'ok the Founder plan is ₹2,499 a month';
end $$;
