import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getIqCapitalImportTarget, importTradeCsvEntries } from "@/app/actions/trade-import";
import { buildIqCapitalTradeDrafts } from "@/lib/utils/iq-capital-report-preview";
import { parseCsvText } from "@/lib/utils/trade-import";

const server = vi.hoisted(() => ({ getUser: vi.fn(), rpc: vi.fn(), hasEnv: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/supabase/server-auth", () => ({
  createSupabaseAuthServerClient: async () => ({ auth: { getUser: server.getUser }, rpc: server.rpc }),
}));
vi.mock("@/lib/supabase/config", () => ({ hasSupabaseClientEnv: server.hasEnv }));
vi.mock("@/lib/server/media-cleanup", () => ({ processMediaCleanupForPaths: vi.fn() }));

const headers = "Provider;Provider Account;Trade Id;Contract;Quantity;Entry Order Id;Entry Date/Time;Entry Price;Exit Order Id;Exit Date/Time;Exit Price;Net PnL;Commissions";
const long = "Tradovate;TEST-PROVIDER;900000000011;MNQZ6;2;900000000021;2026-11-27 08:30:03;20100,25;900000000022;2026-11-27 08:37:12;20109,25;34,40;-1,60";
const short = "Tradovate;TEST-PROVIDER;900000000012;MGCZ6;-1;900000000023;2026-11-27 09:12:21;3950,3;900000000024;2026-11-27 09:16:06;3951,5;-13,40;+0,125";
const file = (...rows: string[]) => parseCsvText([headers, ...rows].join("\n"));
const build = (...rows: string[]) => buildIqCapitalTradeDrafts(file(...rows), "America/Chicago");

describe("IQ Capital file drafts", () => {
  it("retains both instants, the source net result and the signed cost", async () => {
    const drafts = await build(long, short);
    expect(drafts?.rows[0]).toMatchObject({
      rowNumber: 2, direction: "long", positionSize: "2",
      date: "2026-11-27T14:30:03.000Z", closedAt: "2026-11-27T14:37:12.000Z",
      entry: "20100.25", exit: "20109.25", netPnL: "34.40", fees: "1.60",
    });
    expect(drafts?.rows[1]).toMatchObject({ direction: "short", positionSize: "1", netPnL: "-13.40", fees: "-0.125" });
    expect(drafts?.sourceRows).toEqual([
      { rowNumber: 2, selected: true, previewStatus: "importable" },
      { rowNumber: 3, selected: true, previewStatus: "importable" },
    ]);
    expect(JSON.stringify(drafts)).not.toMatch(/TEST-PROVIDER|900000000011/);
  });

  it("keeps the fingerprint across file order and time selection and scopes it to the source account", async () => {
    const initial = (await build(long, short))?.rows[0].sourceIdentity?.value;
    expect(initial).toMatch(/^[0-9a-f]{64}$/);
    expect((await build(short, long))?.rows[1].sourceIdentity?.value).toBe(initial);
    expect((await buildIqCapitalTradeDrafts(file(long), "UTC"))?.rows[0].sourceIdentity?.value).toBe(initial);
    expect((await build(long.replace("TEST-PROVIDER", "TEST-DIFFERENT")))?.rows[0].sourceIdentity?.value).not.toBe(initial);
  });

  it.each([
    ["duplicate account and trade ID", [long, long]],
    ["mixed source accounts", [long, short.replace("TEST-PROVIDER", "TEST-DIFFERENT")]],
    ["ambiguous time at the end of daylight saving", [long.replaceAll("2026-11-27 08:", "2026-11-01 01:")]],
    ["different provider", [long.replace("Tradovate", "OTHER")]],
    ["invalid price", [long.replace("20100,25", "NaN")]],
  ])("rejects %s", async (_description, rows) => {
    expect(await build(...rows)).toBeNull();
  });
});

