import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { afterEach, test } from "node:test";
import { SCHEMA, checkReply, checkShape } from "../extension/lib/check.js";
import { findCatches } from "../extension/lib/find-catches.js";
import { readEvents } from "../extension/lib/gemini.js";
import { resultsTable, score } from "../eval/score.js";

const PAGE = "Café trial.\nYou’re charged $99\n a year after 7 days. Cancel any time.";
const CATCH = { type: "auto_renewal", headline: "It renews for $99", quote: "You're charged $99 a year after 7 days.", action: "Cancel before day 7." };
const reply = (...catches) => JSON.stringify({ catches });
const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });

// Splits the stream every few bytes, which also cuts through the two-byte "é".
function streamOf(text, size = 7) {
  const bytes = new TextEncoder().encode(text);
  return new ReadableStream({
    start(controller) {
      for (let i = 0; i < bytes.length; i += size) controller.enqueue(bytes.slice(i, i + size));
      controller.close();
    },
  });
}
const sse = (events) => events.map((e) => `event: x\ndata: ${JSON.stringify(e)}\n\n`).join("");
const gemini = (text) => sse([
  { event_type: "step.delta", delta: { type: "thought_signature", signature: "abc" } },
  ...[text.slice(0, 9), text.slice(9)].map((part) => ({ event_type: "step.delta", delta: { type: "text", text: part } })),
  { event_type: "interaction.completed", interaction: { usage: { total_input_tokens: 1000, total_output_tokens: 150, total_thought_tokens: 50 } } },
]) + "event: done\ndata: [DONE]\n\n";

function mockFetch(...replies) {
  const requests = [];
  globalThis.fetch = async (url, options) => {
    requests.push(JSON.parse(options.body));
    const next = replies.shift();
    return next instanceof Response ? next : new Response(streamOf(next));
  };
  return requests;
}
const run = (options) => findCatches({ text: PAGE, model: "gemini-3.8-flash", apiKey: "test", ...options });

test("the shape check reports missing, extra, empty, wrong and too many values", () => {
  const { action, ...rest } = CATCH;
  assert.deepEqual(checkShape({ catches: [{ ...rest, headline: " ", type: "scam", note: "x" }] }).sort(), [
    "reply.catches[0].action is missing",
    "reply.catches[0].headline is empty",
    "reply.catches[0].note is not allowed",
    `reply.catches[0].type must be one of: ${SCHEMA.properties.catches.items.properties.type.enum.join(", ")}`,
  ]);
  assert.deepEqual(checkShape({ catches: Array(4).fill(CATCH) }), ["reply.catches has 4 items, the limit is 3"]);
  assert.deepEqual(checkShape(null), ["reply must be an object"]);
});

test("a quote may differ in line breaks and curly quotes, but not in words", () => {
  assert.deepEqual(checkReply(reply(CATCH), PAGE).errors, []);
  assert.match(checkReply(reply({ ...CATCH, quote: "You're charged $199 a year after 7 days." }), PAGE).errors[0], /not in the text/);
  assert.match(checkReply(reply({ ...CATCH, quote: "a year" }), PAGE).errors[0], /too short/);
});

test("the event reader handles CRLF, split characters and a missing final blank line", async () => {
  const events = [];
  for await (const e of readEvents(streamOf('data: {"a":"é"}\r\n\r\n: comment\r\n\r\ndata: {"a":2}', 1))) events.push(e);
  assert.deepEqual(events, [{ a: "é" }, { a: 2 }]);
});

test("a good reply streams in, is accepted first time, and is priced with thinking", async () => {
  const requests = mockFetch(gemini(reply(CATCH)));
  const partials = [];
  const result = await run({ onText: (t) => partials.push(t) });
  assert.equal(result.ok, true);
  assert.deepEqual(result.catches, [CATCH]);
  assert.equal(partials.length, 2);
  assert.ok(Math.abs(result.cost - 0.0015) < 1e-12);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].store, false);
  assert.deepEqual(requests[0].response_format.schema, SCHEMA);
});

test("an invented quote is sent back once, with the reason", async () => {
  const requests = mockFetch(gemini(reply({ ...CATCH, quote: "We will charge you $99 forever." })), gemini(reply(CATCH)));
  const result = await run();
  assert.equal(result.ok, true);
  assert.equal(requests.length, 2);
  assert.match(requests[1].input, /charge you \$99 forever[\s\S]*is not in the text word for word/);
});

test("after a second failure only catches with real quotes are kept", async () => {
  const bad = gemini(reply(CATCH, { ...CATCH, quote: "This sentence was never there." }));
  const requests = mockFetch(bad, bad);
  const result = await run();
  assert.equal(result.ok, false);
  assert.deepEqual(result.catches, [CATCH]);
  assert.equal(requests.length, 2);
});

test("HTTP errors and cut-off streams are reported, not retried", async () => {
  mockFetch(Response.json({ error: { message: "API key not valid" } }, { status: 400 }));
  await assert.rejects(run(), { message: "HTTP 400: API key not valid", status: 400 });
  mockFetch(sse([{ event_type: "step.delta", delta: { type: "text", text: "{" } }]));
  await assert.rejects(run(), /closed before/);
});

test("every expected phrase is in its own page, so the benchmark can be passed", async () => {
  const tasks = JSON.parse(await readFile(new URL("../eval/tasks.json", import.meta.url), "utf8"));
  for (const { id, text, expected } of tasks) {
    assert.ok(expected.length <= 3, id);
    for (const phrase of expected) assert.ok(text.includes(phrase), `${id}: ${phrase}`);
  }
});

test("scoring counts missed and wrong catches, and failed requests lower the rates", () => {
  assert.deepEqual(score([CATCH], ["charged $99"]), { found: 1, extra: 0, correct: true });
  assert.deepEqual(score([CATCH], []), { found: 0, extra: 1, correct: false });
  assert.deepEqual(score([], ["charged $99"]), { found: 0, extra: 0, correct: false });
  const done = { model: "gemini-3.8-flash", expected: 1, found: 1, extra: 0, correct: true, ok: true, attempts: [{ shapeOk: true, errors: [] }], firstTextMs: 500, totalMs: 1000, cost: 0.001, waits: 2 };
  const table = resultsTable([done, { model: "gemini-3.8-flash", expected: 1, requestError: "HTTP 500", correct: false, waits: 0 }]);
  assert.match(table, /3\.8 Flash \| 50% \| 1 of 2 \| 0 \| 50% \| 50% \| 50% \| 0\.50s \| 1\.00s \| \$0\.001000 \| 2 \| 1 \|/);
});
