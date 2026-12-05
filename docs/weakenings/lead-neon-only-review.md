# Weakenings on lead/neon-only-review

- scripts/kit.config.json: Per Stephen, switch code reviews to Gemini 4 Neon High subagents only (remove Codex Astra); set models.headAgent to [] because the head agent never edits product code, and set testReasons to observe because receipt.mjs only parses Codex/Claude JSONL session logs.
