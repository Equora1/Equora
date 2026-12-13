-- Install after add-iq-capital-file-import-pilot.sql while its gate is closed.
begin;

set local lock_timeout = '3s';
set local statement_timeout = '30s';
set local search_path = '';

select pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('equora_iq_capital_file_import_v1', 0));

do $verify_baseline$
declare
  v_import regprocedure := 'public.equora_import_trades_v2(uuid,uuid,jsonb,jsonb,jsonb)'::regprocedure;
  v_upsert regprocedure := 'public.equora_upsert_import_account_v1(uuid,text,text,text)'::regprocedure;
begin
  perform 1 from public.equora_runtime_capability_gates
  where capability_key = 'journal_iq_capital_file_import_v1'
    and contract_version = 'equora-broker-file-import-capability-v1'
    and not enabled and activated_at is null
  for update;
  if not found then raise exception 'IQ_CAPITAL_PILOT_GATE_MUST_BE_CLOSED'; end if;

  if not exists (
    select 1 from pg_catalog.pg_proc p where p.oid = v_import
      and encode(sha256(convert_to(replace(p.prosrc, E'\r\n', E'\n'), 'UTF8')), 'hex') =
        '5fec32cdfbff8d76f847f633788b520cae54ff108bfc7779cbc59f8ef938f670'
      and p.prosecdef
  ) or not exists (
    select 1 from pg_catalog.pg_proc p where p.oid = v_upsert
      and encode(sha256(convert_to(replace(p.prosrc, E'\r\n', E'\n'), 'UTF8')), 'hex') =
        '078ce8dbf565a157c9543ad2c2124a194440ad38d7db053724cd3de0c9e495ac'
  ) or has_function_privilege('authenticated', v_upsert, 'EXECUTE')
    or has_function_privilege('anon', v_upsert, 'EXECUTE')
    or has_function_privilege('service_role', v_upsert, 'EXECUTE')
  then raise exception 'IQ_CAPITAL_PILOT_BASE_MISMATCH'; end if;
end;
$verify_baseline$;

alter table public.equora_runtime_capability_gates
  add column iq_capital_user_id uuid,
  add column iq_capital_import_account_id uuid,
  add constraint equora_iq_capital_pilot_scope_check check (
    (iq_capital_user_id is null and iq_capital_import_account_id is null)
    or (
      capability_key = 'journal_iq_capital_file_import_v1'
      and contract_version = 'equora-broker-file-import-capability-v1'
      and iq_capital_user_id is not null and iq_capital_import_account_id is not null
    )
  ),
  add constraint equora_iq_capital_pilot_scope_account_fk
    foreign key (iq_capital_user_id, iq_capital_import_account_id)
    references public.journal_import_accounts(user_id, id) on delete set null;

create function public.equora_get_iq_capital_import_target_v1()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $target$
  select jsonb_build_object(
    'id', account.id,
    'displayLabel', account.display_label,
    'accountCurrency', account.account_currency
  )
  from public.equora_runtime_capability_gates gate
  join public.journal_import_accounts account
    on account.user_id = gate.iq_capital_user_id and account.id = gate.iq_capital_import_account_id
  where gate.capability_key = 'journal_iq_capital_file_import_v1'
    and gate.contract_version = 'equora-broker-file-import-capability-v1'
    and gate.enabled and gate.activated_at is not null
    and account.user_id = auth.uid()
    and account.preset_key = 'iq-capital-trades'
$target$;

revoke all on function public.equora_get_iq_capital_import_target_v1()
  from public, anon, authenticated, service_role;
grant execute on function public.equora_get_iq_capital_import_target_v1()
  to authenticated;

do $bind_import$
declare
  v_function regprocedure := 'public.equora_import_trades_v2(uuid,uuid,jsonb,jsonb,jsonb)'::regprocedure;
  v_old_definition text := pg_catalog.pg_get_functiondef(v_function);
  v_new_definition text;
  v_before jsonb;
  v_anchor constant text := $before$      and gate.activated_at is not null
    for share;$before$;
  v_replacement constant text := $after$      and gate.activated_at is not null
      and (
        v_preset_key <> 'iq-capital-trades'
        or (
          gate.iq_capital_user_id = v_user_id
          and gate.iq_capital_import_account_id = p_import_account_id
          and exists (
            select 1 from public.journal_import_accounts account
            where account.user_id = v_user_id
              and account.id = p_import_account_id
              and account.preset_key = 'iq-capital-trades'
              and account.display_label = regexp_replace(btrim(coalesce(p_batch->>'account_label', '')), '\s+', ' ', 'g')
              and account.account_currency = upper(btrim(coalesce(p_batch->>'account_currency', '')))
          )
        )
      )
    for share;$after$;
begin
  if (length(v_old_definition) - length(replace(v_old_definition, v_anchor, ''))) <> length(v_anchor) then
    raise exception 'IQ_CAPITAL_PILOT_IMPORT_ANCHOR_MISMATCH';
  end if;
  select jsonb_build_array(p.proowner, p.proacl, p.prosecdef, p.proconfig)
  into strict v_before from pg_catalog.pg_proc p where p.oid = v_function;
  v_new_definition := replace(v_old_definition, v_anchor, v_replacement);
  execute v_new_definition;
  if pg_catalog.pg_get_functiondef(v_function) is distinct from v_new_definition
    or not exists (
      select 1 from pg_catalog.pg_proc p where p.oid = v_function
        and jsonb_build_array(p.proowner, p.proacl, p.prosecdef, p.proconfig) = v_before
    )
  then raise exception 'IQ_CAPITAL_PILOT_POSTCHECK_FAILED'; end if;
end;
$bind_import$;

commit;
