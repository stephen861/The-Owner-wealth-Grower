/**
 * FGW: instant reply to AffordableHousing.com leads.
 *
 * Runs inside the fgwleasing@gmail.com Google account (Apps Script), every minute.
 *  - "New Renter Lead for ..." emails carry the prospect's relay email and phone.
 *    For homes in HOMES below, the prospect gets an email right away naming the
 *    home and asking the four voucher pre-screen questions by text to
 *    614-820-5332. The texting agent checks the answers, then sends the
 *    application link ($30 per adult). Tours come after approval.
 *    Once they text, the leasing agent takes over (inbound first, so it's
 *    covered by the texting registration). We never text them first.
 *  - "New Prospect Message Alert for ..." emails have no email or phone, and
 *    replying to them goes nowhere (donotreply). Those are only logged, flagged
 *    "reply in AffordableHousing".
 *  - Every lead is logged to the tracker sheet. Credit and income details in the
 *    lead email are NOT copied anywhere (no-screening rule).
 *  - Only leads that arrive after setup() runs are touched. No backlog.
 *
 * Setup (owner, signed in as fgwleasing@gmail.com):
 *  1. script.google.com > New project > paste this file.
 *  2. SHEET_ID is already filled in (FGW Leasing Tracker – Showings & Prospects).
 *  3. Run setup() once and approve Google's permission screen.
 *  3b. Texting agent leads (optional, same script): run setupAgentWebhook() once,
 *     then Deploy > New deployment > Web app, execute as Me, access Anyone.
 *     Copy the web app URL and the token from the run log into Render as
 *     TRACKER_WEBHOOK_URL and TRACKER_WEBHOOK_TOKEN. The agent then keeps one
 *     row per texting prospect up to date in the "Texting agent leads" tab.
 *  4. SEND_ENABLED stays false until the email wording is approved: until then
 *     leads are logged with "would send" and nothing goes out.
 */

const CONFIG = {
  SEND_ENABLED: false,               // flip to true only after wording approval
  // FGW Leasing Tracker – Showings & Prospects (shared with fgwleasing@gmail.com as editor)
  SHEET_ID: '1J8W_6FujBVdNoKEbYYKASKHKWqH80zDGrcgrj9uJsY4',
  SHEET_TAB: 'AffordableHousing leads',
  AGENT_TAB: 'Texting agent leads',  // one row per prospect, updated in place
  AGENT_NUMBER: '614-820-5332',
  // Voucher pre-screen by text first, then the application link; tours after approval.
  APP_FEE: '$30 per adult',
  FROM_NAME: 'FGW Property Management',
  TIMEZONE: 'America/New_York',
  DONE_LABEL: 'AH-processed',
  // Only these homes get an automatic reply. Keys must match the address in the
  // lead email ("... is interested in 48 S Richardson Ave, Valleyview.").
  // 1188 Sidney must never be added.
  HOMES: {
    '604 Racine Ave': '3 bedrooms, 1 bath, $1,700 a month with a $1,700 deposit, available January 2',
    '246 S Highland Ave': '2 bedrooms, 1 bath, $1,400 a month, available February 15',
    '246 S Highland Ave, Unit #246': '2 bedrooms, 1 bath, $1,400 a month, available February 15',
    '8485 Rivertown Rd': '3 bedrooms, 2 baths, $1,900 a month, available now',
  },
};

function setup() {
  const props = PropertiesService.getScriptProperties();
  if (!props.getProperty('START_MS')) props.setProperty('START_MS', String(Date.now()));
  ScriptApp.getProjectTriggers().forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('checkLeads').timeBased().everyMinutes(1).create();
  getLabel_();
  getSheet_();
}

