#!/usr/bin/env node
// Browser tests for Remove from diary on the Lead Checker's side: SLA
// Manager asks it to find a booking in the Konnect Live Diary, then to
// cancel that same appointment. Runs against the mock Diary in
// tests/konnect-live-mock/live.html, with look-alike appointments around
// the booking so a wrong one would be caught. Fictional data only. Needs
// Playwright with Chromium. Run from the repo root:
//
//   node tests/lead-checker-diary.e2e.mjs
//
// Exit 1 on any failure.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';

const here = dirname(fileURLToPath(import.meta.url));
const script = readFileSync(join(here, '..', 'Konnect-Lead-Checker.js'), 'utf8');
const livePage = readFileSync(join(here, 'konnect-live-mock', 'live.html'), 'utf8');
const managerPage = readFileSync(join(here, 'konnect-live-mock', 'manager.html'), 'utf8');

async function loadPlaywright() {
  try { return await import('playwright'); } catch {}
  const globalRoot = execSync('npm root -g', { encoding: 'utf8' }).trim();
  return createRequire(join(globalRoot, 'noop.js'))('playwright');
}
const { chromium } = await loadPlaywright();

let failures = 0;
let passes = 0;
function check(name, ok, detail) {
  if (ok) { passes++; console.log(`pass  ${name}`); }
  else { failures++; console.log(`FAIL  ${name}${detail !== undefined ? `\n      got: ${JSON.stringify(detail)}` : ''}`); }
}

const browser = await chromium.launch();

// The appointments around the booking: the same surname with another
// initial at the same time, the customer at another dealer, on another day
// and an hour later with someone else.
const APPOINTMENTS = [
  { id: 9001, dealer: 'Preston', date: '2026-12-14', time: '14:00', person: 'Sam Tester', name: 'Mr J Example', type: 'Face To Face', status: 1 },
  { id: 9002, dealer: 'Preston', date: '2026-12-14', time: '14:00', person: 'Alex Other', name: 'Mrs K Example', type: 'Test Drive', status: 1 },
  { id: 9003, dealer: 'Crawley', date: '2026-12-14', time: '14:00', person: 'Pat Seller', name: 'Mr J Example', type: 'Face To Face', status: 1 },
  { id: 9004, dealer: 'Preston', date: '2026-12-15', time: '14:00', person: 'Sam Tester', name: 'Mr J Example', type: 'Face To Face', status: 1 },
  { id: 9005, dealer: 'Preston', date: '2026-12-14', time: '15:00', person: 'Alex Other', name: 'Mr J Example', type: 'Phone Call', status: 1 },
  { id: 9006, dealer: 'Preston', date: '2026-12-14', time: '10:00', person: 'Alex Other', name: 'Ms R Longbook', type: 'Test Drive', status: 1, length: 60 }
];
const BOOKING = { name: 'Jo Example', fullName: 'Mr Jo Example', dealer: 'Preston', diaryDealer: 'Stellantis &You Preston', year: 2026, month: 12, day: 14, time: '14:00', type: 'Face To Face', person: 'Sam Tester', appointmentId: '' };

