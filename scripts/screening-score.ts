// Score one existing Rent Manager screening on Ava's server, without texting or saving anything.
//   npx tsx scripts/screening-score.ts 272
// Prints only the score line Stephen would get by text.
import { rm } from "../src/lib/leasing/rentmanager";
import { toRmScreening } from "../src/lib/leasing/screening/reader";
import { readResults, scoreRmResults } from "../src/lib/leasing/screening/rm-results";
import { ownerText } from "../src/lib/leasing/screening/tick";

async function main() {
  const id = Number(process.argv[2]);
  if (!id) throw new Error("usage: screening-score.ts <ScreeningID>");
  const r = await rm(`/Screenings/${id}`);
  if (r.status >= 300) throw new Error(`screening ${id}: ${r.status}`);
  const s = toRmScreening(r.data as Record<string, unknown>);
  const got = await readResults(id, s.rent);
  if (!got.results) return console.log(`screening ${id}: no AmRent decision yet (${got.status})`);
  console.log(ownerText(id, scoreRmResults(got.results, { applicant: s.applicant, id })));
}
main().catch((e) => { console.error("failed:", (e as Error).message); process.exit(1); });
