# Findings on build/012-rust-injection-fixes

- R1.1 Important: fixed: the -SelfTest loop asks $case.ContainsKey("keys") instead of $case.keys (a Hashtable's own Keys property), and every case now also checks the exact keys sent. Runs only on Windows CI (no PowerShell on the Mac).
- R1.2 Important: fixed: queue_test_send takes the test run number before spawn_blocking; Rust test a_key_test_cancelled_while_it_waits_for_its_worker_types_nothing fails (OK, not STOPPED 0) when the number is taken inside the worker.
- R1.3 Important: fixed: RunKeys waits between keys through WaitBetweenKeys in 10 ms slices that watch the hotkey and Stop, before each key's checks and never after the last key; -SelfTest "hotkey tapped during a wait" expects STOPPED 1.
- R1.4 Important: fixed: validKeystroke and validTarget refuse lone UTF-16 surrogates (\p{Cs}); injector test "a lone UTF-16 surrogate in a key or a match" proves nothing is written to the helper.
- R1.5 Nit: fixed: win and mac send_checked skip thread::sleep when the pause is zero, so no sleep runs after the final key.
