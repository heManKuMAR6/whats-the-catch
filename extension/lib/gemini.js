// Talks to Gemini. Text arrives in pieces through onText; returns { text, usage }.

// USD per million tokens, checked 2026-12-15. Output includes thinking tokens.
// Gemini 3.8 Flash doubles on 2027-01-01.
export const MODELS = {
  "gemini-3.8-flash": { label: "Gemini 3.8 Flash", input: 0.75, output: 3.75 },
  "gemini-3.5-flash-lite": { label: "Gemini 3.5 Flash-Lite", input: 0.3, output: 2.5 },
};

export function costOf(model, usage) {
  return (usage.input * MODELS[model].input + usage.output * MODELS[model].output) / 1e6;
}

export async function askGemini({ model, apiKey, system, prompt, schema, onText, signal }) {
  const response = await fetch("https://generativelanguage.googleapis.com/v1beta/interactions", {
    method: "POST",
    signal,
    headers: { "content-type": "application/json", "x-goog-api-key": apiKey, "Api-Revision": "2026-05-20" },
    body: JSON.stringify({
      model,
      stream: true,
      store: false, // otherwise Google keeps the interaction
      system_instruction: system,
      input: prompt,
      generation_config: { thinking_level: "low", max_output_tokens: 4096 }, // thinking counts towards the limit
      response_format: { type: "text", mime_type: "application/json", schema },
    }),
  });
  if (!response.ok) throw await httpError(response);

  let text = "", usage;
  for await (const event of readEvents(response.body)) {
    if (event.event_type === "error") throw new Error(event.error.message);
    if (event.event_type === "step.delta" && event.delta.type === "text") {
      text += event.delta.text;
      onText(text);
    }
    if (event.event_type === "interaction.completed") {
      const u = event.interaction.usage;
      usage = { input: u.total_input_tokens, output: u.total_output_tokens + (u.total_thought_tokens ?? 0) };
    }
  }
  if (!usage) throw new Error("The connection closed before the reply finished");
  return { text, usage };
}

async function httpError(response) {
  const raw = await response.text();
  let message = raw.slice(0, 200);
  try {
    const body = JSON.parse(raw);
    message = (Array.isArray(body) ? body[0] : body).error.message;
  } catch { /* not the usual error shape: keep the raw text */ }
  return Object.assign(new Error(`HTTP ${response.status}: ${message}`), { status: response.status });
}

// Server-sent events: blocks separated by a blank line. A network chunk can end
// anywhere, even inside a character, so keep the unfinished tail in a buffer.
export async function* readEvents(body) {
  const reader = body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  while (true) {
    const { value, done } = await reader.read();
    buffer += done ? "\n\n" : value;
    const blocks = buffer.split(/\r?\n\r?\n/);
    buffer = blocks.pop();
    for (const block of blocks) {
      const data = block.split(/\r?\n/).filter((line) => line.startsWith("data:")).map((line) => line.slice(5).trim()).join("\n");
      if (data && data !== "[DONE]") yield JSON.parse(data);
    }
    if (done) return;
  }
}
