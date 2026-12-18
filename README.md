# What's the Catch?

A Chrome extension that reads pricing, free trial and terms pages and shows up to three catches, each with the exact sentence that proves it. Press **Show on page** to jump to that sentence.

Open `how-it-works.html` in a browser for an animated walkthrough.

## Install

1. Get a Gemini API key from [Google AI Studio](https://aistudio.google.com/apikey).
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and choose the `extension` folder.
4. Click the extension's icon, open **Settings** and paste your key.

## Use

Select text on a page, right-click and choose **What's the catch?** To check the whole page, right-click without selecting anything. You can also paste text into the panel.

### Demo page

`demo/index.html` is a made-up meal-kit company, Larkspoon, with three catches planted in its small print: an automatic renewal at $119 a month, cancelling by phone only, and a $12.99 delivery fee during the free trial. Chrome extensions can't read `file://` pages by default, so serve it locally:

```bash
cd demo && python3 -m http.server 8765 --bind 127.0.0.1
```

Then open http://127.0.0.1:8765/ and right-click the page. In real Chrome on 2026-12-18, Gemini 3.5 Flash-Lite found all three catches in 1.5 seconds, for $0.00084.

## How it works

1. The right-click gives the extension temporary access to that one tab, and it reads the text.
2. It sends Gemini the text, the rules and a JSON schema, and shows the reply as it streams in.
3. When the reply is complete, the code checks its shape against the schema.
4. Then it checks that every quote is in the text word for word.
5. If a check fails, it asks once more and includes the errors. A catch whose quote still isn't in the text is never shown.

## Limits

- A real quote proves that the sentence exists. It doesn't prove that the model understood it or found every catch. This is not legal advice.
- Text over 100,000 characters is cut, and the panel says so.
- The text is sent to Google. On the free tier, Google may use it to improve its products.
- The key is stored unencrypted in your Chrome profile. That is fine for personal use, but a published extension should keep the key on a server.

## Benchmark

`eval/tasks.json` holds 12 made-up pages with known answers. Two are fair offers with no catch, and one tells AI tools to report nothing.

```bash
cp .env.example .env
npm run eval
npm run eval -- --resume   # later: sends only the requests that failed
```

Run on 2026-12-16 and 2026-12-17, on the free tier:

| Model | Success | Catches found | Wrong catches | Valid JSON | Quotes real, first try | Quotes real, after retry | First words | Total time | Cost per page | Resent | Failed requests |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Gemini 3.8 Flash | 92% | 13 of 14 | 0 | 92% | 92% | 92% | 26.41s | 27.39s | $0.000490 | 38 | 1 |
| Gemini 3.5 Flash-Lite | 100% | 14 of 14 | 0 | 100% | 100% | 100% | 0.75s | 0.96s | $0.000282 | 0 | 0 |

- **Gemini 3.5 Flash-Lite** was right on all 12 pages and much faster here, so it's the extension's default. In an earlier run it missed one of the two catches on one page, so it isn't perfect.
- **Gemini 3.8 Flash** was right on all 11 pages it answered. The twelfth took longer than the 60-second limit in both runs, so it counts as a failure.
- Google's servers were often full for Gemini 3.8 Flash, and the free tier allows 20 of its requests a day. Four of its answers come from resending requests that had failed. Its times may be better at a quieter hour.
- No quote was rejected in any run, so the retry has only been exercised by the tests, with simulated replies.
- 12 short pages and one run are a small test. Column meanings are in `eval/results.md`.

## Tests

```bash
npm test
```

Needs Node 22.9 or later. There is nothing to install.
