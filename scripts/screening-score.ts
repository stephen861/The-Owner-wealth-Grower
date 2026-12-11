// Score one existing Rent Manager screening on Ava's server, without texting or saving anything.
//   npx tsx scripts/screening-score.ts 272          (Rent Manager fields only, what the live reviewer sends today)
//   npx tsx scripts/screening-score.ts 272 --full   (also downloads and reads the full AmRent report)
// Prints only the score line Stephen would get by text. Reruns nothing.
import { rm } from "../src/lib/leasing/rentmanager";
import { toRmScreening } from "../src/lib/leasing/screening/reader";
import { scoreOne } from "../src/lib/leasing/screening/full";
import { ownerText } from "../src/lib/leasing/screening/tick";

async function main() {
  const id = Number(process.argv[2]);
  if (!id) throw new Error("usage: screening-score.ts <ScreeningID> [--full]");
  const r = await rm(`/Screenings/${id}`);
  if (r.status >= 300) throw new Error(`screening ${id}: ${r.status}`);
  const s = toRmScreening(r.data as Record<string, unknown>);
  const score = await scoreOne({ id, applicant: s.applicant, rent: s.rent }, undefined, { full: process.argv.includes("--full") });
  if (!score) return console.log(`screening ${id}: no AmRent decision yet`);
  console.log(ownerText(id, score));
}
main().catch((e) => { console.error("failed:", (e as Error).message); process.exit(1); });
