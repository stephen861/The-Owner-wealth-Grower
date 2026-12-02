/**
 * Scores one finished screening against Stephen's rules, the same way every time.
 * Port of /mnt/project-files/screening-reviewer/score.py (keep both in step).
 * Only convictions count. Same rules for every applicant; no protected traits, no source of income.
 */
import { SCREENING_RULES, type ScreeningRules } from "./rules";

export type CriminalRecord = {
  offense?: string;
  date?: string; // YYYY-MM-DD
  disposition?: "convicted" | "dismissed" | "pending" | "acquitted" | "unknown" | string;
  violent_injury?: boolean;
  sex_offense?: boolean;
  victim?: "child" | "elderly" | "adult" | "unknown" | string;
};
export type Collection = { creditor?: string; amount?: number; landlord?: boolean; medical?: boolean };
export type Eviction = { date?: string; judgment?: boolean };

/** What the reader pulled from the report. Leave a key out when the report does not cover it. */
export type ScreeningFacts = {
  applicant?: string;
  property?: string;
  report_id?: string;
  identity_verified?: boolean | null;
  sex_offender_registry?: boolean | null;
  criminal_records?: CriminalRecord[];
  evictions?: Eviction[];
  credit_score?: number | null;
  collections?: Collection[];
  gross_monthly_income?: number | null;
  applicant_rent_share?: number | null;
};

export type ScreeningScore = {
  applicant?: string;
  property?: string;
  report?: string;
  score: "Pass" | "Conditional" | "Decline" | "Needs info";
  reason: string;
  decline_hits: string[];
  conditional_hits: string[];
  notes: string[];
  not_in_report: string[];
  rules_version: number;
};

const money = (n: number) => "$" + Math.round(n).toLocaleString("en-US");

function yearsSince(d: string, today: Date): number {
  const [y, m, dd] = d.split("-").map(Number);
  return (today.getTime() - Date.UTC(y, m - 1, dd)) / (365.25 * 86400000);
}

export function scoreScreening(facts: ScreeningFacts, rules: ScreeningRules = SCREENING_RULES, today = new Date()): ScreeningScore {
  const decline: string[] = [], conditional: string[] = [], notes: string[] = [], gaps: string[] = [];

  if (facts.identity_verified === false && rules.declineIfIdentityNotVerified) decline.push("identity not verified");
  else if (facts.identity_verified == null) gaps.push("identity check");

  const lb = rules.violentLookbackYears;
  if (facts.sex_offender_registry === true) decline.push("on a sex offender registry");
  if (!("criminal_records" in facts)) gaps.push("criminal search");
  for (const r of facts.criminal_records ?? []) {
    const disp = r.disposition ?? "unknown";
    const label = `${r.offense ?? "offense"} (${r.date ?? "date unknown"})`;
    if (disp !== "convicted") { notes.push(`${disp} charge, not counted: ${label}`); continue; }
    const victim = r.victim ?? "unknown";
    if (r.sex_offense) decline.push(`sex offense conviction: ${label}`);
    else if (r.violent_injury && (victim === "child" || victim === "elderly"))
      decline.push(`violent crime against ${victim === "child" ? "a child" : "an elderly person"}: ${label}`);
    else if (r.violent_injury) {
      if (r.date && yearsSince(r.date, today) <= lb) decline.push(`violent crime with injury within ${lb} years: ${label}`);
      else conditional.push(`violent conviction older than ${lb} years, your call: ${label}`);
    } else notes.push(`non-violent conviction, not counted: ${label}`);
  }

  const ev = rules.evictionJudgmentYears;
  if (!("evictions" in facts)) gaps.push("eviction search");
  for (const e of facts.evictions ?? []) {
    if (e.judgment && e.date && yearsSince(e.date, today) <= ev) decline.push(`eviction judgment within ${ev} years (${e.date})`);
    else notes.push(`eviction record without a recent judgment (${e.date ?? "date unknown"})`);
  }

  const cols = facts.collections ?? [];
  if (rules.conditionalIfOwesPastLandlord)
    for (const c of cols) if (c.landlord && (c.amount ?? 0) > 0) conditional.push(`owes past landlord ${c.creditor ?? "unnamed"} ${money(c.amount!)}`);
  const cs = facts.credit_score;
  if (cs == null) gaps.push("credit score");
  else if (cs < rules.conditionalIfCreditScoreBelow) conditional.push(`credit score ${cs} (under ${rules.conditionalIfCreditScoreBelow})`);
  if (!("collections" in facts)) gaps.push("credit report");
  const nonmed = cols.filter((c) => !c.medical).reduce((s, c) => s + (c.amount ?? 0), 0);
  const lim = rules.conditionalIfNonMedicalCollectionsOver;
  if (nonmed > lim) conditional.push(`non-medical collections about ${money(nonmed)} (over ${money(lim)})`);
  const inc = facts.gross_monthly_income, share = facts.applicant_rent_share, mult = rules.conditionalIfIncomeBelowRentMultiple;
  if (inc && share) {
    if (inc < mult * share) conditional.push(`income ${money(inc)}/mo is under ${mult}x the ${money(share)} rent share`);
  } else gaps.push("income");

  let score: ScreeningScore["score"], why: string[];
  if (decline.length) [score, why] = ["Decline", decline];
  else if (conditional.length) [score, why] = ["Conditional", conditional];
  else if (gaps.length) [score, why] = ["Needs info", gaps.map((g) => `report has no ${g}`)];
  else [score, why] = ["Pass", ["no rule hit"]];
  let reason = why.join("; ");
  if (gaps.length && score !== "Needs info") reason += `. Not in report: ${gaps.join(", ")}`;

  return {
    applicant: facts.applicant, property: facts.property, report: facts.report_id,
    score, reason, decline_hits: decline, conditional_hits: conditional, notes, not_in_report: gaps,
    rules_version: rules.version,
  };
}
