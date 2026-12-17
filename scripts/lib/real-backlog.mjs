// A small, realistic product backlog written from scratch for a made-up team tool: 40 ideas and 120 customer requests.
// Every request is written from its own idea's asks (three ways of wanting it and one pain), with different openers,
// closers and wording, plus a few vague ones. The links are therefore true: a person reading a request would pick the idea it is
// linked to. Nothing here comes from any public tracker. The same seed always gives the same backlog.
//
// buildBacklog({ seed }) -> { ideas: [{ summary, description }], requests: [{ summary, description, type, closed, idea }] }
// `idea` is the index of the idea in `ideas`; `vague` marks the few requests that say almost nothing about their idea.

// [title, [three ways a customer says they want it], a pain they describe]
const IDEAS = [
  ['Send invoices in the customer\'s own currency', ['I need to bill my German clients in euros, not dollars', 'can invoices show the price in the buyer\'s currency', 'our Swiss customers want Swiss francs on the invoice'], 'every month I convert the amounts by hand and get it wrong'],
  ['Remind customers before an invoice is late', ['the system should nudge clients who forget to pay', 'we want an automatic reminder a few days before the due date', 'can late-payment emails go out without me writing them'], 'I spend Fridays chasing money by email'],
  ['Let customers pay an invoice in two parts', ['a client wants to pay half now and half next month', 'is there a way to split one invoice into instalments', 'partial payments on a single invoice please'], 'the bigger invoices sit unpaid because clients cannot pay at once'],
  ['Add a purchase order number to every invoice', ['accounting rejects invoices without a PO number', 'there should be a field for the customer\'s order reference', 'we must print the PO on each invoice'], 'invoices bounce back from big customers for a missing number'],
  ['Schedule a weekly report by email', ['can the Monday report land in my inbox without opening the app', 'send me the sales summary every week automatically', 'I want a recurring email with the numbers'], 'I log in each Monday just to read one page'],
  ['Export any table to a spreadsheet', ['I copy this table into a spreadsheet every Friday', 'we need a download as a spreadsheet file on every list', 'let me save the list as a CSV or Excel file'], 'copy and paste breaks the formatting every time'],
  ['Show a year-on-year line on every chart', ['my boss always asks how this compares to last year', 'put last year\'s line on the chart for comparison', 'we need to see this quarter against the same quarter before'], 'I build the comparison by hand before each meeting'],
  ['Share a report with someone outside the team', ['an outside auditor needs to see one report only', 'can I send a read-only link to a person without an account', 'our accountant should be able to open a single report'], 'right now I print to PDF and email it, and it is out of date at once'],
  ['Work offline on the phone and sync later', ['no signal on the factory floor, the app just spins', 'the app should keep working in the lift and sync when I am back', 'we need it to work without internet during site visits'], 'I lose entries whenever the connection drops'],
  ['Scan a receipt with the phone camera', ['typing in receipt amounts by hand is slow', 'let me take a photo of the receipt and fill the form', 'can the phone read the total from a receipt picture'], 'I have a pile of receipts at the end of every trip'],
  ['Fingerprint login on the phone app', ['typing my password on a phone is painful', 'let me open the app with my fingerprint or face', 'biometric sign-in on mobile please'], 'I get locked out because I mistype the password on the small keys'],
  ['Dark theme for the phone app', ['the white screen hurts my eyes at night', 'we need a dark mode on mobile', 'can the app follow my phone\'s dark setting'], 'I use it on night shifts and the glare is awful'],
  ['Give each team its own dashboard', ['every team sees everyone\'s numbers and it is noisy', 'I want a dashboard with only my team\'s figures', 'let each department have its own home screen'], 'I scroll past ten other teams to find mine'],
  ['Let managers approve time off from the phone', ['I approve leave from the train and the site is not made for that', 'managers should be able to say yes to holiday requests on mobile', 'a one-tap approval for time off would help'], 'requests wait days because I am rarely at my desk'],
  ['Show who is on holiday in the calendar', ['I never know who is away when I plan a meeting', 'the shared calendar should show people\'s time off', 'mark absent colleagues on the team calendar'], 'I book meetings and then find half the team is away'],
  ['Add a shared notes page to each project', ['we keep project notes in a separate document nobody finds', 'every project needs a place for meeting notes', 'a notes area inside the project would save us'], 'decisions get lost in chat and old emails'],
  ['Sign in with the company account', ['too many passwords, we already have company sign-in', 'single sign-on with our identity provider please', 'staff should log in with their work account'], 'people reset passwords every week'],
  ['Show a log of who changed what', ['someone changed a price and nobody knows who', 'we need an audit trail of edits', 'keep a history of changes with the person and the time'], 'we cannot answer our auditors when they ask who edited a record'],
  ['Ask for a second step when signing in', ['our insurer asks us for two-step sign-in', 'add a code from an authenticator app at login', 'we want two-factor authentication'], 'a stolen password would give access to everything'],
  ['Remove a leaver\'s access in one click', ['a colleague left on Friday and could still log in on Monday', 'there should be a quick way to switch off a former employee', 'offboarding takes us ten steps today'], 'we find old accounts months after people leave'],
  ['Search inside attached files', ['the contract is a PDF and search cannot find the word inside it', 'search should look at the text of uploaded documents', 'finding a phrase in an attachment is impossible today'], 'I open files one by one to find a clause'],
  ['Save a search and get told when it has new results', ['I run the same search every morning to see what is new', 'let me keep a search and email me when something matches', 'we want an alert for a saved search'], 'I forget to check and miss new items for days'],
  ['Find things by typing a few letters of the name', ['I only remember the first part of the customer name', 'start-of-word matching in the search box would help', 'typing two or three letters should already show matches'], 'I have to type the full exact name or nothing shows'],
  ['Filter results by a date range', ['I just want last quarter\'s items', 'add from and to dates to the filters', 'show me only what was created between two dates'], 'I scroll through years of entries to find one month'],
  ['Print a clean version of any page', ['when I print the page half the screen is cut off', 'we need a print layout without the menus', 'printing a report should look like a document'], 'I screenshot and paste into a document instead'],
  ['Attach several files at once', ['uploading twenty photos one by one takes forever', 'let me drag a whole folder of files in', 'select multiple files in one go please'], 'a site visit means dozens of pictures to add'],
  ['Comment on a single line of an order', ['I want to leave a note on one line item, not the whole order', 'comments should attach to a specific row', 'questions about one product line get lost in the general comments'], 'the warehouse asks me which line I meant'],
  ['Mention a colleague and notify them', ['I tag someone in a comment but they never see it', 'an at-mention that sends an email would help', 'notify the person I name in a note'], 'I chase people on chat to say I wrote something for them'],
  ['Set a different tax rate per country', ['we sell in three countries and the tax is always wrong', 'tax should follow the customer\'s country', 'each region needs its own VAT percentage'], 'I correct the tax on every foreign invoice'],
  ['Recurring orders for regular customers', ['some customers order the same thing every month', 'I want to repeat an order on a schedule', 'standing orders without retyping them'], 'I re-enter the same twelve lines each month'],
  ['Back up everything automatically each night', ['we lost a day of work last month', 'there should be a nightly copy of our data', 'automatic backups with a restore button please'], 'I do manual exports and forget half the time'],
  ['Choose the language of each user', ['half my team reads Spanish and the screens are all in English', 'every person should pick their own language', 'we need the interface in Portuguese'], 'new staff struggle with the English screens'],
  ['Import customers from a spreadsheet', ['I have two thousand customers in a spreadsheet', 'let me upload a file to create many customers at once', 'bulk import of clients from CSV'], 'typing them in one by one is out of the question'],
  ['Merge two customer records that are the same person', ['we have the same customer twice with different spellings', 'I need to combine duplicate customer entries', 'a way to join two contacts into one'], 'their history is split over two records and nobody sees the whole'],
  ['Tag items with colours and labels', ['I want to colour code my orders', 'labels I can create myself and put on items', 'a way to mark things as urgent or waiting'], 'everything looks the same in the list'],
  ['Keep a draft and come back to it later', ['I was halfway through a form when the page timed out', 'auto-save what I typed so I can continue', 'save as a draft instead of losing my work'], 'I retype long entries after the session expires'],
  ['Show stock levels next to each product', ['I sell something that is out of stock without knowing', 'the product list should show how many are left', 'warn me when I order more than we have'], 'customers get promised items we do not have'],
  ['Set a daily limit of emails sent', ['a mistake sent three hundred emails to one client', 'we need a cap on messages per day', 'a brake so a loop cannot flood a customer'], 'one bad rule can spam customers before we notice'],
  ['A short tour for new users', ['new hires do not know where anything is', 'a step-by-step walkthrough on first login', 'a quick guide inside the app for beginners'], 'I explain the same screens to every new person'],
];

