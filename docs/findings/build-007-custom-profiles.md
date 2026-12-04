# Findings on build/007-custom-profiles

- R1.1 Important: fixed: keptFromEdit saves a blank window_match or program_match on a custom profile as empty, so the target moves and every check clears; save-form tests fail without it.
- R1.2 Important: fixed: the pill's pending profile pick moved into createPendingProfile in reload.ts; a newer pick of a known profile clears the older one. reload.test.ts fails without it.
- R1.3 Important: fixed: a custom profile's own checks now drop any key a saved edit already moved, and a moved target sets key checks false; Save and Mark verified tests fail without it.
- R1.4 Nit: fixed: the delete button text resets to "delete" as soon as the second press disarms it.
- R1.5 Nit: fixed: saveCheck now calls fillProfiles, so a label edited before Mark verified shows in the dropdown at once.
- R1.6 Nit: fixed: a duplicate's default label trims the source label to leave room for " copy"; custom-profiles test covers labels of 76, 78, and 80 characters.
- R2.1 Important: fixed: delete button and check-save refresh moved into DOM-free helpers in settings-actions.ts; tests fail if the "delete" reset or the dropdown refresh is removed.
- R3.1 Important: fixed: commitCheck takes a currentProfile getter, read after save resolves, so a dropdown pick made while Mark verified saves is kept; settings-actions test fails if it is read before the save.
