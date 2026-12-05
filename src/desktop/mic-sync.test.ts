import { test } from "node:test";
import assert from "node:assert/strict";
import {
  createLatestRunner,
  createMicSwitch,
  createMicSync,
  createPageCapture,
  createStartGate,
  shouldOpenMic,
  type PageCaptureState,
  startThenSend,
  type MicHandle,
} from "./mic-sync.ts";

type Request = {
  give(): void;
  fail(): void;
  handle: MicHandle & { started: boolean; closed: boolean };
};

function fakeMic(): {
  requests: Request[];
  open(): Promise<MicHandle>;
} {
  const requests: Request[] = [];
  return {
    requests,
    open() {
      return new Promise((resolve, reject) => {
        const handle = {
          started: false,
          closed: false,
          start() {
            handle.started = true;
          },
          close() {
            handle.closed = true;
          },
        };
        requests.push({
          give: () => resolve(handle),
          fail: () => reject(new Error("blocked")),
          handle,
        });
      });
    },
  };
}

const settle = (): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, 0));

test("Start, Stop, Start while the mic is opening ends with the mic on", async () => {
  const fake = fakeMic();
  let listening = true;
  const mic = createMicSync({
    wanted: () => listening,
    open: fake.open,
    onBlocked() {},
  });
  mic.sync();
  listening = false;
  mic.sync();
  listening = true;
  mic.sync();
  fake.requests[0]?.give();
  await settle();
  assert.equal(fake.requests[0]?.handle.closed, true);
  assert.equal(fake.requests.length, 2);
  fake.requests[1]?.give();
  await settle();
  assert.equal(mic.isOpen(), true);
  assert.equal(fake.requests[1]?.handle.started, true);
});

test("a mic that opens after Stop is closed and never started", async () => {
  const fake = fakeMic();
  let listening = true;
  const mic = createMicSync({
    wanted: () => listening,
    open: fake.open,
    onBlocked() {},
  });
  mic.sync();
  listening = false;
  mic.sync();
  fake.requests[0]?.give();
  await settle();
  assert.equal(mic.isOpen(), false);
  assert.equal(fake.requests[0]?.handle.started, false);
  assert.equal(fake.requests[0]?.handle.closed, true);
  assert.equal(fake.requests.length, 1);
});

test("a blocked mic reports once and does not retry on its own", async () => {
  const fake = fakeMic();
  let listening = true;
  let blocked = 0;
  const mic = createMicSync({
    wanted: () => listening,
    open: fake.open,
    onBlocked() {
      blocked += 1;
      listening = false;
    },
  });
  mic.sync();
  fake.requests[0]?.fail();
  await settle();
  assert.equal(blocked, 1);
  assert.equal(fake.requests.length, 1);
  assert.equal(mic.isOpen(), false);
});

test("audio setup failing after the mic opens closes it, reports once, and waits for the next Start", async () => {
  const fake = fakeMic();
  let blocked = 0;
  const mic = createMicSync({
    wanted: () => true,
    open: fake.open,
    onBlocked() {
      blocked += 1;
    },
  });
  mic.sync();
  const first = fake.requests[0];
  assert.ok(first);
  first.handle.start = () => {
    throw new Error("audio setup failed");
  };
  first.give();
  await settle();
  mic.sync();
  await settle();
  assert.equal(first.handle.closed, true);
  assert.equal(fake.requests.length, 1);
  assert.equal(blocked, 1);
  assert.equal(mic.isOpen(), false);
});

function fakeMicWithIds(ids: string[]): ReturnType<typeof fakeMic> {
  const fake = fakeMic();
  const open = fake.open;
  let next = 0;
  return {
    requests: fake.requests,
    open: () => {
      const promise = open();
      const request = fake.requests.at(-1);
      if (request) Object.assign(request.handle, { deviceId: ids[next++] });
      return promise;
    },
  };
}

test("a USB mic unplug closes it, shows a note, reopens another mic, then clears the note", async () => {
  const fake = fakeMicWithIds(["usb", "builtin"]);
  const notes: string[] = [];
  const mic = createMicSync({
    wanted: () => true,
    open: fake.open,
    onBlocked: () => assert.fail("a mic is still there"),
    onStatus: (note) => notes.push(note),
  });
  mic.sync();
  fake.requests[0]?.give();
  await settle();
  mic.handleTrackEnded(fake.requests[0]?.handle);
  assert.equal(fake.requests[0]?.handle.closed, true);
  assert.equal(fake.requests.length, 2);
  fake.requests[1]?.give();
  await settle();
  assert.equal(mic.isOpen(), true);
  assert.equal(fake.requests[1]?.handle.started, true);
  assert.deepEqual(notes, [
    "Microphone unplugged. Switching to another mic…",
    "",
  ]);
});

