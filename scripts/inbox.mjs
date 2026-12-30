#!/usr/bin/env node
// inbox.mjs: reads the part of Stephen's inbox a head agent needs, so a long one costs few tokens.
//
// It always prints, in full: the text at the top (the status), every open ask in the event log, "Decided,
// to apply", and any section it does not know. From "To review" it prints only the items that hold one
// of the words you give, and says how many it left out. It prints the whole file when the file does not
// have both headings, "To review" and "Decided, to apply", exactly once each: then it cannot tell what
// it would be leaving out.
//
// How to run (Node 18 or newer), from any copy of the project:
//   node scripts/inbox.mjs <word>...   the slice number, the feature, and each shared part it touches,
//                                      such as: node scripts/inbox.mjs 12 "word list" sync
//   node scripts/inbox.mjs             the same, with no "To review" item: only how many there are
//   node scripts/inbox.mjs --all       the whole file (when Stephen asks for a full review)
// A word matches in any case and inside a longer word; a number matches only as a whole ("12" finds
// "slice 012", not "2012" and not a date). Put words that belong together in quotes.
// Exit codes: 0 done, 1 the inbox cannot be read, 2 wrong usage.

import { readFileSync, realpathSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { listAsks } from './ask.mjs';
import { loadConfig } from './check-plans.mjs';
import { readEvents } from './events.mjs';

const REVIEW = 'To review';
const DECIDED = 'Decided, to apply';
const USAGE = 'Usage: node scripts/inbox.mjs [<word>... | --all]';

// The file cut at its "## " headings: [{ heading, text }], where text holds the heading line too. The
// first part, with heading null, is everything above them. A heading in a comment or a code block is text.
export function sections(text) {
  const parts = [{ heading: null, lines: [] }];
  let comment = false;
  let fence = null;
  for (const line of text.replace(/\r\n/g, '\n').split('\n')) {
    const heading = !comment && !fence && /^## +(.+?)\s*$/.exec(line);
    if (heading) parts.push({ heading: heading[1], lines: [] });
    parts.at(-1).lines.push(line);
    const mark = !comment && /^\s*(```|~~~)/.exec(line)?.[1];
    if (mark) fence = fence === null ? mark : fence === mark ? null : fence;
    if (!fence && !mark) {
      const open = line.lastIndexOf('<!--');
      const close = line.lastIndexOf('-->');
      if (open > close) comment = true;
      else if (close >= 0) comment = false;
    }
  }
  return parts.map(({ heading, lines }) => ({ heading, text: lines.join('\n').trim() }));
}

// The items of a section (each a line that starts with "- ", with everything up to the next one), and
// the rest: text above the first item, and "### " headings. Comments are left out.
export function reviewItems(text) {
  const items = [];
  const rest = [];
  let into = rest;
  for (const line of text.replace(/<!--[\s\S]*?-->/g, '').split('\n').slice(1)) {
    if (/^- /.test(line)) items.push(into = [line]);
    else if (/^#/.test(line)) (into = rest).push(line);
    else into.push(line);
  }
  return { items: items.map((lines) => lines.join('\n').trimEnd()), rest: rest.join('\n').trim() };
}

const matcher = (word) => {
  if (/^\d+$/.test(word)) {
    const number = new RegExp(`(?<!\\d)0*${Number(word)}(?!\\d)`);
    return { test: (s) => number.test(s.replace(/\b\d{4}-\d\d-\d\d\b/g, '')) }; // a date holds no slice number
  }
  const plain = word.toLowerCase();
  return { test: (s) => s.toLowerCase().replace(/\s+/g, ' ').includes(plain) };
};

// The lines to print. asks: the open asks ([{ id, title }]), or null when the event log could not be read.
export function focused(text, words, { asks = [], all = false, damaged = 0 } = {}) {
  const parts = sections(text);
  const count = (name) => parts.filter((p) => p.heading === name).length;
  const whole = all ? 'asked for' : count(REVIEW) === 1 && count(DECIDED) === 1 ? null : `it does not have "## ${REVIEW}" and "## ${DECIDED}" once each`;
  const listed = asks === null
    ? 'Open asks: unknown, the event log could not be read. Run: node scripts/ask.mjs list --open'
    : asks.length ? `Open asks (${asks.length}):\n${asks.map((a) => `- ${a.id}: ${a.title}`).join('\n')}` : 'Open asks: none';
  const askText = damaged ? `${listed}\nWarning: ${damaged} line(s) of the event log cannot be read, so an ask may be missing here.` : listed;
  if (whole) return `${askText}\n\n(The whole inbox: ${whole}.)\n\n${text.trim()}`;
  const tests = words.map((w) => matcher(w.trim()));
  const out = [];
  for (const part of parts) {
    if (part.heading !== REVIEW) {
      if (part.text) out.push(part.text);
      if (part.heading === null) out.push(askText);
      continue;
    }
    const { items, rest } = reviewItems(part.text);
    const found = items.filter((item) => tests.some((t) => t.test(item)));
    const left = items.length - found.length;
    const note = !words.length
      ? `(${items.length} item${items.length === 1 ? '' : 's'}, not shown: give the slice number, the feature, and each shared part you touch.)`
      : `(${found.length} of ${items.length} match ${words.map((w) => `"${w}"`).join(', ')}.${left ? ` ${left} not shown.` : ''})`;
    out.push([`## ${REVIEW}`, note, rest, ...found].filter(Boolean).join('\n\n'));
  }
  return out.join('\n\n');
}

export function run(argv, { cwd = process.cwd(), out = console.log, err = console.error } = {}) {
  const all = argv.includes('--all');
  const words = argv.filter((a) => a !== '--all');
  if (words.some((w) => w.startsWith('-') || !w.trim()) || (all && words.length)) {
    err(USAGE);
    return 2;
  }
  let text;
  try {
    text = readFileSync(join(cwd, loadConfig(cwd).inbox), 'utf8');
  } catch (e) {
    err(`The inbox cannot be read: ${e.message}`);
    return 1;
  }
  let asks = null;
  let damaged = 0;
  try {
    damaged = readEvents(cwd).skipped;
    asks = listAsks(cwd).filter((a) => a.status === 'open');
  } catch { /* said in the output */ }
  out(focused(text, words, { asks, all, damaged }));
  return 0;
}

const real = (p) => { try { return realpathSync(p); } catch { return resolve(p); } };
if (process.argv[1] && real(process.argv[1]) === real(fileURLToPath(import.meta.url))) process.exitCode = run(process.argv.slice(2), { cwd: join(fileURLToPath(import.meta.url), '../..') }); // exit() would cut long output short
