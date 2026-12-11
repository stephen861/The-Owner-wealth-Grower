// Mock tests for scoring from the full AmRent report. Every applicant, creditor and offense here is made up.
// No network: Rent Manager, the report download and the report reader are all stand-ins.
import { test } from "node:test";
import assert from "node:assert/strict";
import { scoreOne, htmlToText, type FullDeps } from "../src/lib/leasing/screening/full";
import type { ScreeningFacts } from "../src/lib/leasing/screening/score";
import type { RmResults } from "../src/lib/leasing/screening/rm-results";

const T = new Date("2026-12-10T12:00:00Z");
const accept = { applicantType: "Applicant", code: "Accept", text: "ACCEPT", annualIncome: 60000 };
const rmClean: RmResults = { decisions: [accept], creditScores: [680], rent: 1500 };
const clean: ScreeningFacts = { identity_verified: true, sex_offender_registry: false, criminal_records: [], evictions: [], collections: [], credit_score: 680 };
const pdf = { id: 0, kind: "pdf" as const, bytes: Buffer.from("%PDF-1.7 fictional"), contentType: "application/pdf" };

function deps(facts: Partial<ScreeningFacts>, rm: RmResults = rmClean, over: Partial<FullDeps> = {}): FullDeps {
  return {
    readResults: async () => ({ status: 200, results: rm }),
    downloadReport: async (id) => ({ ...pdf, id }),
    extractFacts: async () => ({ ...clean, ...facts }),
    ...over,
  };
}
const run = (facts: Partial<ScreeningFacts>, rm?: RmResults, over?: Partial<FullDeps>) =>
  scoreOne({ id: 901, applicant: "Test Applicant", rent: 1500 }, deps(facts, rm, over), { full: true, today: T });

const conv = (offense: string, date: string, x: object = {}) => ({ offense, date, disposition: "convicted", ...x });

const cases: [string, Partial<ScreeningFacts>, string, RegExp?][] = [
  ["clean report", {}, "Pass", /no rule hit/],
  ["violent with injury 2021 (inside 7 years)", { criminal_records: [conv("felonious assault", "2021-06-01", { violent_injury: true, victim: "adult" })] }, "Decline", /within 7 years/],
  ["violent with injury 2016 (outside 7 years)", { criminal_records: [conv("assault", "2016-03-01", { violent_injury: true, victim: "adult" })] }, "Conditional", /older than 7 years, your call/],
  ["rape, 1998", { criminal_records: [conv("rape", "1998-01-01", { sex_offense: true })] }, "Decline", /sex offense/],
  ["assault on a child, 2002", { criminal_records: [conv("child endangering", "2002-01-01", { violent_injury: true, victim: "child" })] }, "Decline", /against a child/],
  ["assault on an elderly person, 2005", { criminal_records: [conv("assault", "2005-01-01", { violent_injury: true, victim: "elderly" })] }, "Decline", /elderly/],
  ["sex offender registry", { sex_offender_registry: true }, "Decline", /registry/],
  ["dismissed assault charge", { criminal_records: [{ offense: "assault", date: "2025-01-01", disposition: "dismissed", violent_injury: true }] }, "Pass"],
  ["non-violent theft 2024", { criminal_records: [conv("petty theft", "2024-01-01")] }, "Pass"],
  ["medical collections $9,000", { collections: [{ creditor: "Example General Hospital", amount: 9000, medical: true }] }, "Pass"],
  ["owes a past landlord $300", { collections: [{ creditor: "Maple Court Apartments", amount: 300, landlord: true }] }, "Conditional", /owes past landlord Maple Court Apartments \$300/],
  ["non-medical collections $4,200", { collections: [{ creditor: "card", amount: 2500 }, { creditor: "phone", amount: 1700 }] }, "Conditional", /\$4,200/],
  ["eviction judgment 2025", { evictions: [{ judgment: true, date: "2025-04-01" }] }, "Decline", /eviction judgment/],
];
for (const [name, facts, want, why] of cases)
  test(`full report, ${name} -> ${want}`, async () => {
    const r = (await run(facts))!;
    assert.equal(r.score, want, r.reason);
    if (why) assert.match(r.reason, why);
  });

test("Rent Manager fills income and credit score when the report lacks them", async () => {
  const r = (await run({ credit_score: null }, { decisions: [{ ...accept, annualIncome: 36000 }], creditScores: [520], rent: 1500 }))!;
  assert.equal(r.score, "Conditional");
  assert.match(r.reason, /credit score 520/);
  assert.match(r.reason, /income \$3,000\/mo is under 2.5x the \$1,500 rent share/);
});

test("AmRent's registry flag still declines even if the report reader misses it", async () => {
  const r = (await run({}, { ...rmClean, decisions: [{ ...accept, code: "Decline", text: "SEX OFFENDER REGISTRY MATCH" }] }))!;
  assert.equal(r.score, "Decline");
});

test("download fails: falls back to Rent Manager fields, criminal flag stays Conditional, never Decline", async () => {
  const rm = { ...rmClean, decisions: [{ ...accept, code: "Warning", text: "CRIMINAL RECORD FOUND" }] };
  const r = (await run({}, rm, { downloadReport: async () => null }))!;
  assert.equal(r.score, "Conditional");
  assert.match(r.reason, /Full report not read: download failed/);
});

test("report can't be read: falls back, never Decline", async () => {
  const r = (await run({}, rmClean, { extractFacts: async () => { throw new Error("unreadable"); } }))!;
  assert.equal(r.score, "Pass");
  assert.match(r.reason, /Full report not read: could not read it/);
});

test("HTML report (Cross Check / RPC) is turned into text for the reader", async () => {
  let seen = "";
  const html = Buffer.from("<html><style>x{}</style><body><h2>Criminal</h2><table><tr><td>Assault&nbsp;&amp; battery</td><td>2021</td></tr></table></body></html>");
  await run({}, rmClean, { downloadReport: async (id) => ({ id, kind: "html", bytes: html, contentType: "text/html" }), extractFacts: async (i) => { seen = i.text ?? ""; return clean; } });
  assert.match(seen, /Criminal\n.*Assault & battery 2021/s);
  assert.ok(!/style|<td>/.test(seen));
  assert.equal(htmlToText("<p>a</p><p>b</p>"), "a\nb");
});

test("PDF goes to the reader as a PDF, not text", async () => {
  let gotPdf = false;
  await run({}, rmClean, { extractFacts: async (i) => { gotPdf = !!i.pdfBase64 && !i.text; return clean; } });
  assert.ok(gotPdf);
});

test("not finished in AmRent yet: no score", async () => {
  assert.equal(await scoreOne({ id: 902, applicant: null, rent: null }, deps({}, rmClean, { readResults: async () => ({ status: 200, results: null }) }), { full: true }), null);
});

test("switch off (the live default): score stays exactly what the reviewer sends today", async () => {
  let downloaded = false;
  const r = (await scoreOne({ id: 903, applicant: "Test Applicant", rent: 1500 }, deps({}, rmClean, { downloadReport: async () => { downloaded = true; return null; } }), { full: false }))!;
  assert.equal(downloaded, false);
  assert.match(r.reason, /Not checked automatically: criminal details, collection amounts/);
});