test("an old stream ending after a swap or Stop is ignored", async () => {
  const fake = fakeMicWithIds(["usb", "builtin"]);
  let listening = true;
  const mic = createMicSync({
    wanted: () => listening,
    open: fake.open,
    onBlocked() {},
  });
  mic.sync();
  fake.requests[0]?.give();
  await settle();
  mic.handleDeviceChange(["builtin"], "usb");
  fake.requests[1]?.give();
  await settle();
  mic.handleTrackEnded(fake.requests[0]?.handle);
  assert.equal(fake.requests.length, 2);
  listening = false;
  mic.sync();
  mic.handleTrackEnded(fake.requests[1]?.handle);
  mic.handleTrackEnded();
  await settle();
  assert.equal(fake.requests.length, 2);
});

test("the saved USB mic plugged back in while on a fallback mic is switched back to", async () => {
  const fake = fakeMicWithIds(["builtin", "usb"]);
  const notes: string[] = [];
  const mic = createMicSync({
    wanted: () => true,
    open: fake.open,
    onBlocked() {},
    onStatus: (note) => notes.push(note),
  });
  mic.sync();
  fake.requests[0]?.give();
  await settle();
  mic.handleDeviceChange(["builtin", "usb"], "usb");
  assert.equal(fake.requests[0]?.handle.closed, true);
  fake.requests[1]?.give();
  await settle();
  assert.equal(mic.isOpen(), true);
  assert.deepEqual(notes, ["Saved microphone is back. Switching to it…", ""]);
});

test("an unrelated USB change while the saved mic is healthy changes nothing", async () => {
  const fake = fakeMicWithIds(["usb"]);
  const notes: string[] = [];
  const mic = createMicSync({
    wanted: () => true,
    open: fake.open,
    onBlocked() {},
    onStatus: (note) => notes.push(note),
  });
  mic.sync();
  fake.requests[0]?.give();
  await settle();
  mic.handleDeviceChange(["usb", "webcam-mic", "headset"], "usb");
  mic.handleDeviceChange(["usb"], "");
  await settle();
  assert.equal(fake.requests.length, 1);
  assert.equal(fake.requests[0]?.handle.closed, false);
  assert.deepEqual(notes, []);
});

test("a device change that removes the open mic reopens; while stopped it does nothing", async () => {
  const fake = fakeMicWithIds(["usb", "builtin"]);
  let listening = true;
  const mic = createMicSync({
    wanted: () => listening,
    open: fake.open,
    onBlocked() {},
  });
  mic.handleDeviceChange(["builtin"], "usb");
  assert.equal(fake.requests.length, 0);
  mic.sync();
  fake.requests[0]?.give();
  await settle();
  mic.handleDeviceChange(["builtin"], "usb");
  assert.equal(fake.requests[0]?.handle.closed, true);
  assert.equal(fake.requests.length, 2);
  listening = false;
  fake.requests[1]?.give();
  await settle();
  assert.equal(fake.requests[1]?.handle.closed, true);
  assert.equal(mic.isOpen(), false);
});

test("an unplug with no mic left pauses through onBlocked and clears the swap note", async () => {
  const fake = fakeMicWithIds(["usb"]);
  const notes: string[] = [];
  let blocked = 0;
  const mic = createMicSync({
    wanted: () => true,
    open: fake.open,
    onBlocked: () => (blocked += 1),
    onStatus: (note) => notes.push(note),
  });
  mic.sync();
  fake.requests[0]?.give();
  await settle();
  mic.handleTrackEnded();
  fake.requests[1]?.fail();
  await settle();
  assert.equal(blocked, 1);
  assert.equal(mic.isOpen(), false);
  assert.equal(fake.requests.length, 2);
  assert.deepEqual(notes, [
    "Microphone unplugged. Switching to another mic…",
    "",
  ]);
});

