// One-time check, run on Ava's server: can her Rent Manager login see screenings and their reports?
// Prints counts, field names and HTTP statuses only: no names, scores or report contents.
//   npx tsx scripts/screening-check.ts
import { listScreenings, downloadReport } from "../src/lib/leasing/screening/reader";

async function main() {
  const { status, screenings } = await listScreenings(0);
  console.log("Screenings list:", status, `${screenings.length} visible`);
  if (status === 401 || status === 403 || screenings.length === 0)
    console.log("If 0 or denied: turn on Access Screenings (View) and Access other users' screenings for the Martin AI user.");
  const latest = screenings.sort((a, b) => b.id - a.id)[0];
  if (!latest) return;
  console.log("Fields on a screening:", Object.keys(latest.raw).sort().join(", "));
  console.log("Report key found:", Boolean(latest.reportKey));
  const rep = await downloadReport(latest);
  console.log("Report download:", rep.path.replace(/=.*/, "=…"), rep.status, rep.pdfBase64 ? "PDF ok" : "no PDF");
}
main().catch((e) => { console.error("check failed:", (e as Error).message); process.exit(1); });