async function openLinked() {
  const context = await browser.newContext({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 });
  await context.route('**/*', (route) => {
    const url = route.request().url();
    if (url.startsWith('https://carbot.ai/konnectlive')) return route.fulfill({ contentType: 'text/html', body: livePage });
    if (url.startsWith('https://konnectonlineservices.co.uk')) return route.fulfill({ contentType: 'text/html', body: managerPage });
    return route.abort();
  });
  const manager = await context.newPage();
  await manager.goto('https://konnectonlineservices.co.uk/manager');
  const [live] = await Promise.all([context.waitForEvent('page'), manager.evaluate(() => { window.live = window.open('https://carbot.ai/konnectlive/'); })]);
  await live.waitForLoadState();
  await live.bringToFront();
  const errors = [];
  live.on('pageerror', (e) => errors.push(e.message));
  live.on('dialog', (d) => { live.__dialogs = (live.__dialogs || 0) + 1; d.dismiss(); });
  await live.addScriptTag({ content: script });
  await live.waitForTimeout(300);
  await live.evaluate((appointments) => {
    window.mock.diary.appointments = appointments.map((a) => Object.assign({}, a));
    window.mock.diary.state.dealer = 'Crawley';
  }, APPOINTMENTS);
  let count = 0;
  const t = {
    live, errors,
    msgs: (type) => manager.evaluate((x) => window.msgs.filter((m) => m.type === `workTools:${x}`), type),
    ask: async (message, timeout = 60000) => {
      const id = `d${++count}`;
      await manager.evaluate((m) => window.send(m), Object.assign({ type: 'workTools:unbook', id }, message));
      const startedAt = Date.now();
      while (Date.now() - startedAt < timeout) {
        const hit = (await t.msgs('unbooked')).find((m) => m.id === id);
        if (hit) return hit;
        await live.waitForTimeout(100);
      }
      return null;
    },
    diary: () => live.evaluate(() => ({ cancelled: window.mock.diary.cancelled.slice(), left: window.mock.diary.appointments.map((a) => a.id), dealer: window.mock.diary.state.dealer, hash: location.hash, popovers: document.querySelectorAll('.popover').length, dialogs: document.querySelectorAll('.modal.diary-dialog').length, busy: window.__klcShared.stepBusy })),
    set: (values) => live.evaluate((v) => Object.assign(window.mock.diary, v), values),
    close: () => context.close()
  };
  return t;
}

// ------------------------------------------------------------------
// 1. Find, then cancel: the right one among look-alikes, from another
//    dealer and day.
// ------------------------------------------------------------------
{
  const t = await openLinked();
  const found = await t.ask({ step: 'find', booking: BOOKING });
  let d = await t.diary();
  check('find: the booking is found, with what Konnect shows for it', found && found.ok === true && found.found === true && found.removed === false && found.diaryId === '9001'
    && found.shown && found.shown.time === '14:00' && found.shown.person === 'Sam Tester' && found.shown.name === 'Mr J Example' && found.shown.dealer === 'Preston', found);
  check('find: the words say who, when, where and with whom', found && found.text === 'Found Mr J Example at 14:00 on Mon 14 Dec in the Preston diary, with Sam Tester, Face To Face.', found && found.text);
  check('find: nothing was cancelled, the Diary is on Preston and the lock was let go', d.cancelled.length === 0 && d.dealer === 'Preston' && /vipEventDiary/.test(d.hash) && !d.busy, d);
  const outlined = await t.live.evaluate(() => Array.from(document.querySelectorAll('td[ng-click^="SelectTimeSlot"]')).filter((td) => td.style.outline).map((td) => td.__scope.item.AppointmentID));
  check('find: only its box is marked on the page', JSON.stringify(outlined) === '[9001]', outlined);

  const stale = await t.ask({ step: 'cancel', booking: BOOKING, diaryId: '1234' });
  d = await t.diary();
  check('cancel for a different appointment from the one found: refused, nothing cancelled', stale && stale.ok === false && stale.removed === false && /not the one found before/.test(stale.text) && d.cancelled.length === 0, [stale, d]);

  const removed = await t.ask({ step: 'cancel', booking: BOOKING, diaryId: '9001' });
  d = await t.diary();
  check('cancel: removed, and only that appointment', removed && removed.ok === true && removed.removed === true && JSON.stringify(d.cancelled) === '[9001]' && d.left.join() === '9002,9003,9004,9005,9006', [removed, d]);
  check('cancel: says what was removed', removed && removed.text === 'Removed from the diary: Mr J Example at 14:00 on Mon 14 Dec in the Preston diary, with Sam Tester, Face To Face.', removed && removed.text);
  check('cancel: the actions window is closed and the lock let go', d.popovers === 0 && !d.busy, d);

  const again = await t.ask({ step: 'find', booking: BOOKING });
  check('after removal it is no longer found, and the one an hour later is named', again && again.ok === false && again.found === false && again.text === 'Jo Example is not at 14:00 on Mon 14 Dec in the Preston diary: Konnect has them at 15:00. Remove it by hand if that is the one. Nothing was removed.', again && again.text);
  check('each request is answered once', (await t.msgs('unbooked')).length === 4, (await t.msgs('unbooked')).length);
  check('no page errors', t.errors.length === 0, t.errors);
  await t.close();
}

