import { MODELS } from "./lib/gemini.js";
import { findCatches } from "./lib/find-catches.js";

const $ = (id) => document.getElementById(id);
const SETTINGS = { apiKey: "", model: "gemini-3.5-flash-lite" };
const MAX_CHARACTERS = 100_000;

let source = null;  // the tab and frame the text came from, or null when it was pasted
let running = null; // AbortController of the current request

for (const [id, { label }] of Object.entries(MODELS)) $("model").add(new Option(label, id));
const saved = await chrome.storage.local.get(SETTINGS);
for (const id of Object.keys(SETTINGS)) {
  $(id).value = saved[id];
  $(id).addEventListener("change", () => chrome.storage.local.set({ [id]: $(id).value.trim() }));
}

$("form").addEventListener("submit", (event) => {
  event.preventDefault();
  check();
});
$("text").addEventListener("input", () => {
  source = null;
  clearResult();
});

// A right-click on a page arrives here, whether or not the panel was already open.
chrome.storage.session.onChanged.addListener((changes) => receive(changes.request?.newValue));
receive((await chrome.storage.session.get("request")).request);

function receive(request) {
  if (!request) return;
  chrome.storage.session.remove("request"); // so reopening the panel does not run it again
  source = { tabId: request.tabId, frameId: request.frameId };
  $("text").value = request.text;
  if (request.text.trim()) return check();
  clearResult();
  setStatus("Chrome doesn't let extensions read this page. Copy the text and paste it above.", true);
}

async function check() {
  clearResult();
  const apiKey = $("apiKey").value.trim();
  if (!apiKey) {
    $("settings").open = true;
    $("apiKey").focus();
    return setStatus("Add your Gemini API key in Settings, then press Find the catch.", true);
  }

  const controller = running = new AbortController();
  const current = () => running === controller; // false once a newer check has started
  const fullText = $("text").value;
  const text = fullText.slice(0, MAX_CHARACTERS);
  const cut = fullText.length > text.length ? `\nThis text is very long, so only the first ${MAX_CHARACTERS.toLocaleString()} characters were checked.` : "";

  $("submit").disabled = true;
  $("reply").hidden = false;
  $("reply").open = true;
  setStatus("Reading the small print…");
  try {
    const result = await findCatches({
      text,
      apiKey,
      model: $("model").value,
      signal: controller.signal,
      onText: (partial) => { if (current()) $("stream").textContent = partial; },
      onRetry: (errors) => { if (current()) setStatus(`Answer rejected. Asking once more.\n${errors.join("\n")}`, true); },
    });
    if (current()) showResult(result, cut);
  } catch (error) {
    if (current()) setStatus(`The check failed. ${error.message}`, true);
  } finally {
    if (current()) {
      running = null;
      $("submit").disabled = false;
    }
  }
}

function showResult({ ok, catches, errors, attempts, firstTextMs, totalMs, cost }, cut) {
  const found = catches.length === 1 ? "1 catch found." : `${catches.length} catches found.`;
  if (!ok && catches.length === 0) {
    setStatus(`Gemini's answer failed the check twice, so it isn't shown.\n${errors.join("\n")}${cut}`, true);
  } else if (!ok) {
    setStatus(`${found} Another was left out because its quote isn't on the page.${cut}`);
  } else if (catches.length === 0) {
    setStatus(`No catch found in this text. Other pages may still have one.${cut}`);
  } else {
    setStatus(`${found} Every quote was matched to the text.${attempts.length > 1 ? " The first answer failed the check and was corrected." : ""}${cut}`);
  }
  $("catches").replaceChildren(...catches.map(card));
  $("metrics").textContent = `First words ${(firstTextMs / 1000).toFixed(1)}s · Total ${(totalMs / 1000).toFixed(1)}s · $${cost.toFixed(5)} at list price`;
  $("reply").open = false;
}

// Model output is untrusted, so it is only ever written with textContent.
function card({ headline, quote, action }) {
  const make = (tag, text = "") => Object.assign(document.createElement(tag), { textContent: text });
  const item = make("li");
  const evidence = make("blockquote");
  evidence.append(make("span", quote));
  item.append(make("h2", headline), evidence, make("p", action));
  if (source) {
    const { tabId, frameId } = source;
    const show = Object.assign(make("button", "Show on page"), { type: "button", className: "show" });
    show.addEventListener("click", async () => {
      if (!(await showOnPage(tabId, frameId, quote))) show.textContent = "Not found on the page now";
    });
    item.append(show);
  }
  return item;
}

async function showOnPage(tabId, frameId, quote) {
  try {
    const [{ result }] = await chrome.scripting.executeScript({
      target: { tabId, frameIds: [frameId] },
      args: [quote],
      func: (words) => {
        getSelection().removeAllRanges(); // search from the top of the page
        if (!window.find(words)) return false;
        getSelection().getRangeAt(0).startContainer.parentElement.scrollIntoView({ block: "center" });
        return true;
      },
    });
    return result;
  } catch {
    return false; // the tab was closed, or has moved to another page
  }
}

function setStatus(message, isError = false) {
  $("status").textContent = message;
  $("status").classList.toggle("error", isError);
}

// An old result must never sit next to different text.
function clearResult() {
  running?.abort();
  running = null;
  $("submit").disabled = false;
  $("catches").replaceChildren();
  $("metrics").textContent = "";
  $("stream").textContent = "";
  $("reply").hidden = true;
  setStatus("");
}
