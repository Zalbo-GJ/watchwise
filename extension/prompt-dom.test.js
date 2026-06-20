// Runs prompt.js against a tiny fake DOM to check the message replies and the toast's live region.
import test from "node:test";
import assert from "node:assert/strict";

class El {
  constructor(tag) {
    this.tagName = tag.toUpperCase();
    this.children = [];
    this.attrs = {};
    this.parentNode = null;
    this._text = "";
    this.textAtInsert = null;
  }
  // Visible text, through the shadow root, leaving out <style>.
  get textContent() {
    if (this.tagName === "STYLE") return "";
    const kids = [...(this.shadow ? this.shadow.children : []), ...this.children];
    return this._text + kids.map((c) => (typeof c === "string" ? c : c.textContent)).join("");
  }
  set textContent(v) { this._text = String(v); }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  addEventListener(t, fn) { (this.handlers ||= {})[t] = fn; }
  click() { this.handlers?.click?.(); }
  focus() {}
  attachShadow() { this.shadow = new El("#shadow"); return this.shadow; }
  append(...nodes) { for (const n of nodes) this.appendChild(n); }
  appendChild(n) {
    if (typeof n !== "string") {
      if (n.parentNode) n.parentNode.children = n.parentNode.children.filter((c) => c !== n);
      n.parentNode = this;
      if (this === document.documentElement) n.textAtInsert = n.textContent;
    }
    this.children.push(n);
    return n;
  }
  remove() {
    if (this.parentNode) this.parentNode.children = this.parentNode.children.filter((c) => c !== this);
    this.parentNode = null;
  }
}

const document = {
  documentElement: new El("html"),
  fullscreenElement: null,
  activeElement: null,
  createElement: (t) => new El(t),
  addEventListener() {},
  removeEventListener() {},
};
let listener = null;
const sentMsgs = [];
let nextReply;
const timers = [];
globalThis.setTimeout = (fn, ms) => { timers.push({ fn, ms }); return timers.length; };
globalThis.clearTimeout = (id) => { if (timers[id - 1]) timers[id - 1].fn = null; };
globalThis.window = globalThis;
globalThis.top = globalThis;
globalThis.document = document;
globalThis.chrome = {
  runtime: { onMessage: { addListener: (fn) => { listener = fn; } }, sendMessage: async (m) => { sentMsgs.push(m); return nextReply; } },
};
await import("./prompt.js?dom");

const D = { kind: "episode", show: "Dark", season: 2, episode: 3 };
function send(msg) {
  let reply;
  listener(msg, {}, (r) => { reply = r; });
  return reply;
}
const flush = () => new Promise((r) => setImmediate(r));
const hosts = (id) => document.documentElement.children.filter((c) => c.id === id);

test("toast replies shown:true and fills its live region after it is on the page", () => {
  assert.deepEqual(send({ type: "toast", kind: "recognised", detection: D, needsSeason: false }), { shown: true });
  const [host] = hosts("watchwise-toast-host");
  assert.ok(host);
  // inserted without its message, text set afterwards, so the live region announces it
  assert.doesNotMatch(host.textAtInsert, /tracking/);
  assert.match(host.textContent, /Watchwise is tracking — Dark · S2 E3/);
});

test("with the card up, a toast is not shown and replies shown:false", () => {
  assert.deepEqual(send({ type: "ask", detection: D }), { shown: true });
  assert.equal(hosts("watchwise-toast-host").length, 0); // the card replaced the toast
  assert.deepEqual(send({ type: "toast", kind: "logged", detection: D }), { shown: false });
  assert.equal(hosts("watchwise-toast-host").length, 0);
});

const walk = (el, out = []) => {
  if (typeof el === "string") return out;
  out.push(el);
  for (const c of [...(el.shadow ? el.shadow.children : []), ...el.children]) walk(c, out);
  return out;
};
const buttons = () => hosts("watchwise-prompt-host").flatMap((h) => walk(h)).filter((e) => e.tagName === "BUTTON");

test("after Yes the card offers five star buttons; clicking one rates and closes", async () => {
  for (const h of hosts("watchwise-prompt-host")) h.remove();
  const d = { ...D, id: "det-1", show: "Rate Me" };
  send({ type: "ask", detection: d });
  buttons().find((b) => b.className === "yes").click();
  assert.deepEqual(sentMsgs.at(-1), { type: "confirm", answer: "yes", detection: d });
  await flush();
  const stars = buttons().filter((b) => /^Rate \d out of 5$/.test(b.attrs["aria-label"]));
  assert.deepEqual(stars.map((b) => b.attrs["aria-label"]), [1, 2, 3, 4, 5].map((n) => `Rate ${n} out of 5`));
  assert.match(hosts("watchwise-prompt-host")[0].textContent, /Saved ✓ · Rate it\?/);
  stars[2].click();
  assert.deepEqual(sentMsgs.at(-1), { type: "rate", id: "det-1", rating: 3, detection: d });
  assert.equal(hosts("watchwise-prompt-host").length, 0);
});

test("the rating view closes by itself after 8000 ms", async () => {
  const d = { ...D, id: "det-2", show: "Timeout Show" };
  send({ type: "ask", detection: d });
  buttons().find((b) => b.className === "yes").click();
  await flush();
  assert.equal(hosts("watchwise-prompt-host").length, 1);
  const t = timers.filter((x) => x.fn).at(-1);
  assert.equal(t.ms, 8000);
  t.fn();
  assert.equal(hosts("watchwise-prompt-host").length, 0);
});

test("an invalid Yes closes the card instead of offering a rating", async () => {
  const d = { ...D, id: "det-3", show: "Invalid Show" };
  send({ type: "ask", detection: d });
  nextReply = { ok: true, result: "invalid" };
  buttons().find((b) => b.className === "yes").click();
  await flush();
  nextReply = undefined;
  assert.equal(hosts("watchwise-prompt-host").length, 0);
});

test("a queued or already-tracked Yes offers the rating", async () => {
  for (const result of ["queued", "already"]) {
    const d = { ...D, id: `det-${result}`, show: `Show ${result}` };
    send({ type: "ask", detection: d });
    nextReply = { ok: true, result };
    buttons().find((b) => b.className === "yes").click();
    await flush();
    nextReply = undefined;
    assert.match(hosts("watchwise-prompt-host")[0].textContent, /Saved ✓ · Rate it\?/);
    for (const h of hosts("watchwise-prompt-host")) h.remove();
  }
});
