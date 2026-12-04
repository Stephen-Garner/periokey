# Weakenings on build/006-uipi-and-baa-gate

- src/config.test.ts: only new names join the import list, for the new INV-7 tests below it; every existing test and assertion is unchanged.
- src/engine.test.ts: Live mode now needs a BAA (INV-7), so old Live configs add `PERIOKEY_BAA_ACK: "openai"` and test the same thing; new INV-7 tests stub WebSocket like the provider tests, restore it in `finally`, and wait 20 ms so a late connection would show.