describe("IQ Capital import server action", () => {
  const batchId = "bcfd068a-4e51-4dfb-841e-93628c195d4d";
  const tradeId = "9d849a98-1191-4593-874d-b238786cc5db";
  const target = { id: "c6882e03-ad09-4a05-81ea-b7713e52694e", displayLabel: "TEST IQ Capital", accountCurrency: "USD" };
  const importResult = { data: { sourceRowCount: 1, importedCount: 1, importedIds: [tradeId] }, error: null };
  const makeInput = async () => ({
    ...(await build(long))!,
    batchId, accountId: target.id, accountLabel: target.displayLabel, accountCurrency: target.accountCurrency, fileName: "TEST.csv",
  });

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("EQUORA_IQ_CAPITAL_FILE_IMPORT", "enabled");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://rrkfdprhqilvicjbgfcn.supabase.co");
    vi.stubEnv("VERCEL_ENV", "production");
    server.hasEnv.mockReturnValue(true);
    server.getUser.mockResolvedValue({ data: { user: { id: "test-user" } }, error: null });
    server.rpc.mockImplementation(async (name: string) => name === "equora_get_iq_capital_import_target_v1"
      ? { data: target, error: null } : importResult);
  });

  afterEach(() => vi.unstubAllEnvs());

  it.each([
    ["EQUORA_IQ_CAPITAL_FILE_IMPORT", undefined],
    ["EQUORA_IQ_CAPITAL_FILE_IMPORT", "1"],
    ["NEXT_PUBLIC_SUPABASE_URL", undefined],
    ["NEXT_PUBLIC_SUPABASE_URL", "https://pgxypexyaepqlfskkscx.supabase.co"],
    ["VERCEL_ENV", undefined],
    ["VERCEL_ENV", "preview"],
    ["VERCEL_ENV", "development"],
  ] as const)("fails closed with %s=%s", async (name, value) => {
    vi.stubEnv(name, value);
    expect(await importTradeCsvEntries(await makeInput())).toMatchObject({ success: false });
    expect(await getIqCapitalImportTarget()).toBeNull();
    expect(server.getUser).not.toHaveBeenCalled();
    expect(server.rpc).not.toHaveBeenCalled();
  });

  it("allows the stage pilot only with the staging project and preview environment", async () => {
    vi.stubEnv("VERCEL_ENV", "preview");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://pgxypexyaepqlfskkscx.supabase.co/");
    expect(await getIqCapitalImportTarget()).toEqual(target);
    expect(await importTradeCsvEntries(await makeInput())).toMatchObject({ success: true });
  });

  it("fails closed when Supabase auth is not configured", async () => {
    server.hasEnv.mockReturnValue(false);
    expect(await importTradeCsvEntries(await makeInput())).toMatchObject({ success: false, mode: "demo" });
    expect(server.getUser).not.toHaveBeenCalled();
    expect(server.rpc).not.toHaveBeenCalled();
  });

  it.each([false, true])("keeps ordinary and mixed imports closed (mixed: %s)", async (mixed) => {
    const drafts = (await build(...(mixed ? [long, short] : [long])))!;
    drafts.rows[0].importPreset = "generic";
    expect(await importTradeCsvEntries({ ...await makeInput(), ...drafts })).toMatchObject({ success: false });
    expect(server.getUser).not.toHaveBeenCalled();
    expect(server.rpc).not.toHaveBeenCalled();
  });

  it("sends a single atomic request with manual net P&L and explicit currency", async () => {
    expect(await importTradeCsvEntries({ ...await makeInput(), iqExportTimeZone: "America/Chicago" }))
      .toMatchObject({ success: true, importedCount: 1 });
    expect(server.rpc).toHaveBeenCalledTimes(2);
    expect(server.rpc).toHaveBeenNthCalledWith(1, "equora_get_iq_capital_import_target_v1");
    expect(server.rpc).toHaveBeenNthCalledWith(2, "equora_import_trades_v2", expect.objectContaining({
      p_batch_id: batchId,
      p_batch: expect.objectContaining({ preset_key: "iq-capital-trades", account_currency: "USD", iq_export_timezone: "America/Chicago" }),
      p_import_account_id: target.id,
      p_trades: [expect.objectContaining({
        trade: expect.objectContaining({
          pnl_mode: "manual", net_pnl: "34.40", fees: "1.60",
          created_at: "2026-11-27T14:30:03.000Z", completed_at: "2026-11-27T14:37:12.000Z",
          account_currency: "USD", stop_loss: null, take_profit: null, r_multiple: null,
        }),
        source_keys: [{ kind: "provider_identity_v1", identityKind: "iq_trade_id", identityValue: expect.stringMatching(/^[0-9a-f]{64}$/) }],
      })],
    }));
    expect(JSON.stringify(server.rpc.mock.calls)).not.toMatch(/TEST-PROVIDER|900000000011/);
  });

  it("rejects an unsupported export time zone before the database call", async () => {
    const invalid = "CST" as "America/Chicago";
    expect(await importTradeCsvEntries({ ...await makeInput(), iqExportTimeZone: invalid })).toMatchObject({ success: false });
    expect(server.rpc).not.toHaveBeenCalled();
  });

  it("returns only recognized account metadata and omits an invalid legacy period", async () => {
    const importedAt = "2026-12-01T22:00:00+00:00";
    const period = { start: "2026-11-27", end: "2026-11-28", timeZone: "America/Chicago" };
    server.rpc.mockResolvedValueOnce({ data: {
      ...target, exportTimeZone: "America/Chicago", lastImport: { importedAt, period },
    } });
    expect(await getIqCapitalImportTarget()).toEqual({
      ...target, exportTimeZone: "America/Chicago", lastImport: { importedAt, period },
    });
    server.rpc.mockResolvedValueOnce({ data: {
      ...target, exportTimeZone: "CST", lastImport: { importedAt, period: { ...period, end: "2026-11-31" } },
    } });
    expect(await getIqCapitalImportTarget()).toEqual({ ...target, lastImport: { importedAt, period: null } });
  });

  it.each([
    { accountId: "4413e23f-2790-4c62-9db6-8c9229a8f411" },
    { accountLabel: "Another account" },
    { accountCurrency: "EUR" },
  ])("rejects a modified target at the server: %o", async (changes) => {
    expect(await importTradeCsvEntries({ ...await makeInput(), ...changes })).toMatchObject({
      success: false, code: "IMPORT_PERSISTENCE_DISABLED",
    });
    expect(server.rpc).toHaveBeenCalledExactlyOnceWith("equora_get_iq_capital_import_target_v1");
  });

  it("rejects requests with no existing destination identifier", async () => {
    expect(await importTradeCsvEntries({ ...await makeInput(), accountId: null })).toMatchObject({ success: false });
    expect(server.rpc).not.toHaveBeenCalled();
  });

  it("fails closed when the database denies the target or the scope migration has not run", async () => {
    server.rpc.mockResolvedValue({ data: null, error: { code: "PGRST202" } });
    expect(await getIqCapitalImportTarget()).toBeNull();
    expect(await importTradeCsvEntries(await makeInput())).toMatchObject({ success: false, code: "IMPORT_PERSISTENCE_DISABLED" });
    expect(server.rpc.mock.calls.every(([name]) => name === "equora_get_iq_capital_import_target_v1")).toBe(true);
  });

  it("rejects an incomplete or tampered IQ draft before contacting the database", async () => {
    const input = await makeInput();
    input.rows[0].closedAt = undefined;
    expect(await importTradeCsvEntries(input)).toMatchObject({ success: false });
    expect(server.rpc).not.toHaveBeenCalled();
    expect(server.getUser).not.toHaveBeenCalled();
  });

  it("reports a closed database switch without claiming a save", async () => {
    server.rpc
      .mockResolvedValueOnce({ data: target, error: null })
      .mockResolvedValueOnce({ data: null, error: { message: "IMPORT_PERSISTENCE_DISABLED" } });
    expect(await importTradeCsvEntries(await makeInput())).toMatchObject({ success: false, code: "IMPORT_PERSISTENCE_DISABLED" });
  });
});
