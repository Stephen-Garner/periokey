# Architecture

How the code fits together. The head agent updates it when a slice adds or changes a part. Builders read it before writing code.

PerioKey is one small Node program plus one web page. The program runs on the hygienist's PC and serves the page at `http://localhost:4317`. Only that PC can reach it.

## The parts

| Part | File | What it does | Talks to |
|---|---|---|---|
| Parser | `src/parser.ts`, `src/ai-filter.ts` | Turns a phrase of words into actions (depths, bleeding, back, skip, prev_tooth, pause), or refuses it. Fixed rules for clean charting; optional AI filter only for spoken corrections | Nothing (optional OpenAI filter) |
| Key map | `src/keymap.ts`, `src/load-profiles.ts`, `profiles/*.json` | Loads one profile per dental software (`eaglesoft`, `generic`) and turns actions into keystrokes | Parser types |
| Shared runtime helpers | `src/focus.ts`, `src/chart.ts`, `src/audio.ts`, `src/serial.ts` | Shared injector contract and safe focus/Stop messages, practice chart state, PCM audio helpers, and serialized phrase queue | Engine and injector |
| Engine | `src/engine.ts` | Runtime-agnostic session state (connecting, listening, paused, mode, profile, strict speech-provider checks, focus/Stop guards, Live vs Practice safety, zero PHI in Live mode) | Parser, Key map, Speech, Injector, Server (or Desktop) |
| Injector | `src/injector.ts`, `src/win-helper.ps1` | Types keystrokes into the matched window on Windows (SendKeys through PowerShell), stops mid-phrase on focus loss, reads focus status without titles, and watches the global hotkey. Live typing on macOS is disabled until native PID-bound delivery lands in Slice 009; Practice mode works on macOS | Windows (PowerShell helper) |
| Speech | `src/stt.ts` | Streams audio to Deepgram or OpenAI, says when the connection is ready or drops, and hands back one finished phrase at a time, in spoken order | Deepgram or OpenAI over a WebSocket |
| Settings | `src/config.ts` | Reads `.env`: which key, provider (strict, no silent fallback), profile, mode, hotkey | Nothing |
| Server | `src/server.ts` | Wires `createEngine` to the local HTTP server (`127.0.0.1`), origin-checked `/ws` WebSocket, and OS injector | Engine, Page over local WebSocket |
| Page | `public/` | Status, controls, last entries, practice chart, mic capture, sounds | Server |

## How a spoken phrase flows

```mermaid
flowchart LR
  Mic[Page: mic, 24 kHz] -->|audio| Server
  Server -->|audio| STT[Deepgram or OpenAI]
  STT -->|one finished phrase| Server
  Server --> Parser
  Parser -->|accept: actions| Keymap
  Parser -->|reject| Buzz[Page: buzz and Repeat]
  Keymap -->|keystrokes| Guard{Dental software in front?}
  Guard -->|yes, live| Injector --> PMS[Dental software]
  Guard -->|no| Pause[Stop listening]
  Keymap -->|practice| Chart[Page: practice chart]
```

In practice mode nothing is typed into other apps; the page shows the keys and fills its own chart.

## Where data lives

- Audio and transcripts: in memory only, never written to disk or logged. Private health data.
- API keys: `.env` on the PC, never in git, never sent to the page.
- Profiles: `profiles/*.json`, in git.

## Rules the code must follow

See `docs/spec.md` section 5.
