// Screening reviewer webhook (staff-side; Make calls it after a screening finishes in Rent Manager).
// POST JSON with header X-Screening-Token: <SCREENING_WEBHOOK_TOKEN>
//   { screeningId, applicant, property, rentShare?, monthlyIncome?, reportText? | reportPdfBase64? | facts? }
// Returns { score, reason, ... } for Stephen to approve. Off unless SCREENING_REVIEW_ENABLED="true".
// Never texts or emails anyone, never stores the report, never changes Rent Manager.
import crypto from "node:crypto";
import { extractFacts } from "@/lib/leasing/screening/extract";
import { scoreScreening, type ScreeningFacts } from "@/lib/leasing/screening/score";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

function tokenOk(got: string | null): boolean {
  const want = process.env.SCREENING_WEBHOOK_TOKEN;
  if (!want || want.length < 24 || !got) return false;
  const a = Buffer.from(want), b = Buffer.from(got);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export async function POST(req: Request) {
  if (process.env.SCREENING_REVIEW_ENABLED !== "true") return Response.json({ error: "screening reviewer is off" }, { status: 503 });
  if (!tokenOk(req.headers.get("x-screening-token"))) return new Response("Forbidden", { status: 403 });

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return Response.json({ error: "bad JSON" }, { status: 400 }); }
  const meta = { applicant: body.applicant as string | undefined, property: body.property as string | undefined, report_id: body.screeningId != null ? String(body.screeningId) : undefined };

  try {
    const facts: ScreeningFacts = body.facts
      ? { ...(body.facts as ScreeningFacts), ...meta }
      : await extractFacts({ text: body.reportText as string | undefined, pdfBase64: body.reportPdfBase64 as string | undefined }, meta);
    if (typeof body.rentShare === "number") facts.applicant_rent_share = body.rentShare;
    if (typeof body.monthlyIncome === "number") facts.gross_monthly_income = body.monthlyIncome;
    const result = scoreScreening(facts);
    console.info("[screening] scored", { report: result.report, score: result.score }); // no report details in logs
    return Response.json(result);
  } catch (err) {
    console.error("[screening] failed", (err as Error).message);
    return Response.json({ error: "could not read the report" }, { status: 502 });
  }
}