function checkLeads() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) return;
  try {
    const start = Number(PropertiesService.getScriptProperties().getProperty('START_MS') || Date.now());
    const label = getLabel_();
    const threads = GmailApp.search(
      'from:donotreply@affordablehousing.com newer_than:2d -label:' + CONFIG.DONE_LABEL +
      ' (subject:"New Renter Lead" OR subject:"New Prospect Message Alert")');
    threads.forEach(thread => {
      thread.getMessages().forEach(msg => {
        if (msg.getDate().getTime() < start) return;
        const subject = msg.getSubject();
        if (subject.indexOf('New Renter Lead') === 0) handleRenterLead_(msg);
        else if (subject.indexOf('New Prospect Message Alert') === 0) handleMessageAlert_(msg);
      });
      thread.addLabel(label);
    });
  } finally {
    lock.releaseLock();
  }
}

function handleRenterLead_(msg) {
  const lead = parseRenterLead_(msg.getPlainBody(), msg.getBody());
  const name = lead.name, email = lead.email, phone = lead.phone, message = lead.message, home = lead.home;
  const facts = CONFIG.HOMES[home];

  let action;
  if (!facts) action = 'Not auto-replied: home not on the reply list';
  else if (!email) action = 'Not auto-replied: no email in lead';
  else {
    const reply = buildReply_(name, home, facts, message);
    if (CONFIG.SEND_ENABLED) {
      GmailApp.sendEmail(email, reply.subject, reply.body, { name: CONFIG.FROM_NAME });
      action = 'Auto-reply sent';
    } else {
      action = 'Would send (sending off)';
    }
  }
  log_([msg.getDate(), 'Renter Lead', home, name, phone, email, message, action]);
}

/**
 * Reads a "New Renter Lead" email in either AffordableHousing format:
 *  - old: "Name: X Email: Y Phone: Z Message: ... | Applicant details ..." on one line
 *  - new (Nov 2026): bold labels on their own lines ("*Name:* X"), the message on
 *    the line after "Message:", then "See Similar Leads" and "Message X <relay>".
 * Falls back to the HTML body when the plain text gives no email. The prospect's
 * message stops before any applicant details, so credit and income never get copied.
 */
function parseRenterLead_(plain, html) {
  const a = parseLeadText_(plain || '');
  if (a.email && a.home) return a;
  const b = parseLeadText_(htmlToText_(html || ''));
  return {
    home: a.home || b.home, name: a.name || b.name, email: a.email || b.email,
    phone: a.phone || b.phone, message: a.message || b.message,
  };
}

