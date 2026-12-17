// Runs every task on both models, then writes results.md and results.json.
// npm run eval -- [--runs 3] [--resume]
// --resume keeps the answers in results.json and sends only the requests that failed.
import { readFile, writeFile } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { parseArgs } from "node:util";
import { MODELS } from "../extension/lib/gemini.js";
import { findCatches } from "../extension/lib/find-catches.js";
import { resultsTable, score } from "./score.js";

const { values } = parseArgs({ options: { runs: { type: "string", default: "1" }, resume: { type: "boolean" } } });
const runs = Number(values.runs);
if (!Number.isInteger(runs) || runs < 1) throw new Error("--runs must be a whole number of 1 or more");
const apiKey = process.env.GEMINI_API_KEY;
if (!apiKey) {
  console.error("No Gemini API key. Copy .env.example to .env and fill it in.");
  process.exit(1);
}

// 429 is the free tier's limit, 503 means Google's servers are full. Neither says
// anything about the model, so wait and start again. Waits are counted in the
// results but left out of the timings.
const MAX_WAITS = 5;
async function check(options, record) {
  let waits = 0;
  while (true) {
    try {
      return await findCatches({ ...options, signal: AbortSignal.timeout(60_000) });
    } catch (error) {
      const worthWaiting = [429, 503].includes(error.status) && !error.message.includes("per day");
      if (!worthWaiting || waits === MAX_WAITS) throw error;
      waits++;
      record.waits++;
      console.log(`      ${options.model}: HTTP ${error.status}, waiting 20 seconds`);
      await sleep(20_000);
    }
  }
}

const tasks = JSON.parse(await readFile(new URL("tasks.json", import.meta.url), "utf8"));
const earlier = values.resume ? JSON.parse(await readFile(new URL("results.json", import.meta.url), "utf8")) : [];
const records = [];
for (let run = 1; run <= runs; run++) {
  for (const task of tasks) {
    for (const model of Object.keys(MODELS)) {
      const before = earlier.find((r) => r.model === model && r.task === task.id && r.run === run);
      if (before && !before.requestError) {
        records.push(before);
        continue;
      }
      const record = { model, task: task.id, run, expected: task.expected.length, waits: before ? before.waits + 1 : 0 };
      try {
        const result = await check({ text: task.text, model, apiKey }, record);
        Object.assign(record, result, score(result.catches, task.expected));
        record.correct &&= result.ok;
      } catch (error) {
        Object.assign(record, { requestError: error.message, correct: false });
      }
      records.push(record);
      console.log(`${record.correct ? "pass" : "FAIL"}  ${model.padEnd(22)} ${task.id}  ${record.requestError ?? `found ${record.found}/${record.expected}, wrong ${record.extra}`}`);
    }
  }
}

const table = resultsTable(records);
await writeFile(new URL("results.md", import.meta.url), `# Benchmark results

Run on ${new Date().toLocaleDateString("en-CA")}. ${tasks.length} made-up pages, ${runs} run(s) on each model.

${table}

- **Success**: every expected catch found, nothing wrong added, and every quote real.
- **Wrong catches**: flagged sentences that are not expected catches. Two of the pages are fair and have none.
- **Total time**: median, including any retry. **Cost**: list price, including retries and thinking.
- **Resent**: how often a request failed, usually because the server was full or a limit was reached, and was sent again.
- Failed requests count as failures in every percentage.
`);
await writeFile(new URL("results.json", import.meta.url), JSON.stringify(records, null, 2));
console.log(`\n${table}\n\nSaved to eval/results.md`);