test("the saved USB mic plugged back in while a fallback mic is still opening is switched back to", async () => {
  const fake = fakeMicWithIds(["usb", "builtin", "usb"]);
  const notes: string[] = [];
  const mic = createMicSync({
    wanted: () => true,
    open: fake.open,
    onBlocked() {},
    onStatus: (note) => notes.push(note),
  });
  mic.sync();
  fake.requests[0]?.give();
  await settle();
  mic.handleDeviceChange(["builtin"], "usb");
  // the fallback is still opening when the saved mic comes back
  mic.handleDeviceChange(["builtin", "usb"], "usb");
  fake.requests[1]?.give();
  await settle();
  assert.equal(fake.requests[1]?.handle.closed, true);
  assert.equal(fake.requests.length, 3);
  fake.requests[2]?.give();
  await settle();
  assert.equal(fake.requests[2]?.handle.started, true);
  assert.equal(mic.isOpen(), true);
  assert.deepEqual(notes, [
    "Microphone unplugged. Switching to another mic…",
    "",
    "Saved microphone is back. Switching to it…",
    "",
  ]);
});

test("Stop during a mic swap clears the swap note and opens nothing", async () => {
  const fake = fakeMicWithIds(["usb", "builtin"]);
  const notes: string[] = [];
  let listening = true;
  const mic = createMicSync({
    wanted: () => listening,
    open: fake.open,
    onBlocked: () => assert.fail("nothing was blocked"),
    onStatus: (note) => notes.push(note),
  });
  mic.sync();
  fake.requests[0]?.give();
  await settle();
  mic.handleTrackEnded(fake.requests[0]?.handle);
  listening = false;
  mic.sync();
  assert.deepEqual(notes, [
    "Microphone unplugged. Switching to another mic…",
    "",
  ]);
  fake.requests[1]?.give();
  await settle();
  assert.equal(fake.requests[1]?.handle.closed, true);
  assert.equal(mic.isOpen(), false);
  assert.equal(notes.length, 2);
});

test("a saved mic of default or communications never forces a switch back", async () => {
  const fake = fakeMicWithIds(["usb"]);
  const notes: string[] = [];
  const mic = createMicSync({
    wanted: () => true,
    open: fake.open,
    onBlocked() {},
    onStatus: (note) => notes.push(note),
  });
  mic.sync();
  fake.requests[0]?.give();
  await settle();
  mic.handleDeviceChange(["default", "communications", "usb"], "default");
  mic.handleDeviceChange(
    ["default", "communications", "usb", "webcam"],
    "communications",
  );
  await settle();
  assert.equal(fake.requests.length, 1);
  assert.equal(fake.requests[0]?.handle.closed, false);
  assert.deepEqual(notes, []);
});

test("two device lists that come back in reverse order: only the newer one is used", async () => {
  const replies: ((ids: string[]) => void)[] = [];
  const used: string[][] = [];
  const run = createLatestRunner(
    () => new Promise<string[]>((resolve) => replies.push(resolve)),
    (ids) => used.push(ids),
  );
  const first = run();
  const second = run();
  replies[1]?.(["usb-mic"]);
  await second;
  replies[0]?.(["old-list"]);
  await first;
  assert.deepEqual(used, [["usb-mic"]]);
});

type PageRequest = {
  deviceId: string;
  give(): void;
  fail(): void;
  closed: () => boolean;
};

function fakePageMics() {
  const requests: PageRequest[] = [];
  const notes: string[] = [];
  const mics = createMicSwitch<{ deviceId: string; close(): void }>({
    open(deviceId) {
      return new Promise((resolve, reject) => {
        let closed = false;
        const handle = {
          deviceId: deviceId || "builtin",
          close() {
            closed = true;
          },
        };
        requests.push({
          deviceId,
          give: () => resolve(handle),
          fail: () => reject(new Error("no mic")),
          closed: () => closed,
        });
      });
    },
    onFallback: () => notes.push("fallback"),
    onBlocked: () => notes.push("blocked"),
  });
  return { mics, requests, notes };
}

test("page: a failed switch back to the USB mic keeps the working fallback mic", async () => {
  const { mics, requests, notes } = fakePageMics();
  const first = mics.open("");
  requests[0]?.give();
  assert.equal(await first, true);
  const change = mics.deviceChange(["builtin", "usb"], "usb");
  assert.equal(requests[1]?.deviceId, "usb");
  requests[1]?.fail();
  await change;
  assert.equal(mics.current()?.deviceId, "builtin");
  assert.equal(requests[0]?.closed(), false);
  assert.deepEqual(notes, []);
});

test("page: a switch closes the old mic only once the new one is open", async () => {
  const { mics, requests } = fakePageMics();
  const first = mics.open("");
  requests[0]?.give();
  await first;
  const change = mics.deviceChange(["builtin", "usb"], "usb");
  assert.equal(requests[0]?.closed(), false);
  requests[1]?.give();
  await change;
  assert.equal(requests[0]?.closed(), true);
  assert.equal(mics.current()?.deviceId, "usb");
});

