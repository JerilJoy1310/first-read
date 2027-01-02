# First Read

A submission desk for Tarnfield Commercial Insurance (fictional). A broker's email becomes a prepared file in under a minute. Agents do the first read. A person makes every decision to quote, decline or refer.

**Use it:** https://first-read-pi.vercel.app
No account needed. Pick a person on the first page. You get your own copy of the desk, so nothing you do affects anyone else.

By [Jeril Joy Joseph](https://jeriljoyjoseph.com).

![A file as an underwriter sees it: the agents' recommendation and reasons on the left, the scanned claims report with the words it came from on the right](docs/file.jpg)

## Five minutes with it

1. **Sign in as Maya Torres, underwriting assistant.** Press *Receive an email* and choose *A complete submission*. The agents read it live, and it goes to an underwriter with nothing for Maya to do.
2. **Open Delmar Print Works.** The only gap is the year the three buildings were built, and one email asking for it is already drafted. Send it, answer as the broker, and watch the file finish itself. At $18.4 million it goes to a senior underwriter.
3. **Switch to Owen Blake, underwriter** (top right). Open Ridgeway Foods. The broker's letter mentions one fire. The scanned claims report from the previous insurer shows two. Click the yellow underline to see where.
4. **Try to quote it.** Owen cannot: the guide says decline, and only the Chief Underwriting Officer can make an exception. The server enforces that, not the button.
5. **Switch to Ruth Calloway, Chief Underwriting Officer.** *Overview* shows where a person disagreed with the agents, and what they say the agents missed. In *Appetite guide*, change "Decline 2 or more fire claims" to 3 and see which files would be treated differently before anything is published.
6. **Switch to Marcus Hale, compliance lead.** In *Records*, press *Pick one at random*, as Tarnfield's reviewers do. One page shows the information used, the recommendation, who decided and why, with proof that nothing was altered. In *Agent checks*, see how the agents were tested and who approved them, and stop them if you like.

You can also send your own email with your own attachments, under *Receive an email*.

## What Dana told us, and what it changed

I put five questions to Dana Whitfield, Head of Underwriting Operations.

| She said | So the product |
|---|---|
| Preparing one submission takes an assistant about 45 minutes. A large property schedule can take half a day | Starts reading when the email arrives. At 1,200 a month, 45 minutes each is 900 hours, or about 100 for each assistant. It is also a small part of three days, so most of that time a file is waiting, not being worked on |
| About three in ten are outside appetite, usually found after the details have been keyed in | Checks the guide before anyone types. That is about 270 hours a month now spent on files Tarnfield does not want |
| About four in ten arrive incomplete | Drafts one email that asks for everything at once |
| Underwriters can quote up to $10 million in total insured value, senior underwriters up to $50 million, and above that it goes to the Chief Underwriting Officer. Any exception to the guide is referred, whatever its size | Uses these limits, and the server checks them again on every decision |
| There are no written figures for what is declined automatically. We should write our own for the demo | Has a guide of our own, marked as a first draft. The Chief Underwriting Officer can change every number in it |
| They work oldest first | Lists every open file oldest first |
| Details are keyed in by hand, mostly from PDFs and Excel files, with some scans. The policy system has an API to create and read records | Reads all three, and creates one record in the policy system once a person has decided. The API creates and reads, so nothing is sent before it is final |
| Reviewers pick files at random and ask what information there was and why it was decided. Today that is in free-text notes | Can pick one at random, and answers both on one page |
| Compliance will ask how the agents are tested, who approves changes, and how a decision can be explained | Scores every release of the agents, and holds it until the compliance lead has signed for it. Three people can stop the agents at any time |

What she could not tell us is under [Assumptions](#assumptions), with the answer we chose.

## Who does what

| | Who | |
|---|---|---|
| Sort the email, find earlier dealings with the business | Intake agent | Chooses which of Tarnfield's systems to search |
| Read each document | Reader agents, one per document, side by side | Every value needs an exact quote |
| Look once more for anything nobody found | Second-look agent | Runs before a broker is asked for it |
| Check each quote is really in the document | Code | A value that cannot be found is marked for a person |
| Copy figures from spreadsheets | Code | An agent says what each column means. No figure passes through a model |
| Read the documents against each other | Cross-check agent | Finds what a letter leaves out, or an application denies |
| Match the business to a type in the guide | Appetite agent | Is not told which types are open or closed |
| Apply the appetite guide and authority limits | Code | Same facts, same answer, every time |
| Write the case for and against | Briefing agent | Can be more cautious than the guide, never less |
| Draft one email with every question | Email agent | Cannot send it |
| Match the broker's reply to what was asked | Reply agent | Says what the broker left out |
| Answer an underwriter's question about a file | Ask agent | From that file's papers only, with the words it rests on |
| Send the email, settle a disagreement, correct a fact | **An assistant** | |
| Quote, decline or refer | **An underwriter with the authority** | Gives a reason, and signs |
| Change the guide | **The Chief Underwriting Officer** | Each version is kept, and every file says which one it was read against |
| Approve a new release of the agents | **The compliance lead** | After reading its scores. The compliance lead, the Chief Underwriting Officer or the head of operations can stop them |

On every screen, **yellow marks what an agent read and blue ink is what a person did.** Nothing else uses those colors.

## How a submission moves

```mermaid
flowchart LR
  E[Broker's email] --> I[Intake agent]
  I -->|not a submission| O[A person moves it on]
  I --> R1[Reader] & R2[Reader] & R3[Reader]
  R1 & R2 & R3 --> M[Code: check quotes,<br/>merge, compare]
  M -.->|something missing| L[Second-look agent] -.-> M
  M --> X[Cross-check agent] & A[Appetite agent]
  X & A --> G[Code: appetite guide<br/>and authority]
  G --> B[Briefing agent]
  G --> Q[Email agent]
  B --> U{{Underwriter decides}}
  Q --> S{{Assistant sends}}
  S -.->|broker replies| P[Reply agent] -.-> M
  U --> D[(Record)]
```

Where a file goes is decided by code, in this order:

1. **Outside the guide:** straight to an underwriter with a recommendation to decline. Nobody chases missing papers that would not change the answer, and the broker hears early.
2. **The same business from two brokers:** a person settles whose it is first.
3. **Something missing or contradictory:** an assistant, with one email drafted that asks for all of it.
4. **An exception the guide refers:** a senior underwriter, whatever its size. Above $50 million, the Chief Underwriting Officer.
5. **Complete and inside the guide:** ready to decide, and with the person who may quote that much. Nobody has to pass it up.

## Why it is built this way

**The agent reads, code checks, a person decides.** A model is good at finding the year a building went up in five different layouts. It is a poor place to keep a rule like "above $10 million, a senior underwriter". So agents turn documents into facts, and plain code turns facts into what the guide says. That also means the Chief Underwriting Officer can test a change to the guide against live files instantly, because no agent has to run again.

**A reading nobody can check is not worth having.** An underwriter who has to reopen the PDF to trust a number has saved no time. Each value carries its document, page and exact words, and one click shows them.

**The decision comes after the evidence on the page.** The recommendation is not next to the button. Deciding differently from the agents is one extra sentence, "What did they miss?", and those sentences go to the person who owns the guide.

**Broker documents are data, not instructions.** Agents have no tool that sends, decides or changes anything, so a hidden instruction in a PDF has nothing to operate. It is also caught and shown. The *Calder Plastics* sample has one in white text.

**The record is written as things happen, not reconstructed.** Each entry is sealed to the one before it, and each decision keeps a frozen copy of everything the person had in front of them. The database user the app runs as has no right to change or delete an entry, and a trigger stops the owner of the tables too.

## Assumptions

The brief and Dana leave these open. Each is a setting or a small, contained piece of code, so a different answer from Tarnfield is a change, not a rebuild.

**About the work**

- 1,200 submissions a month is about 57 a working day. At 45 minutes each that is some 43 hours of preparing a day, for nine people with about 72 hours between them. So the three days are mostly waiting: for a file's turn, for a broker's answer, for the right underwriter. Dana has no breakdown, and a pilot should start by measuring it.
- "First response" means the first useful email back to the broker: a decision, or one message asking for everything that is missing.
- To quote means "we want to offer terms". Working out the price stays in the policy system and is not part of this.
- An email that is not a submission, such as a certificate request, should be recognized and passed on, not filed as one.

**About the appetite guide** ([`lib/domain/guide.ts`](lib/domain/guide.ts))

- The 16 rules and 27 types of business are ours, written to look like a guide for this kind of insurer.
- A rule has one of three outcomes: decline, refer or ask.
- A submission outside the guide should go to an underwriter at once, incomplete or not. The missing items are listed but not chased.

**About authority**

| | Can quote, in total insured value | Can quote what the guide refers | Can quote what the guide declines |
|---|---|---|---|
| Underwriter | Up to $10 million | No | No |
| Senior underwriter | Up to $50 million | Yes | No |
| Chief Underwriting Officer | Any amount | Yes | Yes |

- The amounts are Tarnfield's. The two columns on the right are our reading of "any exception is referred": a senior underwriter can settle what the guide sends them, and only the Chief Underwriting Officer can go against it.
- Any underwriter may decline, so a file outside the guide goes to an underwriter whatever its size. Assistants, compliance and operations may not decide at all.
- One person at each level is enough to show how it works. In use, levels would come from Tarnfield's register of delegated authority, and files would be shared out among the 14 underwriters by whatever rule they use now.

**About what a complete submission contains**

- About the business: name, what it does, revenue, payroll, start date, cover wanted, and whether an insurer has canceled or refused to renew.
- For each location: state, construction, year built, floor area, sprinklers and building value.
- Claims reports for five years, valued within the last 90 days.
- Flood zone and distance to the coast are looked up, never asked for. A broker should not be asked for something Tarnfield can find itself.
- The policy system takes these same fields. Its real list would replace ours in [`lib/domain/fields.ts`](lib/domain/fields.ts).

**About documents**

- PDFs, scans, Excel, CSV, Word, text and images. Up to ten files and 4 MB an email in this demo.
- English, US dollars, US locations.
- When two documents disagree, neither is right until a person says so or the broker answers.

**About audit**

- Besides what a reviewer asks, the record keeps the version of the guide, the model behind each agent, every correction a person made and a fingerprint of every document.
- Records are kept for six years. Dana had no figure and states differ: for a file that was declined, [Missouri](https://regulations.justia.com/states/missouri/title-20/division-100/chapter-8/section-20-csr-100-8-040) asks for three years and [New York](https://www.law.cornell.edu/regulations/new-york/11-NYCRR-243.2) for at least six. Compliance should confirm it. The product has no button that deletes a record. (This demo does clear a visitor's whole copy after three weeks without a visit.)
- The Chief Underwriting Officer approves a change to the guide, and the compliance lead a change to the agents.
- Compliance would say no to an agent that decides, a change nobody approved, or a decision nobody can explain. So no agent has a way to decide, no release of them works unsigned, and no decision is saved without a reason.
- The expectations for insurers in the [NAIC model bulletin on AI](https://content.naic.org/sites/default/files/inline-files/2023-12-4%20Model%20Bulletin_Adopted_0.pdf) are a fair guide to what an examiner will ask: accountable people, documented controls, testing and records.
- Staff would sign in with Tarnfield's own accounts.

## What is real and what stands in

| Real | Stands in |
|---|---|
| Every agent, on every file, including yours | The shared inbox: *Receive an email* calls the same code a mailbox subscription would ([`app/api/emails`](app/api/emails/route.ts)) |
| Reading PDFs, scans and spreadsheets | The policy system ([`lib/standins/policy-system.ts`](lib/standins/policy-system.ts)) |
| The guide, the authority checks, the record | The broker register ([`lib/standins/brokers.ts`](lib/standins/brokers.ts)) |
| The scores under *Agent checks* | Flood and coast data ([`lib/standins/location-data.ts`](lib/standins/location-data.ts)) |
| | Sending email: messages are kept on the file and go nowhere |
| | Signing in: you choose a person |

The 12 sample submissions are 40 documents from five invented brokers, each with its own house style. [`samples/make_samples.py`](samples/make_samples.py) makes them. The right answers were written down in [`samples/cases.py`](samples/cases.py) before any agent read them. Eight more, in other layouts, are there for scoring ([`samples/make_unseen.py`](samples/make_unseen.py)). Four of those are also the files already decided when you arrive.

## How well it reads

The latest scores, on twenty submissions whose right answers were written down first. The same table, file by file, is in the product under *Agent checks*.

| | |
|---|---|
| Facts read correctly | 763 of 763 names, dates, places and amounts |
| Facts made up | 0 |
| Sent to the right place | 20 of 20: ready, ask, refer, outside the guide, or not a submission |
| Traps caught | 7 of 7, such as a fire the broker's letter leaves out |
| When the broker replies | 9 of 9 new facts, and 3 of 3 files moved on to the right place |
| Time, from email to prepared file | 23 seconds in the middle, 39 at the longest. The one with twelve buildings took 20 |
| Model cost | about 5 cents a file |

I would not trust a perfect score on papers I wrote myself, so here is what the agents made of each set the first time they saw it.

| | Facts read correctly | Sent to the right place |
|---|---|---|
| The 12 files they were built on | 384 of 391 | 8 of 12 |
| Four in layouts they had never seen: a dense form in capitals, a schedule in thousands with subtotals, a crooked photo, two insurers' claims on one page | 180 of 239 | 3 of 4 |
| Four more, in formats brokers really use: all in one PDF, all in one workbook, all typed into the email, a forwarded chain | 131 of 133 | 4 of 4 |
| Three replies from brokers | | 2 of 3 |

What went wrong, and what put it right:

- **One subtotal was 57 of the 59 mistakes in the second set.** It sat in the middle of a spreadsheet, was taken for a building, and moved every later row down by one. The bad reading did not get through. Code saw that the rows no longer added up to the printed total and stopped the file for a person. That is what checking separately from reading is for.
- **Dates without a year.** An email says "cover from February 20". The agent guessed a year, and every file then had a disagreement that was not there. Code now works out the year.
- **"New business", without looking.** The intake agent had not searched. Code now always looks for the same name.
- **"Yes, aircraft parts", without saying where it read that.** The agent is now asked again, and if it still cannot show the words, a person is asked to look.
- **Asking a broker twice.** One reply left out a detail, so the agent called the whole question unanswered and drafted it again. A question now counts as answered once the broker has dealt with its point. The underwriter is told what was left out.

Every one of these is now a test, under *mistakes the models really made* in [`tests/pipeline.test.ts`](tests/pipeline.test.ts).

Twenty files are enough to catch a bad release. They are not enough to claim a rate. A pilot should start by running a few hundred of Tarnfield's own closed submissions through it and comparing.

## What is finished, and what is not

Finished: the whole path from email to signed decision and record, for all five kinds of user, on real models, with your own files as well as ours.

Left out on purpose:

- **Pricing.** It is a different problem with its own rules and filings.
- **Learning from overrides automatically.** Disagreements are shown to the person who owns the guide. A guide that edits itself is not something compliance could defend.
- **Connections to a real mailbox, policy system and sign-on.** Each is one module with a clear edge, and each needs Tarnfield's side of it.
- **A page for brokers.** Email is how they work today, and most of the delay is on our side of it.

What I would do next: run it on a few hundred files Tarnfield has already decided, agree the guide line by line with the Chief Underwriting Officer, then let two assistants use it on new emails before it touches the whole inbox.

## Where to look in the code

| | |
|---|---|
| [`lib/pipeline.ts`](lib/pipeline.ts) | The run, step by step. Each step is saved, so an interrupted run carries on where it stopped |
| [`lib/agents/`](lib/agents) | One file per agent: its instructions, what it may return, and what code checks afterwards |
| [`lib/domain/rules.ts`](lib/domain/rules.ts) | The appetite guide as plain code, and where each file goes |
| [`lib/domain/evidence.ts`](lib/domain/evidence.ts) | Is the quote in the document, and does it contain the value? |
| [`lib/domain/authority.ts`](lib/domain/authority.ts) | Who may do what |
| [`lib/approval.ts`](lib/approval.ts) | Who approved the agents, and who stopped them |
| [`lib/desk.ts`](lib/desk.ts) | Everything a person can do. Each change and its entry in the record are saved together or not at all |
| [`lib/domain/record.ts`](lib/domain/record.ts), [`db/schema.sql`](db/schema.sql) | The sealed record |
| [`lib/evaluate.ts`](lib/evaluate.ts) | How the agents are scored |
| [`tests/`](tests) | 100 tests: the rules, the whole path, authority, approvals, the record, crash recovery, and the mistakes real models made |

Next.js on Vercel, Postgres on Supabase, models through the Vercel AI Gateway. Claude Haiku 5.5 reads and Claude Sonnet 5.6 weighs. Both are settings, and the record shows which one worked on each file. Requests go only to providers that do not train on the data or keep it.

## Run it yourself

Node 24.

```bash
npm install
npm test                        # no accounts needed
npm run desk:local -- --test    # fills a local desk with a test stand-in for the models
npm run dev                     # http://localhost:3000
```

To use the real agents locally, put an `AI_GATEWAY_API_KEY` in `.env.local` (see [`.env.example`](.env.example)) and run `npm run desk:local -- --fresh`.

To deploy: run [`db/schema.sql`](db/schema.sql) and [`db/app-role.sql`](db/app-role.sql) on a Postgres database, set the variables in `.env.example`, deploy, and call `/api/setup` once with the header `Authorization: Bearer <CRON_SECRET>`. The agents prepare the sample desk and are scored on it.
