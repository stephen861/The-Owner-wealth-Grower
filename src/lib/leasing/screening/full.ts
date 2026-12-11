/**
 * Scores one finished screening from the full AmRent report when SCREENING_FULL_REPORT="on".
 *
 *   1. Rent Manager's result fields (readResults): the "finished?" check, AmRent's decision text,
 *      income and credit score. Unchanged from the live reviewer.
 *   2. The full report (downloadReport, per Rent Manager API Support, ticket 2756627, Dec 7 2026).
 *   3. Claude reads the report into facts (extractFacts); scoreScreening applies Stephen's rules:
 *      violent crime with injury within 7 years, sex offenses, crimes against kids or the elderly,
 *      the sex offender registry: Decline. Older violent crime and any past-landlord debt: Conditional.
 *      Medical collections ignored.
 *
 * Fails safe: if the report can't be downloaded or read, the score falls back to the Rent Manager
 * fields (a criminal flag stays Conditional, never Decline). Off by default: the live reviewer keeps its
 * current behaviour until Stephen says to switch it on. Still only a recommendation; Stephen decides.
 * The report and its facts stay in memory; only the score and reason leave this file.
 */
import { downloadReport, type ScreeningReportFile } from "./report";
import { extractFacts, type ReportInput } from "./extract";
import { readResults, scoreRmResults, type RmResults } from "./rm-results";
import { scoreScreening, type ScreeningFacts, type ScreeningScore } from "./score";

export const fullReportOn = () => process.env.SCREENING_FULL_REPORT === "on";

export type FullDeps = {
  readResults: (id: number, rent: number | null) => Promise<{ status: number; results: RmResults | null }>;
  downloadReport: (id: number) => Promise<ScreeningReportFile | null>;
  extractFacts: (report: ReportInput, meta: { applicant?: string; report_id?: string }) => Promise<ScreeningFacts>;
};
const liveDeps: FullDeps = { readResults, downloadReport, extractFacts };

/** Plain text from an HTML report (Cross Check / RPC screenings come back as HTML). */
export function htmlToText(html: string): string {
  return html
    .replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, " ")
    .replace(/<br\s*\/?>|<\/(p|div|tr|li|h\d)>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"')
    .replace(/[ \t]+/g, " ").replace(/ *\n[\s]*/g, "\n").trim();
}

/** Full-report score, with Rent Manager's own fields filling gaps and its registry/identity flags kept. */
export function combine(facts: ScreeningFacts, rm: RmResults, meta: { applicant?: string | null; id: number }, today = new Date()): ScreeningScore {
  const f: ScreeningFacts = { ...facts, applicant: meta.applicant ?? facts.applicant, report_id: String(meta.id) };
  if (f.credit_score == null && rm.creditScores.length) f.credit_score = Math.min(...rm.creditScores);
  const income = rm.decisions.reduce((s, d) => s + (d.annualIncome ?? 0), 0) / 12;
  if (f.gross_monthly_income == null && income > 0) f.gross_monthly_income = income;
  if (f.applicant_rent_share == null && rm.rent) f.applicant_rent_share = rm.rent;
  const r = scoreScreening(f, undefined, today);
  const rmDecline = scoreRmResults(rm, meta).decline_hits.filter((h) => !r.decline_hits.includes(h));
  if (!rmDecline.length) return r;
  const decline = [...r.decline_hits, ...rmDecline];
  const gaps = r.not_in_report.length ? `. Not in report: ${r.not_in_report.join(", ")}` : "";
  return { ...r, score: "Decline", decline_hits: decline, reason: decline.join("; ") + gaps };
}

export async function scoreOne(
  s: { id: number; applicant: string | null; rent: number | null },
  deps: FullDeps = liveDeps,
  opts: { full?: boolean; today?: Date } = {},
): Promise<ScreeningScore | null> {
  const got = await deps.readResults(s.id, s.rent);
  if (!got.results) return null; // no AmRent decision yet
  const meta = { applicant: s.applicant, id: s.id };
  const fallback = (why: string) => {
    const r = scoreRmResults(got.results!, meta);
    return { ...r, reason: `${r.reason}. Full report not read: ${why}` };
  };
  if (!(opts.full ?? fullReportOn())) return scoreRmResults(got.results, meta);
  let file: ScreeningReportFile | null;
  try { file = await deps.downloadReport(s.id); } catch { file = null; }
  if (!file || file.kind === "other") return fallback("download failed");
  try {
    const input: ReportInput = file.kind === "pdf" ? { pdfBase64: file.bytes.toString("base64") } : { text: htmlToText(file.bytes.toString("utf8")) };
    const facts = await deps.extractFacts(input, { applicant: s.applicant ?? undefined, report_id: String(s.id) });
    return combine(facts, got.results, meta, opts.today);
  } catch {
    return fallback("could not read it");
  }
}