test("page: virtual default and communications ids never tear down a working mic", async () => {
  const { mics, requests } = fakePageMics();
  const first = mics.open("");
  requests[0]?.give();
  await first;
  // why: not awaited, so a wrongly started open fails the count instead of hanging the test.
  for (const id of ["default", "communications"])
    void mics.deviceChange(["builtin", "default", "communications"], id);
  await settle();
  assert.equal(requests.length, 1);
  assert.equal(mics.current()?.deviceId, "builtin");
});

test("page: recovery replaced by a newer open shows no fallback note and keeps the newer mic", async () => {
  const { mics, requests, notes } = fakePageMics();
  const first = mics.open("usb");
  requests[0]?.give();
  await first;
  const recovering = mics.recover("usb");
  requests[1]?.fail();
  await settle();
  assert.equal(requests[2]?.deviceId, "");
  const chosen = mics.open("usb2");
  requests[3]?.give();
  assert.equal(await chosen, true);
  requests[2]?.give();
  await recovering;
  assert.deepEqual(notes, []);
  assert.equal(mics.current()?.deviceId, "usb2");
  assert.equal(requests[2]?.closed(), true);
});

test("page: with no mic left, recovery stops listening", async () => {
  const { mics, requests, notes } = fakePageMics();
  const first = mics.open("usb");
  requests[0]?.give();
  await first;
  const recovering = mics.recover("usb");
  requests[1]?.fail();
  await settle();
  requests[2]?.fail();
  await recovering;
  assert.deepEqual(notes, ["blocked"]);
  assert.equal(mics.current(), null);
  assert.equal(requests[0]?.closed(), true);
});

test("page: recovery falls back to the system mic with a note", async () => {
  const { mics, requests, notes } = fakePageMics();
  const first = mics.open("usb");
  requests[0]?.give();
  await first;
  const recovering = mics.recover("usb");
  requests[1]?.fail();
  await settle();
  requests[2]?.give();
  await recovering;
  assert.deepEqual(notes, ["fallback"]);
  assert.equal(mics.current()?.deviceId, "builtin");
});

test("page: a failed recovery overlapped by a failed device change still stops listening", async () => {
  const { mics, requests, notes } = fakePageMics();
  const first = mics.open("");
  requests[0]?.give();
  await first;
  const recovering = mics.recover("usb");
  assert.equal(requests[1]?.deviceId, "usb");
  const change = mics.deviceChange(["usb"], "usb");
  // why: the ended mic is gone, so the device change must not start a second open behind recovery's back.
  assert.equal(requests.length, 2);
  requests[1]?.fail();
  await settle();
  assert.equal(requests[2]?.deviceId, "");
  requests[2]?.fail();
  await Promise.all([recovering, change]);
  assert.deepEqual(notes, ["blocked"]);
  assert.equal(mics.current(), null);
  assert.equal(requests[0]?.closed(), true);
});

test("page: close shuts the open mic, and a mic that opens after close is shut at once", async () => {
  const { mics, requests, notes } = fakePageMics();
  const first = mics.open("");
  requests[0]?.give();
  assert.equal(await first, true);
  const late = mics.open("usb");
  mics.close();
  assert.equal(requests[0]?.closed(), true);
  assert.equal(mics.current(), null);
  requests[1]?.give();
  assert.equal(await late, false);
  assert.equal(requests[1]?.closed(), true);
  assert.equal(mics.current(), null);
  assert.deepEqual(notes, []);
});

function pendingStart() {
  const gate = createStartGate();
  const log: string[] = [];
  let finishResume: (() => void) | undefined;
  let finishOpen: (() => void) | undefined;
  const done = startThenSend({
    live: gate.begin(),
    resume: () =>
      new Promise<void>((resolve) => {
        finishResume = resolve;
      }),
    open: () => {
      log.push("open");
      return new Promise<void>((resolve) => {
        finishOpen = () => {
          log.push("opened");
          resolve();
        };
      });
    },
    close: () => log.push("close"),
    send: () => log.push("toggle"),
  });
  return {
    gate,
    log,
    done,
    resume: () => finishResume?.(),
    opened: () => finishOpen?.(),
  };
}

test("page: a Start whose tab loses capture while audio resumes opens no mic and sends no toggle", async () => {
  const start = pendingStart();
  start.gate.cancel();
  start.resume();
  await settle();
  // why: if a mic open had started, let it finish so a missing check fails here instead of hanging.
  start.opened();
  assert.equal(await start.done, false);
  assert.deepEqual(start.log, []);
});

