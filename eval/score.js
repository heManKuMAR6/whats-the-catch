import { MODELS } from "../extension/lib/gemini.js";
import { normalize } from "../extension/lib/check.js";

// found: expected catches that some quote covers. extra: quotes that cover none of them.
export function score(catches, expected) {
  const quotes = catches.map((c) => normalize(c.quote));
  const found = expected.filter((phrase) => quotes.some((q) => q.includes(phrase))).length;
  const extra = quotes.filter((q) => !expected.some((phrase) => q.includes(phrase))).length;
  return { found, extra, correct: found === expected.length && extra === 0 };
}

export function median(numbers) {
  const sorted = numbers.toSorted((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

export function resultsTable(records) {
  const rows = [...new Set(records.map((r) => r.model))].map((model) => {
    const all = records.filter((r) => r.model === model);
    const done = all.filter((r) => !r.requestError);
    const sum = (list, value) => list.reduce((total, r) => total + value(r), 0);
    const percent = (test) => `${Math.round((100 * done.filter(test).length) / all.length)}%`;
    const seconds = (key) => (done.length ? `${(median(done.map((r) => r[key])) / 1000).toFixed(2)}s` : "n/a");
    return `| ${[
      MODELS[model].label,
      percent((r) => r.correct),
      `${sum(done, (r) => r.found)} of ${sum(all, (r) => r.expected)}`,
      sum(done, (r) => r.extra),
      percent((r) => r.attempts[0].shapeOk),
      percent((r) => r.attempts[0].errors.length === 0),
      percent((r) => r.ok),
      seconds("firstTextMs"),
      seconds("totalMs"),
      done.length ? `$${(sum(done, (r) => r.cost) / done.length).toFixed(6)}` : "n/a",
      sum(all, (r) => r.waits),
      all.length - done.length,
    ].join(" | ")} |`;
  });
  return [
    "| Model | Success | Catches found | Wrong catches | Valid JSON | Quotes real, first try | Quotes real, after retry | First words | Total time | Cost per page | Resent | Failed requests |",
    "|---|---|---|---|---|---|---|---|---|---|---|---|",
    ...rows,
  ].join("\n");
}
