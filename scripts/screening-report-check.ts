// Check that Ava can pull the full AmRent report for one existing screening, on Ava's server.
//   npx tsx scripts/screening-report-check.ts 272
// Texts no one, saves nothing, reruns nothing. Prints only the file type and size, never its contents.
import { downloadReport } from "../src/lib/leasing/screening/report";

async function main() {
  const id = Number(process.argv[2]);
  if (!id) throw new Error("usage: screening-report-check.ts <ScreeningID>");
  const f = await downloadReport(id);
  if (!f) return console.log(`screening ${id}: no report token or download failed`);
  console.log(`screening ${id}: ${f.kind} report, ${f.bytes.length} bytes (${f.contentType})`);
}
main().catch((e) => { console.error("failed:", (e as Error).message); process.exit(1); });
