/**
 * Reads a finished screening's results from Rent Manager's own fields and scores them.
 *
 * Why not the report file: checked on Ava's server Dec 2 2026, the report Rent Manager stores (.scn) is
 * encrypted, and the web app's decrypting download isn't open to API logins. What the API does give:
 *   ScreeningDetails   one row per person: AmRent's DecisionCode / DecisionText, AnnualIncome
 *                      (the row also holds SSN and birth date: read here only to throw away, never kept or logged)
 *   ScreeningResponses the credit score (Score)
 *   Screenings         RentAmount
 * Criminal details and collection amounts are only in the encrypted report, so a criminal flag from AmRent
 * becomes Conditional with "check it against your rules": the reviewer never declines on what it can't see.
 * Read-only: never orders, reruns or changes a screening.
 */
import { rm } from "../rentmanager";
import { SCREENING_RULES, type ScreeningRules } from "./rules";
import type { ScreeningScore } from "./score";

export type RmDecision = { applicantType: string | null; code: string | null; text: string | null; annualIncome: number | null };
export type RmResults = { decisions: RmDecision[]; creditScores: number[]; rent: number | null };

const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : null);

/** Keep only these four fields; everything else on a details row (SSN, birth date, address) is dropped here. */
export function toDecision(r: Record<string, unknown>): RmDecision {
  return { applicantType: str(r.ApplicantType), code: str(r.DecisionCode), text: str(r.DecisionText), annualIncome: num(r.AnnualIncome) };
}

/** Results for one screening, or null when Rent Manager has no decision yet (not finished). */
export async function readResults(id: number, rent: number | null): Promise<{ status: number; results: RmResults | null }> {
  const d = await rm(`/ScreeningDetails?filters=ScreeningID,eq,${id}`);
  if (d.status >= 300) return { status: d.status, results: null };
  const rows = Array.isArray(d.data) ? (d.data as Record<string, unknown>[]) : [];
  const decisions = rows.map(toDecision);
  if (!decisions.some((x) => x.code || x.text)) return { status: d.status, results: null };
  const s = await rm(`/ScreeningResponses?filters=ScreeningID,eq,${id}`);
  const resp = Array.isArray(s.data) ? (s.data as Record<string, unknown>[]) : [];
  const creditScores = resp.map((r) => num(r.Score)).filter((n): n is number => n != null);
  return { status: d.status, results: { decisions, creditScores, rent } };
}

const REGISTRY = /sex offender|registry|predator/i;
const CRIMINAL = /criminal|offen[cs]e|felony|misdemeanor|conviction|arrest/i;
const LANDLORD = /rental debt|landlord|eviction|rental history/i;
const IDENTITY = /identity|ssn mismatch|fraud|deceased/i;
const CLEAN = /^(accept|approved?|pass)\b/i;

export function scoreRmResults(r: RmResults, meta: { applicant?: string | null; id?: number } = {}, rules: ScreeningRules = SCREENING_RULES): ScreeningScore {
  const decline: string[] = [], conditional: string[] = [], gaps: string[] = [];
  for (const d of r.decisions) {
    const t = `${d.code ?? ""} ${d.text ?? ""}`.trim();
    const label = (d.text ?? d.code ?? "").replace(/\.+$/, "");
    let known = false;
    if (REGISTRY.test(t)) { decline.push(`AmRent flags the sex offender registry ("${label}")`); known = true; }
    else if (CRIMINAL.test(t)) { conditional.push(`AmRent flags a criminal record ("${label}"), open the report to check it against your violent-crime rule`); known = true; }
    if (LANDLORD.test(t) && rules.conditionalIfOwesPastLandlord) { conditional.push(`owes a past landlord (AmRent: "${label}")`); known = true; }
    if (IDENTITY.test(t) && rules.declineIfIdentityNotVerified) { decline.push(`identity problem ("${label}")`); known = true; }
    if (!known && t && !CLEAN.test(d.code ?? "") && !CLEAN.test(d.text ?? "")) conditional.push(`AmRent says "${label}"`);
  }
  if (r.creditScores.length) {
    const low = Math.min(...r.creditScores);
    if (low < rules.conditionalIfCreditScoreBelow) conditional.push(`credit score ${low} (under ${rules.conditionalIfCreditScoreBelow})`);
  } else gaps.push("credit score");
  const income = r.decisions.reduce((sum, d) => sum + (d.annualIncome ?? 0), 0) / 12;
  if (income > 0 && r.rent) {
    const need = r.rent * rules.conditionalIfIncomeBelowRentMultiple;
    if (income < need)
      conditional.push(`income about $${Math.round(income).toLocaleString("en-US")}/mo, under ${rules.conditionalIfIncomeBelowRentMultiple}x the $${Math.round(r.rent).toLocaleString("en-US")} rent`);
  } else gaps.push("income");
  gaps.push("criminal details", "collection amounts");

  const dec = [...new Set(decline)], con = [...new Set(conditional)];
  const score: ScreeningScore["score"] = dec.length ? "Decline" : con.length ? "Conditional" : "Pass";
  const hits = dec.length ? dec : con;
  const reason = (hits.length ? hits.join("; ") : "AmRent clean, credit score OK") + `. Not checked automatically: ${gaps.join(", ")}`;
  return {
    applicant: meta.applicant ?? undefined,
    report: meta.id != null ? String(meta.id) : undefined,
    score, reason,
    decline_hits: dec, conditional_hits: con, notes: [], not_in_report: gaps,
    rules_version: rules.version,
  };
}
