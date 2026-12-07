/**
 * Full AmRent report by API, the way Rent Manager API Support described it (ticket 2756627, Dec 7 2026):
 *   1. GET /Screenings/{id}/ScreeningReport  -> Token (valid ~15 minutes, already URL encoded)
 *   2. GET /Screenings/DownloadScreeningReport?screeningReportKey={Token} -> the report as PDF
 *      (Cross Check / RPC Report screenings come back as HTML; ScreeningReportExportType says which).
 * Same Ava API login; no setting or add-on. Read only: never reruns a screening.
 * The report holds personal data: callers keep it in memory and never log or save its contents.
 */
import { rm, rmBinary } from "../rentmanager";

export type ScreeningReportFile = { id: number; kind: "pdf" | "html" | "other"; bytes: Buffer; contentType: string };

const first = (d: unknown) => (Array.isArray(d) ? d[0] : d) as Record<string, unknown> | undefined;

export async function reportToken(id: number): Promise<string | null> {
  const r = await rm(`/Screenings/${id}/ScreeningReport`);
  if (r.status >= 300) return null;
  const t = first(r.data)?.Token;
  return typeof t === "string" && t ? t : null;
}

export async function downloadReport(id: number): Promise<ScreeningReportFile | null> {
  const token = await reportToken(id);
  if (!token) return null;
  // Token is already URL encoded: pass it as is.
  const res = await rmBinary(`/Screenings/DownloadScreeningReport?screeningReportKey=${token}`);
  if (res.status >= 300) return null;
  const head = res.bytes.subarray(0, 5).toString("latin1");
  const kind = head === "%PDF-" ? "pdf" : /html/i.test(res.contentType) || /^\s*</.test(head) ? "html" : "other";
  return { id, kind, bytes: res.bytes, contentType: res.contentType };
}
