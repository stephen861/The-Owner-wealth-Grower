/**
 * Every 30 minutes (inside Ava's 5-minute tick): find screenings that finished in Rent Manager,
 * score each once, and text Stephen the score and reason. Nothing goes to the applicant.
 *
 * Off unless SCREENING_REVIEW_ENABLED="true" and Ava's Rent Manager login is set.
 * SCREENING_NOTIFY_PHONE: Stephen's cell (E.164); he alone approves.
 * SCREENING_FYI_PHONES: optional, comma-separated (E.164): staff who get the same score as an FYI (George, Dec 2 2026). Texts follow Ava's go-live switch (LEASING_LIVE /
 * LEASING_TEST_NUMBERS), so add his number to LEASING_TEST_NUMBERS if Ava is still in dry run.
 * SCREENING_FULL_REPORT: "on" scores from the full AmRent report (criminal and collection detail); default off.
 * First run records every screening already in Rent Manager as BASELINE and scores none of them.
 */
import { prisma } from "@/lib/prisma";
import { rmEnabled } from "../rentmanager";
import { sendSms, twilioRestConfigured } from "../twilio";
import { listScreenings } from "./reader";
import { scoreOne } from "./full";
import { type ScreeningScore } from "./score";

export function screeningReviewEnabled(): boolean {
  return process.env.SCREENING_REVIEW_ENABLED === "true" && rmEnabled();
}

export function ownerText(id: number, r: ScreeningScore): string {
  const who = r.applicant ?? "Applicant";
  const where = r.property ? ` at ${r.property}` : "";
  return `FGW screening #${id}: ${who}${where} scores ${r.score}. ${r.reason}. Your call; nothing was sent to the applicant.`;
}

/** Same score for staff, worded as FYI: Stephen decides. */
export function fyiText(id: number, r: ScreeningScore): string {
  const who = r.applicant ?? "Applicant";
  const where = r.property ? ` at ${r.property}` : "";
  return `FYI, FGW screening #${id}: ${who}${where} scores ${r.score}. ${r.reason}. Stephen decides; nothing was sent to the applicant.`;
}

const fyiPhones = () => (process.env.SCREENING_FYI_PHONES ?? "").split(",").map((x) => x.trim()).filter(Boolean);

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
    try {
      const r = await scoreOne({ id: s.id, applicant: s.applicant, rent: s.rent }); // full report only when SCREENING_FULL_REPORT="on"
      if (!r) { skipped++; continue; } // no AmRent decision yet; try again next run
      const row = await prisma.screeningReview.create({ data: { rmScreeningId: s.id, applicant: s.applicant, score: r.score, reason: r.reason } });
      const to = process.env.SCREENING_NOTIFY_PHONE;
      if (to && twilioRestConfigured() && (await sendSms(to, ownerText(s.id, r)).catch(() => false)))
        await prisma.screeningReview.update({ where: { id: row.id }, data: { notifiedAt: new Date() } });
      if (twilioRestConfigured()) for (const p of fyiPhones()) await sendSms(p, fyiText(s.id, r)).catch(() => false);
      console.info("[screening] scored", { id: s.id, score: r.score }); // no report details in logs
      scored++;
    } catch (e) {
      console.error("[screening] could not score", s.id, (e as Error).message);
      skipped++;
    }
  }
  return { scored, skipped };
}
