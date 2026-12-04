import { test } from "node:test";
import assert from "node:assert/strict";
import { profilesSafe, settingsFrom, type Settings } from "./host.ts";
import { withVerifiedFlag } from "./onboarding.ts";
import {
  CHECK_SAVE_ERROR,
  DELETE_ARMED_LABEL,
  DELETE_LABEL,
  commitCheck,
  createDeleteButton,
} from "./settings-actions.ts";

function button() {
  const labels: string[] = [];
  const del = createDeleteButton((text) => labels.push(text));
  return { del, labels, shown: () => labels.at(-1) };
}

test("the first delete press arms the button and deletes nothing", () => {
  const { del, shown } = button();
  let runs = 0;
  del.press("clinic", () => runs++);
  assert.equal(shown(), DELETE_ARMED_LABEL);
  assert.equal(runs, 0);
});

for (const [what, run] of [
  ["the save fails", () => Promise.reject(new Error("disk full"))],
  [
    "the write throws at once",
    () => {
      throw new Error("saveSettings threw");
    },
  ],
  ["another write is busy", () => undefined],
] as const) {
  test(`a second delete press shows "delete" again when ${what}`, async () => {
    const { del, shown } = button();
    let runs = 0;
    del.press("clinic", () => runs++);
    let pressed: Promise<unknown> | undefined;
    try {
      del.press("clinic", () => {
        pressed = run() as Promise<unknown> | undefined;
        return pressed;
      });
    } catch (error) {
      assert.match(String(error), /saveSettings threw/);
    }
    assert.equal(shown(), DELETE_LABEL);
    await pressed?.catch(() => undefined);
    assert.equal(shown(), DELETE_LABEL);
    // why: disarmed, so the next press only arms again and never deletes.
    del.press("clinic", () => runs++);
    assert.equal(shown(), DELETE_ARMED_LABEL);
    assert.equal(runs, 0);
  });
}

test("switching profiles moves the armed delete to the new profile", () => {
  const { del, shown } = button();
  let runs = 0;
  del.press("clinic", () => runs++);
  del.press("other", () => runs++);
  assert.equal(shown(), DELETE_ARMED_LABEL);
  assert.equal(runs, 0);
  del.reset();
  assert.equal(shown(), DELETE_LABEL);
  del.press("other", () => runs++);
  assert.equal(runs, 0, "reset disarms");
});

const clinicSettings = (): Settings =>
  settingsFrom(
    JSON.stringify({
      env: {},
      customProfiles: {
        clinic: {
          name: "clinic",
          label: "Clinic",
          window_match: "Chart",
          program_match: "chart.exe",
          ten_to_fifteen: "two_digits",
          after_each_depth: "none",
          bleeding: "b",
          undo: "backspace",
          skip: "right",
          inter_key_delay_ms: 40,
          bleeding_steps_back_first: false,
        },
      },
    }),
  );

function renamedCheck(): Settings {
  const values = { label: "Clinic North", bleeding: "b" };
  const next = withVerifiedFlag(
    clinicSettings(),
    "clinic",
    values,
    new Set(Object.keys(values)),
    "bleeding",
    true,
  );
  assert.ok(typeof next !== "string", String(next));
  return next;
}

test("Mark verified after a rename refreshes the profile dropdown with the new label", async () => {
  let kept = clinicSettings();
  let dropdown: string[] = [];
  const order: string[] = [];
  const note = await commitCheck(renamedCheck(), "Marked.", {
    currentProfile: () => "clinic",
    save: async () => {
      order.push("save");
    },
    keep: (next) => {
      kept = next;
      order.push("keep");
    },
    refreshProfiles: (wanted) => {
      const profiles = profilesSafe(kept.profileEdits, kept.customProfiles);
      dropdown = [...profiles.values()].map((p) => p.label);
      assert.equal(profiles.has(wanted), true);
      order.push("refresh");
    },
    announce: async () => {
      order.push("announce");
    },
  });
  assert.equal(note, "Marked.");
  assert.deepEqual(order, ["save", "keep", "refresh", "announce"]);
  assert.ok(dropdown.includes("Clinic North"), dropdown.join(", "));
  assert.ok(!dropdown.includes("Clinic"), dropdown.join(", "));
});

test("a profile picked while Mark verified saves stays picked after the save", async () => {
  let selected = "clinic";
  let finishSave: (() => void) | undefined;
  const refreshed: string[] = [];
  const pending = commitCheck(renamedCheck(), "Marked.", {
    save: () =>
      new Promise<void>((resolve) => {
        finishSave = resolve;
      }),
    keep: () => {},
    currentProfile: () => selected,
    refreshProfiles: (wanted) => {
      refreshed.push(wanted);
      selected = wanted;
    },
    announce: async () => {},
  });
  selected = "generic";
  finishSave?.();
  assert.equal(await pending, "Marked.");
  assert.deepEqual(refreshed, ["generic"]);
  assert.equal(selected, "generic");
});

test("a failed check save keeps the old settings and leaves the dropdown alone", async () => {
  const calls: string[] = [];
  const note = await commitCheck(renamedCheck(), "Marked.", {
    currentProfile: () => "clinic",
    save: () => Promise.reject(new Error("disk full")),
    keep: () => calls.push("keep"),
    refreshProfiles: () => calls.push("refresh"),
    announce: async () => {
      calls.push("announce");
    },
  });
  assert.equal(note, CHECK_SAVE_ERROR);
  assert.deepEqual(calls, []);
});
