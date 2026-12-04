# Weakenings on build/007-pms-profiles-2

- src/desktop/host.test.ts: only new imports join the top of the file, for the new test that the desktop app ships the same profiles as profiles/; every existing test and assertion is unchanged.
- src/keymap.test.ts: the shipped-profile list test now expects Eaglesoft, generic, and the 9 new dental program profiles, added on purpose; it still checks the exact name list and that every profile validates.
