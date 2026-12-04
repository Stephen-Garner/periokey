import type { Settings } from "./host.ts";

export const DELETE_LABEL = "delete";
export const DELETE_ARMED_LABEL = "press again to delete";
export const CHECK_SAVE_ERROR = "Could not save the check. Try again.";

export type DeleteButton = {
  reset(): void;
  press(name: string, run: () => unknown): void;
};

// why: the second press disarms and shows "delete" again before the write starts, so a failed or busy delete never leaves "press again to delete" up.
export function createDeleteButton(
  setLabel: (text: string) => void,
): DeleteButton {
  let armed = "";
  return {
    reset() {
      armed = "";
      setLabel(DELETE_LABEL);
    },
    press(name, run) {
      if (armed !== name) {
        armed = name;
        setLabel(DELETE_ARMED_LABEL);
        return;
      }
      armed = "";
      setLabel(DELETE_LABEL);
      run();
    },
  };
}

export type CheckCommitSteps = {
  save(next: Settings): Promise<void>;
  keep(next: Settings): void;
  refreshProfiles(wanted: string): void;
  currentProfile(): string;
  announce(): Promise<void>;
};

// why: a label edited before Mark verified must show in the dropdown at once, so the whole list is rebuilt, not just the keys.
// why: the profile is read after the save, so a dropdown change made while saving is kept, not undone.
export async function commitCheck(
  next: Settings,
  done: string,
  steps: CheckCommitSteps,
): Promise<string> {
  try {
    await steps.save(next);
  } catch {
    return CHECK_SAVE_ERROR;
  }
  steps.keep(next);
  steps.refreshProfiles(steps.currentProfile());
  await steps.announce();
  return done;
}
