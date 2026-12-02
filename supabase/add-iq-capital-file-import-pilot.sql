-- Install after the v57.62 file-import migration. The IQ Capital gate starts closed.
begin;

set local lock_timeout = '3s';
set local statement_timeout = '30s';
set local search_path = '';

select pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('equora_iq_capital_file_import_v1', 0));

do $iq_capital_install$
declare
  v_accounts regprocedure := 'public.equora_upsert_import_account_v1(uuid,text,text,text)'::regprocedure;
  v_import regprocedure := 'public.equora_import_trades_v2(uuid,uuid,jsonb,jsonb,jsonb)'::regprocedure;
  v_old_accounts text;
  v_old_import text;
  v_accounts_before jsonb;
  v_import_before jsonb;
  v_sql text;
  v_allowlist constant text := '''binance-futures'', ''bybit-futures'', ''okx-futures'', ''kraken-spot''';
  v_new_allowlist constant text := v_allowlist || ', ''iq-capital-trades''';
begin
  select p.prosrc, jsonb_build_array(p.proowner, p.proacl, p.prosecdef, p.proconfig)
  into strict v_old_accounts, v_accounts_before from pg_catalog.pg_proc p where p.oid = v_accounts;
  select p.prosrc, jsonb_build_array(p.proowner, p.proacl, p.prosecdef, p.proconfig)
  into strict v_old_import, v_import_before from pg_catalog.pg_proc p where p.oid = v_import;

  if encode(sha256(convert_to(replace(v_old_accounts, E'\r\n', E'\n'), 'UTF8')), 'hex')
      <> '1a8cd9940cdfb3ec99975ae8c7a1ab341ad7abcd6476c7b0cbd8e8d73894ef09'
    or encode(sha256(convert_to(replace(v_old_import, E'\r\n', E'\n'), 'UTF8')), 'hex')
      <> '05540b7f63e483378933b0b8638f412557adfcc39cb5979469f11ed27bdbad91'
    or not exists (
      select 1 from public.equora_runtime_capability_gates
      where capability_key = 'journal_file_import_persistence_v2'
        and contract_version = 'equora-broker-file-import-capability-v1'
    )
  then
    raise exception 'IQ_CAPITAL_IMPORT_BASE_MISMATCH';
  end if;

  lock table only public.journal_import_accounts in access exclusive mode;
  if not exists (
    select 1 from pg_catalog.pg_constraint c
    where c.conrelid = 'public.journal_import_accounts'::regclass
      and c.conname = 'journal_import_accounts_preset_key_check'
      and c.contype = 'c' and c.convalidated
      and pg_catalog.pg_get_expr(c.conbin, c.conrelid) =
        '(preset_key = ANY (ARRAY[''generic''::text, ''metatrader4-history''::text, ''ctrader-history''::text, ''mexc-futures''::text, ''mexc-spot''::text, ''binance-futures''::text, ''bybit-futures''::text, ''okx-futures''::text, ''kraken-spot''::text]))'
  ) then
    raise exception 'IQ_CAPITAL_IMPORT_ACCOUNT_CHECK_MISMATCH';
  end if;

  insert into public.equora_runtime_capability_gates (capability_key, contract_version, enabled, activated_at)
  values ('journal_iq_capital_file_import_v1', 'equora-broker-file-import-capability-v1', false, null);

  alter table public.journal_import_accounts
    drop constraint journal_import_accounts_preset_key_check,
    add constraint journal_import_accounts_preset_key_check
    check (preset_key in (
      'generic', 'metatrader4-history', 'ctrader-history', 'mexc-futures', 'mexc-spot',
      'binance-futures', 'bybit-futures', 'okx-futures', 'kraken-spot', 'iq-capital-trades'
    ));

  -- Reuse the installed functions and replace only these fixed fragments.
  -- CREATE OR REPLACE retains the function IDs, ownership and grants.
  v_sql := replace(pg_catalog.pg_get_functiondef(v_accounts), v_allowlist, v_new_allowlist);
  v_sql := replace(v_sql, $from$  if char_length(v_display_label) not between 3 and 60 then$from$, $to$  if v_preset_key = 'iq-capital-trades' then
    perform 1 from public.equora_runtime_capability_gates gate
    where gate.capability_key = 'journal_iq_capital_file_import_v1'
      and gate.contract_version = 'equora-broker-file-import-capability-v1'
      and gate.enabled and gate.activated_at is not null
    for share;
    if not found then raise exception 'IMPORT_PERSISTENCE_DISABLED'; end if;
  end if;
  if char_length(v_display_label) not between 3 and 60 then$to$);
  execute v_sql;

  v_sql := replace(pg_catalog.pg_get_functiondef(v_import), $from$    where gate.capability_key = 'journal_file_import_persistence_v2'$from$, $to$    where gate.capability_key = case v_preset_key
      when 'iq-capital-trades' then 'journal_iq_capital_file_import_v1'
      else 'journal_file_import_persistence_v2'
    end$to$);
  v_sql := replace(v_sql, $from$      when 'metatrader4-history' then 'ticket'$from$, $to$      when 'metatrader4-history' then 'ticket'
      when 'iq-capital-trades' then 'iq_trade_id'$to$);
  v_sql := replace(v_sql, $from$        or v_provider_identity_value in ('-', 'n/a', 'na', 'null', 'undefined')$from$, $to$        or v_provider_identity_value in ('-', 'n/a', 'na', 'null', 'undefined')
        or (v_preset_key = 'iq-capital-trades' and v_provider_identity_value !~ '^[a-f0-9]{64}$')$to$);
  v_sql := replace(v_sql, $from$    -- PostgreSQL numeric accepts NaN and infinities.$from$, $to$    if v_preset_key = 'iq-capital-trades' and (
      v_persisted_trade.completed_at is null
      or v_persisted_trade.completed_at < v_persisted_trade.created_at
      or nullif(v_trade->>'captured_at', '')::timestamptz is distinct from v_persisted_trade.created_at
      or v_persisted_trade.bias is null or v_persisted_trade.bias not in ('long', 'short')
      or v_persisted_trade.position_size is null or v_persisted_trade.position_size <= 0
      or trunc(v_persisted_trade.position_size) <> v_persisted_trade.position_size
      or v_persisted_trade.net_pnl is null or v_persisted_trade.fees is null
      or v_persisted_trade.entry is null or v_persisted_trade.exit is null
      or v_persisted_trade.stop_loss is not null or v_persisted_trade.take_profit is not null
      or v_persisted_trade.r_multiple is not null
      or v_persisted_trade.instrument_type is distinct from 'futures'
      or v_persisted_trade.pnl_mode is distinct from 'manual'
      or v_persisted_trade.capture_status is distinct from 'complete'
      or v_persisted_trade.account_currency is distinct from upper(btrim(p_batch->>'account_currency'))
    ) then raise exception 'INVALID_IQ_CAPITAL_TRADE'; end if;
    -- PostgreSQL numeric accepts NaN and infinities.$to$);
  execute v_sql;

  if not exists (
    select 1 from pg_catalog.pg_proc p where p.oid = v_accounts
      and jsonb_build_array(p.proowner, p.proacl, p.prosecdef, p.proconfig) = v_accounts_before
      and encode(sha256(convert_to(replace(p.prosrc, E'\r\n', E'\n'), 'UTF8')), 'hex') = '078ce8dbf565a157c9543ad2c2124a194440ad38d7db053724cd3de0c9e495ac'
  ) or not exists (
    select 1 from pg_catalog.pg_proc p where p.oid = v_import
      and jsonb_build_array(p.proowner, p.proacl, p.prosecdef, p.proconfig) = v_import_before
      and encode(sha256(convert_to(replace(p.prosrc, E'\r\n', E'\n'), 'UTF8')), 'hex') = '5fec32cdfbff8d76f847f633788b520cae54ff108bfc7779cbc59f8ef938f670'
  ) then
    raise exception 'IQ_CAPITAL_IMPORT_POSTCHECK_FAILED';
  end if;
end;
$iq_capital_install$;

commit;
