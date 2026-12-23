# WorkBookmarklets

Browser bookmarklets used by staff inside the Konnect CRM. The main tools are:

- `SLA-Manager.js` runs on Konnect Manager. It lists SLA and Pending leads, exports them for the Lead Checker and imports its results back onto the lead cards.
- `Konnect-Lead-Checker.js` runs on Konnect Live. It takes the pasted batch, finds each lead, classifies its Initial Notes into six tiers and sends the results back. Post Closure leads get no tier: they are only ever "send back through" or "check: needs contact?".
- `Lead-Reset.js` (Lead Re setup) runs on the agent desktop. It takes the National check's Re setup leads and adds each one back as a new lead, then parks the call; on a customer already open (an inbound, say) it sets a chosen closed lead up again and stops in the new lead. Re setup never presses Finished. The same panel has two runs that do press Finished: Post Closure (opens each "send back through" lead from Parked Calls, types the Konnect Notes `cad`/`cah` shorthand in Post Closure Notes and sets Customer Hub Team > No Opportunity > Catch All; its Parked Calls are checked on the Lead Checker through SLA Manager, which holds the only Konnect Live link) and Email Only (works the Email Only leads SLA Manager recorded as assigned, by its runs or seen on the lists, as they present: Reject, Update Outcomes, `eo` in Call Notes, Customer Hub Team > Ongoing > Email Only Lead. A lead it cannot place is read again once open; one not recorded whose open lead has an email and no number is worked only when the owner says so).
  The Send through tab works the owner's own no call leads (the Lead Checker's tier 6, not Post Closure) as they present or from Parked Calls: Update Outcomes, then Customer Hub Team > Ongoing > Defer to Site or In Progress with Dealer. Anything it is unsure of stops for the owner's choice. SLA Manager records these leads and who holds them in shared storage.
- `Work-Tools.js` is one bookmark that loads the right tools for the page: the three above, plus Konnect Notes and Reg Check on the agent desktop. Reg Check is not loaded automatically anywhere else, as its pop up blocks the automatic runs. The Konnect Tools bookmark other staff use is separate and must stay unchanged.
- `Konnect-Notes.js` runs on the agent desktop. It inserts call-note phrases and has the Booking Builder (Alt+B), which writes the booking block into Call Notes using the wording rules in `Konnect-Booking-Engine.js`. The booking system (the Booking Builder, the inbound Customer step and the booking sheet row) only loads for the owner, through the flag Work Tools sets. Everyone else gets the call notes only, which includes setting the call outcome from a voicemail or no answer note.

## How the tools talk to each other

- Konnect Live only answers the tab that opened it, so SLA Manager holds the one link to the Lead Checker (postMessage, every batch carries an id). Send and "Open Konnect Live" in SLA Manager open that tab.
- Konnect Manager and the agent desktop are the same site in separate tabs. Lead Re setup asks SLA Manager for a check, and reads its progress, the link state and the Post Closure results, through shared localStorage. The key names are constants with the same name in both files.
- SLA Manager can ask the Lead Checker to open one customer (from the control behind a lead card's initials), and the Lead Checker sends each review decision back as it is made. Lead Re setup records its own decisions in shared storage, and SLA Manager's "Copy review decisions" gathers both.
- Konnect Notes records each diary booking it makes in shared storage. A few minutes later SLA Manager asks the Lead Checker to read that customer's timeline (`workTools:verify`, answered by `workTools:verified`) for the appointment, its outcome and the send to the dealership, and lists the results under Bookings.
- Stuck leads (in an agent's queue but not presenting: unassigned on a list, passed over, or refused with Konnect's "already in a queue" notice) are found by SLA Manager when it reads Queue by Agent or assigns, listed under Stuck in Today with their details, and kept out of assign runs. They are shared in storage, and Lead Re setup's Stuck tab opens one on the agent desktop: a search under New Manual Outbound Call, then Select, and it stops there.
- Remove from diary under Bookings takes two steps (`workTools:unbook`, answered by `workTools:unbooked`). The Lead Checker first finds the appointment in the Konnect Live Diary by dealer, day, time and name, and changes nothing. Only the owner's Cancel this appointment then sends `step: 'cancel'` with the diary ID found, and the Lead Checker cancels only that same appointment. Anything unclear (no match, two matches, a window asking for a reason) is refused or left for the owner.
- Each tool's Clear & Stop clears only its own data. Customer data in storage is kept for one shift (12 hours).
- The agent desktop page must never be reloaded by a tool.

## How the tools are released

Each bookmarklet in `Bookmarklets.txt` fetches its script from the `main` branch on every click. **`main` is production**: anything on it is live for every user straight away. The tools are built, so minor edits go straight to `main` once the checks below pass.

## Checks before every push

```sh
node tests/run-self-tests.mjs
node --check SLA-Manager.js && node --check Konnect-Lead-Checker.js && node --check Lead-Reset.js
node tests/booking-engine.test.js
node --check Konnect-Notes.js && node --check Konnect-Booking-Engine.js
node --check Work-Tools.js && node --check Reg-Check.js
```

Where Playwright with Chromium is available, also run the browser suites for whatever you changed (each is `node tests/<name>.e2e.mjs`):

- `lead-reset` and `desk-runs`: Lead Re setup (Re setup, Post Closure, Email Only) on mock agent desktop pages in `tests/agent-desktop-mock/`.
- `sla-link` and `sla-panel`: SLA Manager's side of the link and its panel.
- `lead-checker-link` and `lead-checker-open`: the Lead Checker's side of the link, its run controls and opening a customer from their initials, on `tests/konnect-live-mock/`.
- `lead-checker-diary`: Remove from diary on the mock Diary in `tests/konnect-live-mock/live.html`, with look-alike appointments around the one to cancel.
- `konnect-notes`: the real Konnect Notes script on `tests/konnect-notes-mock/`.
- `link-all`: the three real scripts linked together on their real addresses. Run it after any change to the link.

The runner loads the tools with a minimal DOM stub, runs every built-in self-test and checks that the values shared between the files still match. Any failure exits non-zero.

## Rules

- Never commit real customer data. Test fixtures use fictional values only: `07700 900xxx` phone numbers, `example.com` emails, `AB12CDE` style registrations and `00Qa200000EXAMPLE` lead IDs.
- Do not log customer data to the console outside the debug flag.
- Keep the TSV handoff headers in step on both sides. The shared-contract check in the test runner fails if they drift.
- Comments explain non-obvious decisions in a line or two. Change history belongs in Git and Notion.
- Plain English, no em dashes, in UI text and comments.