test("page: a Start whose tab loses capture while the mic opens closes that mic and sends no toggle", async () => {
  const start = pendingStart();
  start.resume();
  await settle();
  assert.deepEqual(start.log, ["open"]);
  start.gate.cancel();
  start.opened();
  assert.equal(await start.done, false);
  assert.deepEqual(start.log, ["open", "opened", "close"]);
});

test("page: a Start left alone opens the mic, keeps it, then sends the toggle once", async () => {
  const start = pendingStart();
  start.resume();
  await settle();
  start.opened();
  assert.equal(await start.done, true);
  assert.deepEqual(start.log, ["open", "opened", "toggle"]);
  // why: a cancel after the toggle went out changes nothing already sent.
  start.gate.cancel();
  assert.deepEqual(start.log, ["open", "opened", "toggle"]);
});

// why: a fake page: resume and each mic open wait until the test lets them finish; a close shuts the open mic and any mic still opening, like createMicSwitch.
function fakePage(initial: PageCaptureState | null) {
  let state = initial;
  let micStarted = false;
  let token = 0;
  const tracks: { open: boolean }[] = [];
  const resumes: (() => void)[] = [];
  const opens: (() => void)[] = [];
  const sent: string[] = [];
  const blocked: string[] = [];
  // why: like createMicSwitch.open, the newest open replaces the working mic once it opens, and a cancelled one stays shut.
  const openTrack = async (): Promise<void> => {
    const mine = ++token;
    await new Promise<void>((resolve) => opens.push(resolve));
    const track = { open: mine === token };
    tracks.push(track);
    if (track.open)
      for (const other of tracks) if (other !== track) other.open = false;
  };
  const capture = createPageCapture({
    state: () => state,
    resume: () => new Promise<void>((resolve) => resumes.push(resolve)),
    open: async (restart) => {
      if (micStarted && !restart) return;
      micStarted = true;
      await openTrack();
    },
    micStarted: () => micStarted,
    close: () => {
      micStarted = false;
      token += 1;
      for (const track of tracks) track.open = false;
    },
    recover: openTrack,
    switchBack: openTrack,
    onBlocked: () => blocked.push("micBlocked"),
    onError: () => blocked.push("error"),
  });
  return {
    capture,
    sent,
    blocked,
    tracks,
    openTracks: () => tracks.filter((track) => track.open).length,
    opensAsked: () => opens.length,
    // why: like the page's socket handler, which passes the listening value from before this message.
    setState(next: PageCaptureState) {
      const was = state?.listening;
      state = next;
      capture.onState(was);
    },
    resumeAll() {
      for (const finish of resumes.splice(0)) finish();
    },
    openAll() {
      for (const finish of opens.splice(0)) finish();
    },
    start: () => capture.start(() => sent.push("toggle")),
  };
}

const OWNER: PageCaptureState = {
  listening: true,
  captureOwner: true,
  provider: "openai",
};
const OTHER_TAB: PageCaptureState = {
  listening: true,
  captureOwner: false,
  provider: "openai",
};

test("page state: an automatic start whose tab loses capture while audio resumes opens no mic", async () => {
  const page = fakePage(null);
  page.setState(OWNER);
  page.setState(OTHER_TAB);
  page.resumeAll();
  await settle();
  // why: if a mic open had started, let it finish so a missing check fails on the count instead of hanging.
  page.openAll();
  await settle();
  assert.equal(page.opensAsked(), 0);
  assert.equal(page.openTracks(), 0);
});

test("page state: an automatic start whose tab loses capture while the mic opens keeps no mic", async () => {
  const page = fakePage(null);
  page.setState(OWNER);
  page.resumeAll();
  await settle();
  assert.equal(page.opensAsked(), 1);
  page.setState(OTHER_TAB);
  page.openAll();
  await settle();
  assert.equal(page.openTracks(), 0);
  assert.deepEqual(page.blocked, []);
});

test("page state: an automatic start left alone opens one mic and keeps it", async () => {
  const page = fakePage(null);
  page.setState(OWNER);
  // why: a repeated listening state while the first start waits opens no second mic.
  page.setState(OWNER);
  page.resumeAll();
  await settle();
  page.openAll();
  await settle();
  assert.equal(page.tracks.length, 1);
  assert.equal(page.openTracks(), 1);
});

