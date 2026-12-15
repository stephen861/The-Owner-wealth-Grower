# SOP: Stand Up a Team of AI Employees (Free-Model Stack)

**Source:** "Grok Bot Is Dead? China Just Made AI Employees FREE (DeepSeek + Craft Anything)" by Maitis (YouTube, 56YoNXhRF7U)
**Built from:** the video's published description, chapters and settings. The transcript itself was blocked, so check the steps marked ⚠️ against the video before going live.
**Owner:** Stephen | **Runs it:** agent + Stephen for approvals | **Version:** 1.0 (Dec 15, 2026)

---

## 1. Purpose
Get five AI "employees" doing the repeat work (research, email, planning, social posts, money tracking) for **$0 in model costs**. Every risky action waits for your yes.

## 2. My call before you start
- **Don't clone the app, copy the system.** The video's real value isn't the Mac app clone. It's the pattern: **5 roles + daily routines + approval gates**. You already have Claude, Make, Vapi, Twilio and Google Workspace. Building a second app adds work for you to maintain.
- **Use free models only for low-risk work.** Free tiers have rate limits and run out mid-task. Tenant, guest, payer and money work stays on your current paid stack.
- **Pick:** run the free stack as a **test lane** for Scout (research) and Social (drafts) first. Promote a role only once it proves itself on one real week.

## 3. Tools (all free)
| Tool | Job | Where |
|---|---|---|
| OpenCode | The AI builder/runner (no coding) | opencode.ai |
| DeepSeek V4.1 Flash (Free) | Main brain. Reasoning effort: **High** | Inside OpenCode |
| NVIDIA Nemotron 3.5 Super | Backup brain when the free limit runs out | build.nvidia.com (free API key) |
| Craft Anything | Studies an app from the outside and builds your own version | GitHub (install via prompt) |
| Maitis setup guide | All copy-paste prompts | Link in the video description |

## 4. Setup (one time, ~45 min)

### Step 1: Install OpenCode
1. Go to opencode.ai and install it.
2. Set the model to **DeepSeek V4.1 Flash Free** and reasoning effort to **High**.

### Step 2: Add the backup brain (NVIDIA)
1. Get a free API key at build.nvidia.com. **You sign in and copy the key yourself.**
2. In OpenCode: **Settings → Providers → Show more providers → NVIDIA →** paste the key.
3. Never paste the key into chat, a sheet or a doc.

### Step 3: Install Craft Anything ⚠️
1. Paste the "Craft Anything install prompt" from the Maitis guide into OpenCode.
2. Let it finish. Confirm it reports a clean install.

### Step 4: Build the bot ⚠️ (optional, see section 2)
1. Run the **study prompt** (it reads the target app's public site, help pages and terms only).
2. Run the **build prompt**. In the video it took ~36 min and passed 28 tests.
3. Run the **redesign prompt** to give it your own name and logo.
4. Rule: own name, own branding. Never copy another company's name or assets.

### Step 5: If the free limit runs out mid-build
1. Switch the model to NVIDIA.
2. Type: `Read AGENTS.md and memory.md, then continue from where you stopped.`

## 5. The 5 AI employees, mapped to your businesses

| Employee | Video job | Your version | Schedule | Needs your yes before |
|---|---|---|---|---|
| **Scout** | Research AI launches | Weekly scan: AI tools for property mgmt, STR, Section 8, AFLH payer news | Mon 7 AM | Nothing (read-only) |
| **Inbox** | Reply to clients, sort mail | Sort stephen@fgwgroups.com and theownerbills@gmail.com; draft replies only | Daily 8 AM | Any send |
| **Planner** | Weekly plan + daily recaps | Mon plan + daily recap from the "Owner Agent Command Center" Task Log | Mon 7:30 AM, daily 6 PM | Nothing (read-only) |
| **Social** | Write posts | Drafts for FGW, STR listings, The Owner Education Corp | Tue/Thu | Any post |
| **Ledger** | Track expenses | Flag new bills, match to properties | Daily 9 AM | Any payment (only you or Robin pay) |

**Approval rule for all five:** sends, posts, pays, books, deletes or live-system changes = draft first, wait for your yes.

## 6. Daily operating routine
1. **8:00 AM:** Inbox and Ledger run. Drafts and flags land in one place.
2. **You (5 min):** approve or kill drafts.
3. **6:00 PM:** Planner posts the recap: Done / Getting done / Waiting on you.
4. **Weekly (Mon):** Scout report + Planner's week plan.

## 7. Keeping research current
(From a viewer question on the video.) Scout must **search the live web each run** and list sources with dates. Reject any claim with no source or with a source older than 90 days.

## 8. Guardrails
- No passwords or API keys in prompts, sheets or messages.
- Email agents start on a **practice mailbox** (the video did this). Move to the live inbox only after one clean week.
- Tenant, guest and payer data stays out of free models.
- Log every agent change in the Task Log tab.

## 9. Go-live checklist
- [ ] OpenCode installed, DeepSeek set to High
- [ ] NVIDIA backup added (key entered by Stephen)
- [ ] Scout runs one week, sources check out
- [ ] Social drafts one week, at least 3 approved as written
- [ ] Inbox runs one week on a practice mailbox, zero wrong sends
- [ ] Stephen says yes, then promote each role one at a time

## 10. Success metrics (30 days)
- Hours saved per week (target: 5+)
- Drafts approved without edits (target: 70%+)
- Wrong or unapproved actions (target: 0)
