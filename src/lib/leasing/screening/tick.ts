/**
 * Every 30 minutes (inside Ava's 5-minute tick): find screenings that finished in Rent Manager,
 * score each once, and text Stephen the score and reason. Nothing goes to the applicant.
 *
 * Off unless SCREENING_REVIEW_ENABLED="true" and Ava's Rent Manager login is set.
 * SCREENING_NOTIFY_PHONE: Stephen's cell (E.164). Texts follow Ava's go-live switch (LEASING_LIVE /
 * LEASING_TEST_NUMBERS), so add his number to LEASING_TEST_NUMBERS if Ava is still in dry run.
 * First run records every screening already in Rent Manager as BASELINE and scores none of them.
 */
import { prisma } from "@/lib/prisma";
import { rmEnabled } from "../rentmanager";
import { sendSms, twilioRestConfigured } from "../twilio";
import { downloadReport, listScreenings } from "./reader";
import { extractFacts } from "./extract";
import { scoreScreening, type ScreeningScore } from "./score";

export function screeningReviewEnabled(): boolean {
  return process.env.SCREENING_REVIEW_ENABLED === "true" && rmEnabled();
}

export function ownerText(id: number, r: ScreeningScore): string {
  const who = r.applicant ?? "Applicant";
  const where = r.property ? ` at ${r.property}` : "";
  return `FGW screening #${id}: ${who}${where} scores ${r.score}. ${r.reason}. Your call; nothing was sent to the applicant.`;
}

let lastRun = 0;
export async function runScreeningTick(now = Date.now()): Promise<{ scored: number; skipped: number }> {
  if (!screeningReviewEnabled() || now - lastRun < 30 * 60_000) return { scored: 0, skipped: 0 };
  lastRun = now;
  const top = await prisma.screeningReview.findFirst();
  const { status, screenings } = await listScreenings(0);
  if (status >= 300) { console.error("[screening] list failed", status); return { scored: 0, skipped: 0 }; }

  if (!top) { // first run: baseline, score nothing old
    const max = screenings.reduce((m, s) => Math.max(m, s.id || 0), 0);
    if (max) {
      await prisma.screeningReview.create({ data: { rmScreeningId: max, score: "BASELINE" } });
      // One text so Stephen knows the reviewer is on and can see Rent Manager screenings.
      const to = process.env.SCREENING_NOTIFY_PHONE;
      if (to && twilioRestConfigured())
        await sendSms(to, `FGW screening reviewer is on. Ava can see ${screenings.length} screenings in Rent Manager and will text you a score for each new one.`).catch(() => false);
    }
    console.info("[screening] baseline set", { max, seen: screenings.length });
    return { scored: 0, skipped: screenings.length };
  }

  const baseline = (await prisma.screeningReview.findFirst({ where: { score: "BASELINE" } }))?.rmScreeningId ?? 0;
  const done = new Set((await prisma.screeningReview.findMany({ where: { rmScreeningId: { gt: baseline } }, select: { rmScreeningId: true } })).map((r) => r.rmScreeningId));
  let scored = 0, skipped = 0;
  for (const s of screenings) {
    if (!s.id || s.id <= baseline || done.has(s.id)) continue;
    const rep = await downloadReport(s);
    if (!rep.pdfBase64) { skipped++; continue; } // not finished yet; try again next run
    try {
      const facts = await extractFacts({ pdfBase64: rep.pdfBase64 }, { applicant: s.applicant ?? undefined, report_id: String(s.id) });
      const r = scoreScreening(facts);
      const row = await prisma.screeningReview.create({ data: { rmScreeningId: s.id, applicant: s.applicant, score: r.score, reason: r.reason } });
      const to = process.env.SCREENING_NOTIFY_PHONE;
      if (to && twilioRestConfigured() && (await sendSms(to, ownerText(s.id, r)).catch(() => false)))
        await prisma.screeningReview.update({ where: { id: row.id }, data: { notifiedAt: new Date() } });
      console.info("[screening] scored", { id: s.id, score: r.score }); // no report details in logs
      scored++;
    } catch (e) {
      console.error("[screening] could not score", s.id, (e as Error).message);
      skipped++;
    }
  }
  return { scored, skipped };
}