test("page state: a stop while an automatic start resumes audio opens no mic", async () => {
  const page = fakePage(null);
  page.setState(OWNER);
  page.setState({ ...OWNER, listening: false });
  page.resumeAll();
  await settle();
  page.openAll();
  await settle();
  assert.equal(page.opensAsked(), 0);
});

test("page mic change: a switch whose tab loses capture while audio resumes opens no mic", async () => {
  const page = fakePage(null);
  page.setState(OWNER);
  page.resumeAll();
  await settle();
  page.openAll();
  await settle();
  assert.equal(page.openTracks(), 1);
  const switched = page.capture.switchMic();
  page.setState(OTHER_TAB);
  page.resumeAll();
  await settle();
  page.openAll();
  await switched;
  assert.equal(page.tracks.length, 1);
  assert.equal(page.openTracks(), 0);
});

test("page mic change: a switch whose tab loses capture while the new mic opens keeps no mic", async () => {
  const page = fakePage(null);
  page.setState(OWNER);
  page.resumeAll();
  await settle();
  page.openAll();
  await settle();
  const switched = page.capture.switchMic();
  page.resumeAll();
  await settle();
  assert.equal(page.opensAsked(), 1);
  page.setState(OTHER_TAB);
  page.openAll();
  await switched;
  assert.equal(page.tracks.length, 2);
  assert.equal(page.openTracks(), 0);
  assert.deepEqual(page.blocked, []);
});

test("page mic change: a switch left alone replaces the mic, and with no mic started does nothing", async () => {
  const idle = fakePage({ ...OWNER, listening: false });
  await idle.capture.switchMic();
  assert.equal(idle.opensAsked(), 0);
  const page = fakePage(null);
  page.setState(OWNER);
  page.resumeAll();
  await settle();
  page.openAll();
  await settle();
  const switched = page.capture.switchMic();
  page.resumeAll();
  await settle();
  page.openAll();
  await switched;
  assert.equal(page.tracks.length, 2);
  assert.equal(page.tracks[1]?.open, true);
  assert.equal(page.openTracks(), 1);
});

test("page Start: a button Start whose tab loses capture while audio resumes opens no mic and sends nothing", async () => {
  const page = fakePage({ ...OWNER, listening: false });
  const started = page.start();
  page.setState({ ...OTHER_TAB, listening: false });
  page.resumeAll();
  await settle();
  page.openAll();
  await started;
  assert.equal(page.opensAsked(), 0);
  assert.deepEqual(page.sent, []);
});

const STOPPED: PageCaptureState = { ...OWNER, listening: false };

// why: an owner with one mic already open and listening, as after a normal Start.
async function listeningPage() {
  const page = fakePage(null);
  page.setState(OWNER);
  page.resumeAll();
  await settle();
  page.openAll();
  await settle();
  assert.equal(page.openTracks(), 1);
  return page;
}

test("page state: a Stop while an automatic start's mic opens closes that mic, so no mic stays open (R4.3)", async () => {
  const page = fakePage(null);
  page.setState(OWNER);
  page.resumeAll();
  await settle();
  assert.equal(page.opensAsked(), 1);
  page.setState(STOPPED);
  page.openAll();
  await settle();
  assert.equal(page.tracks.length, 1);
  assert.equal(page.openTracks(), 0);
  assert.deepEqual(page.blocked, []);
});

test("page mic change: a Stop while a switch resumes audio opens no new mic (R4.3)", async () => {
  const page = await listeningPage();
  const switched = page.capture.switchMic();
  page.setState(STOPPED);
  page.resumeAll();
  await settle();
  // why: if a mic open had started, let it finish so a missing check fails on the count instead of hanging.
  page.openAll();
  await switched;
  assert.equal(page.opensAsked(), 0);
  assert.equal(page.tracks.length, 1);
  assert.deepEqual(page.blocked, []);
});

test("page mic change: a Stop while a switch's new mic opens closes it, so no mic stays open (R4.3)", async () => {
  const page = await listeningPage();
  const switched = page.capture.switchMic();
  page.resumeAll();
  await settle();
  assert.equal(page.opensAsked(), 1);
  page.setState(STOPPED);
  page.openAll();
  await switched;
  assert.equal(page.tracks.length, 2);
  assert.equal(page.openTracks(), 0);
  assert.deepEqual(page.blocked, []);
});

