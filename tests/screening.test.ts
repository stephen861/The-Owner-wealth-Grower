import { test } from "node:test";
import assert from "node:assert/strict";
import { scoreScreening, type ScreeningFacts } from "../src/lib/leasing/screening/score";
import { toFacts } from "../src/lib/leasing/screening/extract";

const T = new Date("2026-12-02T12:00:00Z");
const base: ScreeningFacts = { identity_verified: true, sex_offender_registry: false, criminal_records: [], evictions: [], collections: [], credit_score: 650, gross_monthly_income: 5000, applicant_rent_share: 1600 };
const run = (over: Partial<ScreeningFacts>) => scoreScreening({ ...base, ...over }, undefined, T);

const cases: [string, Partial<ScreeningFacts>, string][] = [
  ["clean", {}, "Pass"],
  ["registry", { sex_offender_registry: true }, "Decline"],
  ["assault 2022", { criminal_records: [{ offense: "felonious assault", date: "2022-05-01", disposition: "convicted", violent_injury: true, victim: "adult" }] }, "Decline"],
  ["assault 2012", { criminal_records: [{ offense: "assault", date: "2012-05-01", disposition: "convicted", violent_injury: true, victim: "adult" }] }, "Conditional"],
  ["assault on child 1999", { criminal_records: [{ offense: "child endangering w/ injury", date: "1999-01-01", disposition: "convicted", violent_injury: true, victim: "child" }] }, "Decline"],
  ["sex offense any time", { criminal_records: [{ offense: "rape", date: "1995-01-01", disposition: "convicted", sex_offense: true }] }, "Decline"],
  ["arrest only", { criminal_records: [{ offense: "assault", date: "2025-01-01", disposition: "dismissed", violent_injury: true }] }, "Pass"],
  ["theft 2024", { criminal_records: [{ offense: "petty theft", date: "2024-01-01", disposition: "convicted" }] }, "Pass"],
  ["eviction 2025", { evictions: [{ judgment: true, date: "2025-03-01" }] }, "Decline"],
  ["medical 9000", { collections: [{ creditor: "hospital", amount: 9000, medical: true }] }, "Pass"],
  ["landlord 300", { collections: [{ creditor: "ABC Rentals", amount: 300, landlord: true }] }, "Conditional"],
  ["score 540", { credit_score: 540 }, "Conditional"],
  ["income 3500", { gross_monthly_income: 3500 }, "Conditional"],
  ["ID fail", { identity_verified: false }, "Decline"],
  ["no income", { gross_monthly_income: null }, "Needs info"],
];
for (const [name, over, want] of cases) test(`${name} -> ${want}`, () => assert.equal(run(over).score, want));

test("Chelene Hurst report (RM screening 271) scores Conditional, same reason as the Python scorer", () => {
  const facts: ScreeningFacts = {
    applicant: "Chelene Hurst", property: "604 Racine Ave", report_id: "271",
    identity_verified: true, sex_offender_registry: false, criminal_records: [], credit_score: 530,
    collections: [
      { creditor: "Holton Wise Property Group (via Aldous)", amount: 4828, landlord: true, medical: false },
      { creditor: "credit card charge-off", amount: 582 }, { creditor: "insurance collection", amount: 312 },
      { creditor: "bank card collection", amount: 272 }, { creditor: "electric utility collection", amount: 258 },
      { creditor: "insurance collection", amount: 229 }, { creditor: "installment charge-off", amount: 0 },
    ],
    applicant_rent_share: 1600,
  };
  const r = scoreScreening(facts, undefined, T);
  assert.equal(r.score, "Conditional");
  assert.equal(r.reason, "owes past landlord Holton Wise Property Group (via Aldous) $4,828; credit score 530 (under 550); non-medical collections about $6,481 (over $3,000). Not in report: eviction search, income");
});

test("a search the report did not run shows as not in report", () => {
  const f = toFacts({ identity_verified: true, sex_offender_registry: false, criminal_search_done: true, criminal_records: [], eviction_search_done: false, credit_score: 700, credit_report_done: true, collections: [] }, {});
  assert.ok(!("evictions" in f));
  assert.deepEqual(scoreScreening({ ...f, gross_monthly_income: 6000, applicant_rent_share: 1500 }, undefined, T).not_in_report, ["eviction search"]);
});

import { toRmScreening } from "../src/lib/leasing/screening/reader";
import { ownerText, fyiText } from "../src/lib/leasing/screening/tick";

test("reads a Rent Manager screening record", () => {
  const s = toRmScreening({ ScreeningID: 271, Regarding: "Chelene Hurst", ScreeningReport: [{ ScreeningReportKey: "abc" }] });
  assert.equal(s.id, 271);
  assert.equal(s.applicant, "Chelene Hurst");
  assert.equal(s.reportKey, "abc");
});

test("the text to Stephen names the score and says nothing went to the applicant", () => {
  const r = scoreScreening({ ...base, applicant: "Pat Doe", property: "604 Racine Ave", credit_score: 520 }, undefined, T);
  assert.equal(ownerText(300, r), "FGW screening #300: Pat Doe at 604 Racine Ave scores Conditional. credit score 520 (under 550). Your call; nothing was sent to the applicant.");
  assert.equal(fyiText(300, r), "FYI, FGW screening #300: Pat Doe at 604 Racine Ave scores Conditional. credit score 520 (under 550). Stephen decides; nothing was sent to the applicant.");
});

import { scoreRmResults, toDecision } from "../src/lib/leasing/screening/rm-results";

test("Rent Manager results: landlord debt and low score are Conditional", () => {
  const r = scoreRmResults({ decisions: [{ applicantType: "Applicant", code: "Warning", text: "WARNING - RENTAL DEBT ON FILE.", annualIncome: null }], creditScores: [530], rent: 1700 });
  assert.equal(r.score, "Conditional");
  assert.equal(r.reason, 'owes a past landlord (AmRent: "WARNING - RENTAL DEBT ON FILE"); credit score 530 (under 550). Not checked automatically: income, criminal details, collection amounts');
});

test("Rent Manager results: clean applicant passes, criminal flag never auto-declines, registry declines", () => {
  const clean = { applicantType: "Applicant", code: "Accept", text: "ACCEPT", annualIncome: 60000 };
  assert.equal(scoreRmResults({ decisions: [clean], creditScores: [680], rent: 1500 }).score, "Pass");
  assert.equal(scoreRmResults({ decisions: [{ ...clean, code: "Warning", text: "CRIMINAL RECORD FOUND" }], creditScores: [680], rent: 1500 }).score, "Conditional");
  assert.equal(scoreRmResults({ decisions: [{ ...clean, code: "Decline", text: "SEX OFFENDER REGISTRY MATCH" }], creditScores: [680], rent: 1500 }).score, "Decline");
  assert.match(scoreRmResults({ decisions: [{ ...clean, annualIncome: 30000 }], creditScores: [680], rent: 1500 }).reason, /income about \$2,500\/mo, under 2.5x the \$1,500 rent/);
});

test("toDecision keeps only decision and income, never SSN or birth date", () => {
  const d = toDecision({ ApplicantType: "Applicant", DecisionCode: "Warning", DecisionText: "X", AnnualIncome: 1, SocialSecurityNumber: "000-00-0000", BirthDate: "2000-01-01", Street: "1 Main" });
  assert.deepEqual(Object.keys(d).sort(), ["annualIncome", "applicantType", "code", "text"]);
});
