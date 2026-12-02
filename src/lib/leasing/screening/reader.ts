/**
 * Reads finished screenings from Rent Manager with Ava's own login (the "Martin AI" user,
 * RM_USERNAME / RM_PASSWORD in Render). Read-only: it never orders, reruns, upgrades,
 * resubmits or deletes a screening, and never writes to Rent Manager.
 *
 * Needs on the Martin AI user (Rent Manager > Users > Privileges > Tenants / Prospects):
 *   "Access Screenings" View, and "Access other users' screenings" (screenings are ordered by staff).
 * As of Dec 2 2026 neither is on, so Rent Manager returns nothing until Stephen turns them on.
 *
 * Endpoints follow what the Rent Manager web app itself calls for a screening (Dec 2 2026):
 *   Screenings search with the ScreeningReport embed, then the report download by its key.
 * Exact field names are confirmed by scripts/screening-check.ts on the first run.
 */
import { rm, rmBinary } from "../rentmanager";

export type RmScreening = {
  id: number;
  rent: number | null;
  applicant: string | null;
  status: string | null;
  completed: string | null;
  reportKey: string | null;
  raw: Record<string, unknown>;
};

const pick = (o: Record<string, unknown>, ...keys: string[]): unknown => {
  for (const k of keys) if (o[k] != null && o[k] !== "") return o[k];
  return null;
};

export function toRmScreening(o: Record<string, unknown>): RmScreening {
  const report = (pick(o, "ScreeningReport", "ScreeningReports") ?? null) as Record<string, unknown> | Record<string, unknown>[] | null;
  const first = Array.isArray(report) ? report[0] : report;
  const account = (o.Account ?? null) as Record<string, unknown> | null;
  return {
    id: Number(pick(o, "ScreeningID", "ID")),
    rent: typeof o.RentAmount === "number" && o.RentAmount > 0 ? o.RentAmount : null,
    applicant: (pick(o, "Regarding", "ApplicantName", "Name") as string | null) ?? ((account?.Name as string | undefined) ?? null),
    status: (pick(o, "Status", "ScreeningStatus", "Decision", "Result") as string | null) ?? null,
    completed: (pick(o, "CompletedDate", "ResponseDate", "UpdateDate", "CreateDate") as string | null) ?? null,
    reportKey: first ? ((pick(first, "ScreeningReportKey", "ReportKey", "Key") as string | null) ?? null) : null,
    raw: o,
  };
}

/** Screenings with an ID above sinceId (newest work only). Empty when the login can't see screenings. */
export async function listScreenings(sinceId = 0): Promise<{ status: number; screenings: RmScreening[] }> {
  // Checked on Ava's server Dec 2 2026: orderingOptions makes this call 404, so sort here instead.
  const r = await rm(`/Screenings?filters=ScreeningID,gt,${sinceId}`);
  const list = Array.isArray(r.data) ? (r.data as Record<string, unknown>[]) : [];
  return { status: r.status, screenings: list.map(toRmScreening).sort((a, b) => a.id - b.id) };
}

/** The finished report as a PDF (base64), or null if Rent Manager gives none yet. */
export async function downloadReport(s: RmScreening): Promise<{ status: number; pdfBase64: string | null; path: string }> {
  const tries = [
    s.reportKey ? `/Screenings/DownloadScreeningReport?screeningReportKey=${encodeURIComponent(s.reportKey)}` : null,
    `/Screenings/${s.id}/ScreeningReport`,
  ].filter(Boolean) as string[];
  let last = { status: 0, pdfBase64: null as string | null, path: "" };
  for (const path of tries) {
    const r = await rmBinary(path);
    last = { status: r.status, pdfBase64: null, path };
    if (r.status >= 300) continue;
    if (r.bytes.subarray(0, 4).toString("latin1") === "%PDF") return { ...last, pdfBase64: r.bytes.toString("base64") };
    try {
      const d = JSON.parse(r.bytes.toString("utf8")) as Record<string, unknown> | string;
      const b64 = typeof d === "string" ? d : (pick(d, "Data", "FileData", "Content", "Report") as string | null);
      if (b64 && /^JVBER/.test(b64)) return { ...last, pdfBase64: b64 }; // base64 of "%PDF"
    } catch { /* not JSON */ }
  }
  return last;
}