test("page mic change: a switch after Stop opens no mic and closes the old one, so the next Start opens the chosen mic (R4.3)", async () => {
  const page = await listeningPage();
  page.setState(STOPPED);
  const switched = page.capture.switchMic();
  page.resumeAll();
  await settle();
  // why: if a mic open had started, let it finish so a missing check fails on the count instead of hanging.
  page.openAll();
  await switched;
  assert.equal(page.opensAsked(), 0);
  assert.equal(page.tracks.length, 1);
  assert.equal(page.openTracks(), 0);
  const started = page.start();
  page.resumeAll();
  await settle();
  page.openAll();
  await started;
  assert.equal(page.tracks.length, 2);
  assert.equal(page.tracks[1]?.open, true);
  assert.deepEqual(page.sent, ["toggle"]);
});

// why: the USB unplug recovery and the switch back to the saved USB mic, run through the page capture gate.
const REPLACERS = [
  {
    name: "unplug recovery",
    run: (page: Awaited<ReturnType<typeof listeningPage>>) =>
      page.capture.recover(),
  },
  {
    name: "switch back to the saved USB mic",
    run: (page: Awaited<ReturnType<typeof listeningPage>>) =>
      page.capture.deviceChange(["builtin", "usb"]),
  },
];

for (const { name, run } of REPLACERS) {
  test(`page ${name}: a Stop while the new mic opens closes it, so no mic stays open (R1.2)`, async () => {
    const page = await listeningPage();
    const replaced = run(page);
    assert.equal(page.opensAsked(), 1);
    page.setState(STOPPED);
    page.openAll();
    await replaced;
    assert.equal(page.tracks.length, 2);
    assert.equal(page.openTracks(), 0);
    assert.deepEqual(page.blocked, []);
  });

  test(`page ${name}: losing capture while the new mic opens keeps no mic (R1.2)`, async () => {
    const page = await listeningPage();
    const replaced = run(page);
    page.setState(OTHER_TAB);
    page.openAll();
    await replaced;
    assert.equal(page.tracks.length, 2);
    assert.equal(page.openTracks(), 0);
  });

  test(`page ${name}: after Stop or after losing capture no new mic opens (R1.2)`, async () => {
    for (const next of [STOPPED, OTHER_TAB]) {
      const page = await listeningPage();
      page.setState(next);
      const replaced = run(page);
      // why: if a mic open had started, opensAsked counts it before the open is let finish.
      const asked = page.opensAsked();
      page.openAll();
      await replaced;
      assert.equal(asked, 0, next.listening ? "other tab" : "stop");
      assert.equal(page.tracks.length, 1);
    }
  });

  test(`page ${name}: left alone while listening replaces the mic and keeps one open (R1.2)`, async () => {
    const page = await listeningPage();
    const replaced = run(page);
    page.openAll();
    await replaced;
    assert.equal(page.tracks.length, 2);
    assert.equal(page.tracks[1]?.open, true);
    assert.equal(page.openTracks(), 1);
  });
}

test("page unplug recovery: after Stop the ended mic is closed, so the next Start opens a fresh mic (R1.2)", async () => {
  const page = await listeningPage();
  page.setState(STOPPED);
  const recovered = page.capture.recover();
  // why: if a mic open had started, opensAsked counts it, and letting it finish keeps a missing check from hanging the test.
  const asked = page.opensAsked();
  page.openAll();
  await recovered;
  assert.equal(asked, 0);
  assert.equal(page.openTracks(), 0);
  const started = page.start();
  page.resumeAll();
  await settle();
  page.openAll();
  await started;
  assert.equal(page.tracks.length, 2);
  assert.equal(page.tracks[1]?.open, true);
  assert.deepEqual(page.sent, ["toggle"]);
});

// why: the real mic switch behind the real page capture gate, wired like public/app.js, so a race between the two is caught.
async function realListeningPage() {
  let state: PageCaptureState | null = null;
  let micStarted = false;
  const { mics, requests, notes } = fakePageMics();
  const given = new Set<PageRequest>();
  const capture = createPageCapture({
    state: () => state,
    resume: async () => {},
    open: async (restart) => {
      if (micStarted && !restart) return;
      micStarted = true;
      await mics.open("usb");
    },
    micStarted: () => micStarted,
    close: () => {
      micStarted = false;
      mics.close();
    },
    recover: (live) => mics.recover("usb", live),
    switchBack: (ids) => mics.deviceChange(ids, "usb"),
    onBlocked: () => notes.push("micBlocked"),
    onError: () => notes.push("error"),
  });
  const setState = (next: PageCaptureState): void => {
    const was = state?.listening;
    state = next;
    capture.onState(was);
  };
  const give = (request: PageRequest | undefined): void => {
    assert.ok(request);
    given.add(request);
    request.give();
  };
  setState(OWNER);
  await settle();
  give(requests[0]);
  await settle();
  assert.equal(mics.current()?.deviceId, "usb");
  return {
    capture,
    requests,
    notes,
    setState,
    give,
    openTracks: () => [...given].filter((request) => !request.closed()).length,
  };
}

