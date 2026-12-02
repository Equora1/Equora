import { describe, expect, it } from "vitest";
import { buildIqCapitalTradePreview, detectIqCapitalReport, type IqCapitalExportTimeZone } from "@/lib/utils/iq-capital-report-preview";
import { parseCsvText } from "@/lib/utils/trade-import";

const tradeHeader = "Account;Provider;Provider Account;Start Balance;Trade Id;Contract;Quantity;Entry Order Id;Entry Date/Time;Entry Price;Exit Order Id;Exit Date/Time;Exit Price;Net PnL;Commissions;Divider";
const fillHeader = "Account;Provider;Provider Account;Start Balance;Fill Id;Order Id;Contract;Date/Time;Quantity;Price;Commissions;Divider;Ip;Source";
const first = [
  "TEST", "Tradovate", "TEST-PROVIDER", "0", "9007199254740993", "MNQZ6", "2", "900901",
  "2026-11-27 08:30:03", "20100,25", "900902", "2026-11-27 08:37:12", "20109,25", "34,40", "-1,60", "1",
];
const report = (rows: string[][], timeZone?: IqCapitalExportTimeZone) =>
  buildIqCapitalTradePreview(parseCsvText([tradeHeader, ...rows.map((row) => row.join(";"))].join("\n")), timeZone);

describe("IQ Capital report preview", () => {
  it("detects header signatures, including a mixed report, and leaves other CSV formats alone", () => {
    expect(detectIqCapitalReport(parseCsvText("\uFEFF" + tradeHeader).headers)).toBe("trades");
    expect(detectIqCapitalReport(parseCsvText(fillHeader).headers)).toBe("fills");
    expect(detectIqCapitalReport(parseCsvText(tradeHeader + ";Fill Id;Order Id").headers)).toBe("mixed");
    expect(detectIqCapitalReport(["symbol", "buyFillId", "sellFillId", "qty", "boughtTimestamp", "soldTimestamp"])).toBeNull();
    expect(detectIqCapitalReport(["symbol", "quantity", "entry date/time", "exit date/time"])).toBeNull();
  });

  it("shows signed quantities as side plus absolute quantity and keeps reported net P&L and fees separate", () => {
    const short = first.with(4, "9007199254740994").with(6, "-3").with(13, "-25,60").with(14, "-2,40");
    const result = report([first, short]);
    expect(result).toMatchObject({ ok: true, multipleAccounts: false, rows: [
      { side: "long", quantity: 2, entryPrice: "20100.25", netPnl: "34.40", commissions: "-1.60", entryUtc: null, issues: [] },
      { side: "short", quantity: 3, exitPrice: "20109.25", netPnl: "-25.60", commissions: "-2.40", issues: [] },
    ] });
    const renderedData = JSON.stringify(result);
    expect(renderedData.includes("TEST-PROVIDER")).toBe(false);
    expect(renderedData.includes("9007199254740993")).toBe(false);
  });

  it("flags repeated trade IDs within one provider account and retains independently numbered partial exits", () => {
    const partial = first.with(4, "9007199254740994").with(10, "900903").with(6, "1");
    const distinctAccount = first.with(2, "SECOND ACCOUNT");
    expect(report([first, partial, distinctAccount, first.with(13, "35,50")])).toMatchObject({
      ok: true, multipleAccounts: true,
      rows: [{ issues: ["duplicate"] }, { issues: [] }, { issues: [] }, { issues: ["duplicate"] }],
    });
  });

  it("retains zero, supports negative prices and marks a missing amount", () => {
    expect(report([first.with(9, "-0,125").with(13, "0,00").with(14, "")])).toMatchObject({
      rows: [{ entryPrice: "-0.125", netPnl: "0.00", commissions: null, issues: ["amounts"] }],
    });
  });

  it.each([[6, "0"], [6, "0,5"], [6, "9007199254740993"], [7, ""], [9, "1.000,23"], [12, "1e3"]])(
    "flags malformed trade values in column %i", (index, value) => {
      expect(report([first.with(index, value)])).toMatchObject({ rows: [{ issues: ["values"] }] });
    },
  );

  it("marks an unsupported provider without using its account as a Tradovate identity", () => {
    const other = first.with(1, "Other");
    expect(report([other, first, other])).toMatchObject({ rows: [{ issues: ["provider"] }, { issues: [] }, { issues: ["provider"] }] });
  });

  it("fails closed on missing or duplicate columns, including case differences", () => {
    const missing = parseCsvText(tradeHeader.replace(";Net PnL", ""));
    const repeated = parseCsvText(tradeHeader + ";net pnl;Quantity");
    expect(detectIqCapitalReport(missing.headers)).toBe("trades");
    expect(buildIqCapitalTradePreview(missing)).toEqual({ ok: false, invalid: ["Net PnL"] });
    expect(buildIqCapitalTradePreview(repeated)).toEqual({ ok: false, invalid: ["Quantity", "Net PnL"] });
  });

  it("keeps valid source timestamps unchanged before the time zone is selected", () => {
    expect(report([first])).toMatchObject({ rows: [{
      entryTime: "2026-11-27 08:30:03", exitTime: "2026-11-27 08:37:12", entryUtc: null, exitUtc: null, issues: [],
    }] });
  });

  it.each([
    ["Europe/Berlin", "2026-11-27T07:30:03.000Z"],
    ["Chicago summer", "2026-07-27T13:30:03.000Z"],
    ["America/Chicago", "2026-11-27T14:30:03.000Z"],
    ["UTC", "2026-11-27T08:30:03.000Z"],
  ] as const)("converts the selected source time zone %s at second precision", (label, expected) => {
    const summer = label === "Chicago summer";
    const row = summer ? first.with(8, "2026-07-27 08:30:03").with(11, "2026-07-27 08:37:12") : first;
    const zone = summer ? "America/Chicago" : label;
    expect(report([row], zone)).toMatchObject({ rows: [{ entryUtc: expected, issues: [] }] });
  });

  it.each([
    ["Europe/Berlin", "2026-03-29 02:30:00", "2026-03-29 03:30:00"],
    ["Europe/Berlin", "2026-10-25 02:30:00", "2026-10-25 03:30:00"],
    ["America/Chicago", "2026-11-01 01:30:00", "2026-11-01 02:30:00"],
    ["America/Chicago", "2026-03-08 02:30:00", "2026-03-08 03:30:00"],
    ["UTC", "2026-02-30 01:30:00", "2026-03-01 03:30:00"],
  ] as const)("keeps nonexistent or ambiguous times unresolved in %s", (zone, entry, exit) => {
    expect(report([first.with(8, entry).with(11, exit)], zone)).toMatchObject({
      rows: [{ entryUtc: null, entryTime: entry, issues: ["times"] }],
    });
  });

  it("supports trades closed within one second and flags a reversed time sequence", () => {
    expect(report([first.with(11, first[8]), first.with(4, "991").with(11, "2026-11-27 08:30:02")], "UTC")).toMatchObject({
      rows: [{ issues: [] }, { issues: ["times"] }],
    });
  });

  it("handles a header-only trade report", () => {
    expect(report([])).toEqual({ ok: true, rows: [], multipleAccounts: false });
  });
});
