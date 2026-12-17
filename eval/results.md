# Benchmark results

Run on 2026-12-17. 12 made-up pages, 1 run(s) on each model.

| Model | Success | Catches found | Wrong catches | Valid JSON | Quotes real, first try | Quotes real, after retry | First words | Total time | Cost per page | Resent | Failed requests |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Gemini 3.8 Flash | 92% | 13 of 14 | 0 | 92% | 92% | 92% | 26.41s | 27.39s | $0.000490 | 38 | 1 |
| Gemini 3.5 Flash-Lite | 100% | 14 of 14 | 0 | 100% | 100% | 100% | 0.75s | 0.96s | $0.000282 | 0 | 0 |

- **Success**: every expected catch found, nothing wrong added, and every quote real.
- **Wrong catches**: flagged sentences that are not expected catches. Two of the pages are fair and have none.
- **Total time**: median, including any retry. **Cost**: list price, including retries and thinking.
- **Resent**: how often a request failed, usually because the server was full or a limit was reached, and was sent again.
- Failed requests count as failures in every percentage.
