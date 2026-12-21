begin;
set local lock_timeout = '3s';
set local statement_timeout = '30s';

alter table public.trade_import_batches
  add column iq_export_timezone text,
  add constraint trade_import_batches_iq_export_timezone_check
    check (
      iq_export_timezone is null or (
        preset_key is not distinct from 'iq-capital-trades'
        and iq_export_timezone in ('Europe/Berlin', 'Europe/London', 'America/Chicago', 'America/New_York', 'UTC')
      )
    );

-- Keep the existing import and its account gate. Persist the optional setting in the same transaction.
do $bind_import$
declare
  v_function regprocedure := 'public.equora_import_trades_v2(uuid,uuid,jsonb,jsonb,jsonb)'::regprocedure;
  v_definition text := replace(pg_catalog.pg_get_functiondef(v_function), E'\r\n', E'\n');
  v_expected_hash constant text := 'c32356aef51acca3374f994318edfb67934d5d32af1687d494e16f0b27ee69f5';
  -- The browser editor can submit the dollar-quoted SQL fragments with CRLF.
  v_anchor constant text := replace($before$    warnings, status, reverted_at
  ) values ($before$, E'\r\n', E'\n');
  v_value_anchor constant text := replace($before$    'processing', null
  );$before$, E'\r\n', E'\n');
  v_before jsonb;
begin
  select jsonb_build_array(p.proowner, p.proacl, p.prosecdef, p.proconfig)
  into strict v_before from pg_catalog.pg_proc p where p.oid = v_function
    and encode(sha256(convert_to(replace(p.prosrc, E'\r\n', E'\n'), 'UTF8')), 'hex') = v_expected_hash;
  if (length(v_definition) - length(replace(v_definition, v_anchor, ''))) <> length(v_anchor)
    or (length(v_definition) - length(replace(v_definition, v_value_anchor, ''))) <> length(v_value_anchor)
  then raise exception 'IQ_CAPITAL_HISTORY_IMPORT_ANCHOR_MISMATCH'; end if;

  v_definition := replace(v_definition, v_anchor, replace($after$    warnings, status, reverted_at, iq_export_timezone
  ) values ($after$, E'\r\n', E'\n'));
  v_definition := replace(v_definition, v_value_anchor, replace($after$    'processing', null,
    case when v_preset_key = 'iq-capital-trades' then p_batch->>'iq_export_timezone' end
  );$after$, E'\r\n', E'\n'));
  execute v_definition;

  if pg_catalog.pg_get_functiondef(v_function) is distinct from v_definition
    or not exists (
      select 1 from pg_catalog.pg_proc p where p.oid = v_function
        and jsonb_build_array(p.proowner, p.proacl, p.prosecdef, p.proconfig) = v_before
    )
  then raise exception 'IQ_CAPITAL_HISTORY_IMPORT_POSTCHECK_FAILED'; end if;
end;
$bind_import$;

create or replace function public.equora_get_iq_capital_import_target_v1()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $target$
  select jsonb_build_object(
    'id', account.id,
    'displayLabel', account.display_label,
    'accountCurrency', account.account_currency,
    'exportTimeZone', preference.iq_export_timezone,
    'lastImport', case when last_batch.id is not null then jsonb_build_object(
      'importedAt', last_batch.created_at,
      'period', case when period.start_at is not null and period.end_at is not null then jsonb_build_object(
        'start', (period.start_at at time zone last_batch.period_timezone)::date,
        'end', (period.end_at at time zone last_batch.period_timezone)::date,
        'timeZone', last_batch.period_timezone
      ) end
    ) end
  )
  from public.equora_runtime_capability_gates gate
  join public.journal_import_accounts account
    on account.user_id = gate.iq_capital_user_id and account.id = gate.iq_capital_import_account_id
  left join lateral (
    select batch.iq_export_timezone
    from public.trade_import_batches batch
    where batch.user_id = account.user_id and batch.import_account_id = account.id
      and batch.preset_key = 'iq-capital-trades'
      and batch.status in ('active', 'reverted') and batch.imported_count > 0
      and batch.iq_export_timezone is not null
    order by batch.created_at desc, batch.id desc
    limit 1
  ) preference on true
  left join lateral (
    select batch.id, batch.created_at, coalesce(batch.iq_export_timezone, 'Europe/Berlin') as period_timezone
    from public.trade_import_batches batch
    where batch.user_id = account.user_id and batch.import_account_id = account.id
      and batch.preset_key = 'iq-capital-trades'
      and batch.status = 'active' and batch.imported_count > 0
    order by batch.created_at desc, batch.id desc
    limit 1
  ) last_batch on true
  left join lateral (
    select
      min((source.trade_snapshot->>'created_at')::timestamptz) as start_at,
      max((source.trade_snapshot->>'completed_at')::timestamptz) as end_at
    from public.trade_import_source_keys source
    where source.batch_id = last_batch.id and source.user_id = account.user_id
      and source.import_account_id = account.id and source.status = 'active'
  ) period on true
  where gate.capability_key = 'journal_iq_capital_file_import_v1'
    and gate.contract_version = 'equora-broker-file-import-capability-v1'
    and gate.enabled and gate.activated_at is not null
    and account.user_id = auth.uid()
    and account.preset_key = 'iq-capital-trades'
$target$;

commit;