test("page unplug recovery with the real mic switch: Stop while the USB mic reopens, then it fails, asks for no fallback mic and shows no note (R2.1)", async () => {
  const page = await realListeningPage();
  const recovered = page.capture.recover();
  assert.equal(page.requests.length, 2);
  page.setState(STOPPED);
  page.requests[1]?.fail();
  await settle();
  // why: if a fallback open had started, let it finish so a missing check fails on the count instead of hanging.
  page.requests[2]?.fail();
  await recovered;
  assert.equal(page.requests.length, 2);
  assert.deepEqual(page.notes, []);
  assert.equal(page.openTracks(), 0);
});

test("page unplug recovery with the real mic switch: losing capture while the USB mic reopens, then it fails, asks for no fallback mic (R2.1)", async () => {
  const page = await realListeningPage();
  const recovered = page.capture.recover();
  page.setState(OTHER_TAB);
  page.requests[1]?.fail();
  await settle();
  page.requests[2]?.fail();
  await recovered;
  assert.equal(page.requests.length, 2);
  assert.deepEqual(page.notes, []);
  assert.equal(page.openTracks(), 0);
});

for (const outcome of ["opens", "fails"]) {
  test(`page unplug recovery with the real mic switch: Stop while the fallback mic is opening, then it ${outcome}, shows no note and keeps no mic (R2.1)`, async () => {
    const page = await realListeningPage();
    const recovered = page.capture.recover();
    page.requests[1]?.fail();
    await settle();
    assert.equal(page.requests.length, 3);
    assert.equal(page.requests[2]?.deviceId, "");
    page.setState(STOPPED);
    if (outcome === "opens") page.give(page.requests[2]);
    else page.requests[2]?.fail();
    await recovered;
    assert.deepEqual(page.notes, []);
    assert.equal(page.openTracks(), 0);
  });
}

// why: wired like public/app.js openChosenMic, with the shared shouldOpenMic guard, so the Stop-then-Start race during unplug recovery is caught.
async function guardedListeningPage() {
  let state: PageCaptureState | null = null;
  let micStarted = false;
  const { mics, requests, notes } = fakePageMics();
  const capture = createPageCapture({
    state: () => state,
    resume: async () => {},
    open: async (restart) => {
      if (!shouldOpenMic(micStarted, Boolean(mics.current()), restart)) return;
      micStarted = true;
      try {
        await mics.open("usb");
      } catch (error) {
        if (!mics.current()) micStarted = false;
        throw error;
      }
    },
    micStarted: () => micStarted,
    close: () => {
      micStarted = false;
      mics.close();
    },
    recover: (live) => mics.recover("usb", live),
    switchBack: (ids) => mics.deviceChange(ids, "usb"),
    onBlocked: () => notes.push("micBlocked"),
    onError: () => notes.push("error"),
  });
  const setState = (next: PageCaptureState): void => {
    const was = state?.listening;
    state = next;
    capture.onState(was);
  };
  setState(OWNER);
  await settle();
  requests[0]?.give();
  await settle();
  assert.equal(mics.current()?.deviceId, "usb");
  return { capture, requests, notes, setState, mics };
}

test("page: Stop then Start while unplug recovery reopens the USB mic opens a fresh mic, so listening never runs with no mic (Slice 011 R3 nit)", async () => {
  const page = await guardedListeningPage();
  const recovered = page.capture.recover();
  assert.equal(page.requests.length, 2);
  assert.equal(page.mics.current(), null);
  page.setState(STOPPED);
  page.setState(OWNER);
  await settle();
  assert.equal(page.requests.length, 3);
  page.requests[1]?.fail();
  await recovered;
  page.requests[2]?.give();
  await settle();
  assert.equal(page.mics.current()?.deviceId, "usb");
  assert.equal(page.requests[2]?.closed(), false);
  assert.deepEqual(page.notes, []);
});

test("shouldOpenMic: open when not started, when started but holding no mic, or on a restart; skip only a started page that holds a mic", () => {
  assert.equal(shouldOpenMic(false, false, false), true);
  assert.equal(shouldOpenMic(true, false, false), true);
  assert.equal(shouldOpenMic(true, true, true), true);
  assert.equal(shouldOpenMic(true, true, false), false);
});
