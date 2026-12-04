# Findings on build/005-keymap-engine

- R1.1 Important: fixed: merged origin/main into the PR branch, so README.md now carries the PR #46 key formats, F1 to F12, depth styles, program lists, and unverified Eaglesoft labels; README itself was not edited.
- R1.2 Important: fixed: programMatchProblems now checks the raw program_match for control characters before split and trim; keymap.test.ts covers edge, lone, and trailing cases and fails without the check.