const OPENERS = ['', '', '', 'Hi, ', 'Hello team, ', 'Quick one: ', 'Not sure where to put this, but ', 'Feature request: ', 'Our customers keep asking. ', 'Is it possible? ', 'Sorry to bother you, '];
const CLOSERS = ['', '', ' Thanks!', ' This would save us hours.', ' Is it planned?', ' Happy to explain more.', ' We would pay for it.', ' Many of us need this.'];
const VAGUE = ['This part is hard to use.', 'It does not do what I expect.', 'Can this be made easier?', 'Something here is missing, but I cannot say what.', 'Please look at this area, it is a pain.'];
const PEOPLE_NOTES = ['finance', 'support', 'sales', 'operations', 'the warehouse', 'HR', 'a customer', 'our partner'];

function makeRand(seed) {
  let s = seed >>> 0;
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
}

export function buildBacklog({ seed = 20260101, requests: total = 120 } = {}) {
  const rand = makeRand(seed);
  const pick = (list) => list[Math.floor(rand() * list.length)];
  const cap = (t) => t.replace(/^./, (c) => c.toUpperCase());
  const ideas = IDEAS.map(([summary, wants, pain]) => ({ summary, description: `${cap(wants[0])}. ${cap(pain)}.` }));
  const out = [];
  const taken = new Set();
  // A few ideas attract many requests and some none, as in a real backlog.
  const weights = ideas.map((_, i) => 1 + Math.floor(5 * (1 - i / ideas.length) ** 2));
  const wheel = weights.flatMap((w, i) => new Array(w).fill(i));
  let guard = 0;
  while (out.length < total && guard++ < 20000) {
    const idea = pick(wheel);
    const [, wants, pain] = IDEAS[idea];
    const vague = rand() < 0.08;
    const want = pick(wants);
    const core = vague ? pick(VAGUE) : rand() < 0.25 ? cap(pain) : cap(want);
    const opener = pick(OPENERS);
    const body = `${opener}${opener ? core.replace(/^./, (c) => c.toLowerCase()) : core}`.replace(/\s+$/, '');
    const summary = `${body.replace(/[.!?]+$/, '')}`.slice(0, 110);
    if (taken.has(summary)) continue;
    taken.add(summary);
    const detail = vague ? `${pick(PEOPLE_NOTES)} asked about it again.` : `${cap(pick(wants))}. ${cap(pain)}.`;
    out.push({ summary, description: `${summary}${/[.!?]$/.test(summary) ? '' : '.'} ${detail}${pick(CLOSERS)}`.trim(), type: rand() < 0.3 ? 'Bug' : 'Story', closed: rand() < 0.4, idea, vague });
  }
  return { ideas, requests: out };
}
