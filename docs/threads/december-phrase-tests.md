# December speech checks

- Purpose of this side job is to check the written rules for joined digits and test what happens when someone presses Stop with work still pending.
- The review thread in T3 Code is linked to this pull request.
- Started 2026-12-24.
- #173 merged as 9653e1c. The instructions and tests keep "123" and "next tooth three two three" as three measurements each.
- #174 merged as 6620935. The Stop test now uses the comparison that the app uses. Both changes passed local checks and all three GitHub checks.
- Limits. The tests used made-up speech and simulated input. They do not rule out extra or late typing. In one simulation, "go to three two three" entered four digits. Keep Practice mode on until that and late typing are resolved.
- No next thread is planned. This was a one-time review of the rules and tests.
