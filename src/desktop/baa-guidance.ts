import type { Provider } from "../config.ts";

export type BaaGuidance = { title: string; steps: string[]; note: string };

// why: setup help only; whether a BAA is enough is the office's call with its own compliance advisor.
export const NOT_LEGAL_ADVICE =
  "This is setup help, not legal advice. The office and its compliance advisor decide whether the agreement covers its use.";

// why: Live mode stays off until the box is checked for the chosen service (INV-7), so the guidance says so plainly.
export const LIVE_LOCK =
  "Live mode stays off until you check the box above for this service and press save.";

const GUIDANCE: Record<Provider, BaaGuidance> = {
  deepgram: {
    title: "HIPAA BAA with Deepgram",
    steps: [
      "Ask Deepgram for a signed Business Associate Agreement (BAA). Deepgram offers one to healthcare customers on its paid plans (Growth or Enterprise); contact Deepgram sales to confirm your plan qualifies.",
      "Use an API key from the Deepgram project the BAA covers.",
      "PerioKey already asks Deepgram not to keep audio for model training (mip_opt_out=true) on every connection.",
    ],
    note: "Keep a copy of the signed BAA in the office's compliance records.",
  },
  openai: {
    title: "HIPAA BAA with OpenAI",
    steps: [
      "Ask OpenAI for a signed Business Associate Agreement (BAA) for your API organization (email baa@openai.com). OpenAI usually also sets the organization to Zero Data Retention, so it keeps no audio or text.",
      "Use an API key from the organization the BAA covers.",
      "The optional AI correction filter also sends spoken corrections to OpenAI, so the same BAA must cover it.",
    ],
    note: "Keep a copy of the signed BAA in the office's compliance records.",
  },
};

export function baaGuidanceFor(provider: Provider): BaaGuidance {
  return GUIDANCE[provider];
}