// ------------------------------------------------------------------
// 2. Look-alikes that cannot be told apart, and the ways it refuses.
// ------------------------------------------------------------------
{
  const t = await openLinked();
  await t.live.evaluate(() => { window.mock.diary.appointments.find((a) => a.id === 9002).name = 'Mr J Example'; });
  const noPerson = Object.assign({}, BOOKING, { person: '', type: '' });
  const two = await t.ask({ step: 'find', booking: noPerson });
  check('two of the same name at that time and nothing to tell them apart: refused', two && two.ok === false && two.found === false && /There are 2 appointments for Jo Example at 14:00/.test(two.text) && /Nothing was removed\.$/.test(two.text), two && two.text);
  const byPerson = await t.ask({ step: 'find', booking: BOOKING });
  check('the person it was booked with tells them apart', byPerson && byPerson.ok === true && byPerson.diaryId === '9001', byPerson);
  const byType = await t.ask({ step: 'find', booking: Object.assign({}, noPerson, { type: 'Test Drive' }) });
  check('or its type', byType && byType.ok === true && byType.diaryId === '9002', byType);
  const byNumber = await t.ask({ step: 'find', booking: Object.assign({}, noPerson, { appointmentId: '9002' }) });
  check('or Konnect\'s appointment number', byNumber && byNumber.ok === true && byNumber.diaryId === '9002', byNumber);

  const nobody = await t.ask({ step: 'find', booking: Object.assign({}, BOOKING, { name: 'Pat Nobody', fullName: '' }) });
  check('nobody of that name: it may already be removed', nobody && nobody.ok === false && nobody.text === 'Pat Nobody is not at 14:00 on Mon 14 Dec in the Preston diary. It may already have been removed. Nothing was removed.', nobody && nobody.text);
  const noDealer = await t.ask({ step: 'find', booking: Object.assign({}, BOOKING, { dealer: 'Croydon', diaryDealer: 'Stellantis &You Croydon' }) });
  check('a dealer not in the list: refused', noDealer && noDealer.ok === false && /Croydon was not found in the Diary's dealer list/.test(noDealer.text), noDealer && noDealer.text);
  const noTime = await t.ask({ step: 'cancel', booking: Object.assign({}, BOOKING, { time: '' }), diaryId: '9001' });
  check('a booking without a time is refused before the page is touched', noTime && noTime.ok === false && noTime.text === 'No appointment time was given. Nothing was removed.', noTime && noTime.text);

  const longBox = await t.ask({ step: 'find', booking: Object.assign({}, BOOKING, { name: 'Rae Longbook', fullName: 'Ms Rae Longbook', time: '10:00', person: 'Alex Other', type: 'Test Drive' }) });
  check('an hour-long appointment (one wide box) is found at its start time', longBox && longBox.ok === true && longBox.diaryId === '9006' && longBox.shown.time === '10:00', longBox);

  await t.set({ wrongPopover: true });
  const wrong = await t.ask({ step: 'cancel', booking: BOOKING, diaryId: '9001' });
  let d = await t.diary();
  check('an actions window for another appointment: nothing pressed', wrong && wrong.ok === false && wrong.removed === false && /different appointment/.test(wrong.text) && d.cancelled.length === 0 && d.popovers === 0, [wrong, d]);
  await t.set({ wrongPopover: false, cancelMode: 'stays' });
  const stays = await t.ask({ step: 'cancel', booking: BOOKING, diaryId: '9001' });
  d = await t.diary();
  check('Konnect does nothing: said so, not called removed', stays && stays.ok === false && stays.removed === false && /still in the Diary/.test(stays.text) && d.left.includes(9001), [stays, d]);
  check('no page errors', t.errors.length === 0, t.errors);
  await t.close();
}

// ------------------------------------------------------------------
// 3. What Konnect may do after Cancel Appointment.
// ------------------------------------------------------------------
{
  const t = await openLinked();
  await t.set({ cancelMode: 'confirm' });
  const sure = await t.ask({ step: 'cancel', booking: BOOKING, diaryId: '9001' });
  let d = await t.diary();
  check('an "are you sure" window gets its Yes, and the appointment goes', sure && sure.removed === true && JSON.stringify(d.cancelled) === '[9001]' && d.dialogs === 0, [sure, d]);

  await t.set({ cancelMode: 'native' });
  const native = await t.ask({ step: 'cancel', booking: Object.assign({}, BOOKING, { time: '15:00', person: 'Alex Other', type: 'Phone Call' }), diaryId: '9005' });
  d = await t.diary();
  check('a browser "are you sure" box is answered yes without showing', native && native.removed === true && d.cancelled.includes(9005) && !t.live.__dialogs, [native, d, t.live.__dialogs]);
  check('and the page\'s own confirm is put back afterwards', await t.live.evaluate(() => /native code/.test(String(window.confirm))));

  await t.set({ cancelMode: 'reason' });
  const reason = await t.ask({ step: 'cancel', booking: Object.assign({}, BOOKING, { name: 'Rae Longbook', fullName: 'Ms Rae Longbook', time: '10:00', person: 'Alex Other', type: 'Test Drive' }), diaryId: '9006' });
  d = await t.diary();
  check('a window wanting a reason is left for the owner, untouched', reason && reason.ok === false && reason.removed === false && reason.hand === true && /asking for more before it cancels/.test(reason.text) && /Why is the appointment being cancelled/.test(reason.text) && d.dialogs === 1 && !d.cancelled.includes(9006), [reason, d]);
  await t.live.evaluate(() => document.querySelectorAll('.modal.diary-dialog').forEach((m) => m.remove()));

  await t.set({ cancelMode: 'status' });
  const status = await t.ask({ step: 'cancel', booking: Object.assign({}, BOOKING, { day: 15 }), diaryId: '9004' });
  d = await t.diary();
  check('kept in the Diary but shown as cancelled: said so', status && status.removed === true && /now shows .* as cancelled/.test(status.text) && d.cancelled.includes(9004), [status, d]);
  check('no page errors', t.errors.length === 0, t.errors);
  await t.close();
}

// ------------------------------------------------------------------
// 4. Getting to the day: another month by the date picker, and a day at
//    a time when the picker will not open.
// ------------------------------------------------------------------
{
  const t = await openLinked();
  await t.live.evaluate(() => window.mock.diary.appointments.push({ id: 9100, dealer: 'Sale', date: '2027-01-05', time: '09:30', person: 'Lee Saleperson', name: 'Mr J Example', type: 'Test Drive', status: 1 }));
  const nextYear = await t.ask({ step: 'find', booking: Object.assign({}, BOOKING, { dealer: 'Sale', diaryDealer: '', year: 2027, month: 1, day: 5, time: '9:30', person: '', type: '' }) });
  check('the next month and year by the date picker, and Sale not taken from another name', nextYear && nextYear.ok === true && nextYear.diaryId === '9100' && /Tuesday Jan 5th/.test(nextYear.shown.day), nextYear);
  await t.set({ brokenPicker: true });
  const stepped = await t.ask({ step: 'find', booking: BOOKING });
  check('with no date picker, a day at a time with Previous Day', stepped && stepped.ok === true && stepped.diaryId === '9001' && /Monday Dec 14th/.test(stepped.shown.day), stepped);
  check('no page errors', t.errors.length === 0, t.errors);
  await t.close();
}

await browser.close();
console.log(`\n${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
