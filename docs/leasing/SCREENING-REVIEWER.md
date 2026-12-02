# Screening reviewer (Ava, staff side)

Application first: lead gets ApplyNow -> AmRent screens in Rent Manager -> **Ava scores it** -> Stephen approves -> George books a showing.

Ava only recommends. Stephen alone approves. Nothing here texts or emails an applicant, declines anyone,
orders or reruns a screening, or changes Rent Manager. The prospect chat has no tool for it.

## Rules (Stephen, final Dec 2 2026)
`src/lib/leasing/screening/rules.ts` (mirror of `/mnt/project-files/screening-reviewer/rules.yaml`).
- Decline: sex offense or sex offender registry (any time); violent crime against a child or elderly person (any time);
  violent crime with injury within 7 years; eviction judgment within 3 years; identity not verified.
- Conditional (Stephen decides): violent conviction older than 7 years; owes a past landlord (any amount, never auto-Decline);
  non-medical collections over $3,000; credit score under 550; income under 2.5x the applicant's rent share.
- Medical collections ignored. Only convictions count.
- AmRent's bundle has no eviction search and no income, so those show as "Not in report".

## Pieces
- `screening/score.ts`: applies the rules (same results as the Python scorer; `tests/screening.test.ts`).
- `screening/extract.ts`: Claude reads the report (text or PDF) into facts. No SSN, DOB, addresses or account numbers.
- `POST /api/leasing/screening`: Make calls it. Header `X-Screening-Token`. Returns `{score, reason, ...}`. Stores nothing.

## Switches (Render environment) - set only on Stephen's yes
- `SCREENING_REVIEW_ENABLED=true` (off by default; route answers 503 when off)
- `SCREENING_WEBHOOK_TOKEN` (24+ random characters; the same value goes in the Make keychain, never in chat)

## Make scenario "FGW Screening Reviewer" (waits on the sam-api Rent Manager login in the Make keychain)
1. Schedule: every 30 min, 8 AM-9 PM ET.
2. HTTP: Rent Manager `POST /Authentication/AuthorizeUser` with the keychain login -> token.
3. HTTP: list screenings finished since the last run (Rent Manager screening endpoint; confirm the exact path and
   that the sam-api user may read screenings on the first test run).
4. Data store "screenings scored": skip any screening id already scored (never score or rerun twice).
5. HTTP: get the report (PDF or text) for each new screening.
6. HTTP: POST to Ava `/api/leasing/screening` with screeningId, applicant, property, rentShare, report.
7. Email Stephen only: "<Applicant> at <property>: <score>. <reason>." and record the id in the data store.
   No message to the applicant. A Decline or Conditional needs an FCRA adverse action notice, which Stephen sends.

## Update Dec 2 2026: Ava reads Rent Manager herself (Stephen: "yes", no Make step)
- `screening/reader.ts` lists screenings and downloads the report with Ava's own Rent Manager login (Martin AI user).
- `screening/tick.ts` runs every 30 minutes inside Ava's tick: scores each new finished screening once, saves only the
  score and reason (table ScreeningReview), and texts Stephen at SCREENING_NOTIFY_PHONE. First run sets a baseline and
  scores nothing old.
- Blocker found Dec 2: the Martin AI user has none of the screening privileges on (Users > Martin AI > Privileges >
  Tenants / Prospects: Access Screenings, Access other users' screenings). Stephen turns them on; nothing else changes.
- After that, run `npx tsx scripts/screening-check.ts` on Render's shell to confirm the list and report download.
- Go-live (Stephen's yes): merge this branch into the branch Render deploys, set SCREENING_REVIEW_ENABLED=true and
  SCREENING_NOTIFY_PHONE, redeploy. The Make scenario above is no longer needed.

## Dec 2 2026, live: how it reads results (checked on Ava's server)
- Martin AI can now see all screenings (117 on Dec 2). `/Screenings?filters=ScreeningID,gt,N` works; `orderingOptions` makes it 404.
- The stored report (`/Screenings/{id}/ScreeningReport` -> DownloadURL, `.scn`) is encrypted, and the web app's
  decrypting download isn't open to API logins. So the live reviewer scores from Rent Manager's own fields instead
  (`rm-results.ts`): AmRent's DecisionCode/DecisionText and AnnualIncome (ScreeningDetails), the credit score
  (ScreeningResponses) and RentAmount (Screenings). SSN/birth date on the details row are dropped on read.
- Criminal details and collection amounts are not in those fields: a criminal flag from AmRent is Conditional with
  "open the report to check it", never an automatic Decline. Each text names what wasn't checked.
- `npx tsx scripts/screening-score.ts <id>` prints the text a screening would get, without texting or saving.