const LEAD_STOP_ = /(?:Applicant details|See Similar Leads|Credit score:|Income:|Pets:|Lease Length:|Bedrooms:|Occupants:|To stop receiving|Manage my email|\bMessage\s+[^:<\[]{1,80}?\s*(?:<|\[\]\()|$)/;

function parseLeadText_(text) {
  const flat = String(text)
    .replace(/\[\]\(([^)]*)\)/g, ' <$1> ')   // markdown-style links: [](url) -> <url>
    .replace(/[*|]/g, ' ')                    // bold markers and table pipes
    .replace(/\s+/g, ' ')
    .trim();
  const home = match_(flat, /is interested in\s+(.+?),\s*[^,]+?\.\s/);
  let name = match_(flat, /\bName:\s*(.+?)\s+(?:Email|Phone|Message):/);
  let email = match_(flat, /\bEmail:\s*(?:<?mailto:)?<?([^\s<>()]+@[^\s<>()]+?)>?(?=\s|$)/);
  const phone = match_(flat, /\bPhone:\s*(\+?\(?\d[\d\-\(\)\.\s]{5,}\d)(?=\s+[A-Za-z]|\s*$)/);
  const mm = flat.match(/\bMessage:\s*([\s\S]*)$/);
  let message = '';
  if (mm) {
    const rest = mm[1];
    const stop = rest.search(LEAD_STOP_);
    message = (stop >= 0 ? rest.slice(0, stop) : rest).replace(/\s+/g, ' ').trim();
  }
  // "Message Debora allen <relay@convo.zillow.com>" button, in both formats.
  const btn = flat.match(/\bMessage\s+([A-Za-z][^:<>\[\]]{0,80}?)\s*<\s*(?:mailto:)?([^\s<>()]+@[^\s<>()]+?)\s*>/);
  if (btn) {
    if (!email) email = btn[2].trim();
    if (!name) name = btn[1].trim();
  }
  if (!name) name = match_(flat, /([A-Za-z][A-Za-z.'\- ]{0,60}?) is interested in /);
  return { home: home, name: name, email: email, phone: phone, message: message };
}

function htmlToText_(html) {
  return String(html)
    .replace(/<a\b[^>]*href=["']mailto:([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, ' $2 <$1> ')
    .replace(/<(?:style|script|head)\b[\s\S]*?<\/(?:style|script|head)>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<br\s*\/?>|<\/p>|<\/tr>|<\/h\d>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&#39;|&apos;/g, "'")
    .replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
}

/**
 * Read-only check: parses the AffordableHousing renter leads from the last 14 days
 * and writes what it found to the run log. Sends nothing, logs nothing to the
 * sheet, adds no labels. Emails show as the domain only.
 */
function debugParseLeads() {
  const threads = GmailApp.search('from:donotreply@affordablehousing.com newer_than:14d subject:"New Renter Lead"');
  threads.forEach(t => t.getMessages().forEach(msg => {
    const l = parseRenterLead_(msg.getPlainBody(), msg.getBody());
    Logger.log([
      Utilities.formatDate(msg.getDate(), CONFIG.TIMEZONE, 'MM/dd HH:mm'),
      'home=' + (l.home || '-') + (CONFIG.HOMES[l.home] ? ' (on list)' : ' (not on list)'),
      'name=' + (l.name || '-'),
      'email=' + (l.email ? '...@' + l.email.split('@')[1] : '-'),
      'phone=' + (l.phone ? 'yes' : '-'),
      'message=' + (l.message ? l.message.slice(0, 60) : '-'),
    ].join(' | '));
  }));
}

function handleMessageAlert_(msg) {
  const body = msg.getPlainBody();
  const name = match_(body, /From:\s*(.+?)\s*\|/);
  const home = match_(body, /Property of Interest:\s*(.+?)\s*\|/);
  const message = match_(body, /Property of Interest:[^|]*\|\s*\n?\|\s*(.+?)\s*\|/);
  log_([msg.getDate(), 'Message Alert', home, name, '', '', message,
        'Reply in AffordableHousing (no email or phone given)']);
}

function buildReply_(name, home, facts, message) {
  const first = (name || '').split(/\s+/)[0] || 'there';
  const asked = message ? '\n\nWe got your message and can answer your questions by text too.' : '';
  return {
    subject: 'Next step for ' + home,
    body:
      'Hi ' + first + ',\n\n' +
      'Thanks for your interest in ' + home + '. It\'s ' + facts + '.\n\n' +
      'Before you apply, text ' + CONFIG.AGENT_NUMBER + ' with these quick answers so we can make sure ' +
      'the home fits before you pay the ' + CONFIG.APP_FEE + ' application fee:\n' +
      '1. Will you use a housing voucher (Section 8)? If yes, which agency issued it?\n' +
      '2. What bedroom size is on your voucher?\n' +
      '3. When does your voucher expire?\n' +
      '4. How many people will live in the home?\n\n' +
      'Paying without a voucher? Just answer 1 and 4. We\'ll text you the application link right away. ' +
      'Showings are set up after your application is submitted and approved.' +
      asked + '\n\n' +
      CONFIG.FROM_NAME + '\n' + CONFIG.AGENT_NUMBER + '\n',
  };
}

function log_(row) {
  const sheet = getSheet_();
  if (sheet) sheet.appendRow(row);
}

function getSheet_() {
  if (!CONFIG.SHEET_ID) return null;
  const ss = SpreadsheetApp.openById(CONFIG.SHEET_ID);
  let sh = ss.getSheetByName(CONFIG.SHEET_TAB);
  if (!sh) {
    sh = ss.insertSheet(CONFIG.SHEET_TAB);
    sh.appendRow(['Received', 'Type', 'Home', 'Name', 'Phone', 'Email (AH relay)', 'Message', 'Action']);
  }
  return sh;
}

function getLabel_() {
  return GmailApp.getUserLabelByName(CONFIG.DONE_LABEL) || GmailApp.createLabel(CONFIG.DONE_LABEL);
}

function match_(text, re) {
  const m = text.match(re);
  return m ? m[1].replace(/\s+/g, ' ').trim() : '';
}

// ---- Texting agent leads (posted by the leasing agent on Render) ----------

const AGENT_HEADERS = ['Lead ID', 'First contact', 'Last activity', 'Source', 'Name', 'Phone', 'Email',
  'Home', 'Bedrooms', 'Move-in', 'Status', 'Tour', 'Tour status', 'Needs staff', 'Why',
  'Last message from prospect', 'Last agent reply', 'Texts opted out'];

/** Run once: makes the shared token the agent must send. Copy it from the log into Render. */
function setupAgentWebhook() {
  const props = PropertiesService.getScriptProperties();
  let token = props.getProperty('AGENT_TOKEN');
  if (!token) {
    token = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
    props.setProperty('AGENT_TOKEN', token);
  }
  getAgentSheet_();
  Logger.log('TRACKER_WEBHOOK_TOKEN for Render: ' + token);
}

function doPost(e) {
  let data;
  try { data = JSON.parse(e.postData.contents); } catch (err) { return json_({ ok: false, error: 'bad json' }); }
  const token = PropertiesService.getScriptProperties().getProperty('AGENT_TOKEN');
  if (!token || data.token !== token) return json_({ ok: false, error: 'unauthorized' });
  if (data.kind === 'move_dates') return writeMoveDates_(data);
  if (data.kind !== 'agent_lead' || !data.lead || !data.lead.id) return json_({ ok: false, error: 'bad payload' });

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const sh = getAgentSheet_();
    const l = data.lead;
    const row = [l.id, l.firstContact, l.lastActivity, l.source, l.name, l.phone, l.email, l.home,
      l.bedrooms, l.moveIn, l.status, l.tour, l.tourStatus, l.needsStaff ? 'Yes' : '', l.why,
      l.lastIn, l.lastOut, l.optedOut ? 'Yes' : ''].map(v => (v === null || v === undefined) ? '' : String(v));
    const last = sh.getLastRow();
    const ids = last > 1 ? sh.getRange(2, 1, last - 1, 1).getValues().map(r => String(r[0])) : [];
    const i = ids.indexOf(String(l.id));
    if (i >= 0) sh.getRange(i + 2, 1, 1, row.length).setValues([row]);
    else sh.appendRow(row);
    return json_({ ok: true });
  } finally {
    lock.releaseLock();
  }
}

// Daily Rent Manager move-in / move-out dates from the leasing agent. The tab is
// rewritten each day; it holds type, date, tenant, property, unit and lease id only.
const MOVE_TAB = 'RM Move Dates';
const MOVE_HEADERS = ['Type', 'Date', 'Tenant', 'Property', 'Unit', 'Lease ID', 'Read at'];
function writeMoveDates_(data) {
  if (!Array.isArray(data.rows)) return json_({ ok: false, error: 'bad payload' });
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const ss = SpreadsheetApp.openById(CONFIG.SHEET_ID);
    const sh = ss.getSheetByName(MOVE_TAB) || ss.insertSheet(MOVE_TAB);
    sh.clearContents();
    const rows = data.rows.map(r => [r.type, r.date, r.tenant, r.property, r.unit, r.leaseId, data.readAt]
      .map(v => (v === null || v === undefined) ? '' : String(v)));
    sh.getRange(1, 1, 1, MOVE_HEADERS.length).setValues([MOVE_HEADERS]);
    sh.setFrozenRows(1);
    if (rows.length) sh.getRange(2, 1, rows.length, MOVE_HEADERS.length).setValues(rows);
    return json_({ ok: true, rows: rows.length });
  } finally {
    lock.releaseLock();
  }
}

function getAgentSheet_() {
  const ss = SpreadsheetApp.openById(CONFIG.SHEET_ID);
  let sh = ss.getSheetByName(CONFIG.AGENT_TAB);
  if (!sh) {
    sh = ss.insertSheet(CONFIG.AGENT_TAB);
    sh.appendRow(AGENT_HEADERS);
    sh.setFrozenRows(1);
  }
  return sh;
}

function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
