// Relay between the extension and the Watchwise app page. Classic content script.
// Extension -> app: {source:"watchwise-ext", type:"hello"|"queue", items}
// App -> extension: {source:"watchwise-app", type:"ready"|"ack", id, result}
// Bridge -> worker on ready: {type:"appReady"} (background-tab sync: the app is up).
// Search: worker {type:"appRequest", reqId, op, query?, tvId?} <-> page request/response (see app side).
(function () {
  const W = (globalThis.Watchwise = globalThis.Watchwise || {});

  function createBridge(win, chromeApi) {
    const post = (msg) => win.postMessage({ source: "watchwise-ext", ...msg }, win.location.origin);

    async function sendQueue() {
      try {
        const { queue = [] } = await chromeApi.storage.local.get("queue");
        post({ type: "queue", items: queue });
      } catch (e) {
        // extension context gone (reloaded); nothing to do
      }
    }

    const pending = new Map(); // reqId -> sendResponse for relayed search requests

    function onMessage(event) {
      if (event.source !== win) return;
      const d = event.data;
      if (!d || d.source !== "watchwise-app") return;
      if (d.type === "response") {
        const respond = pending.get(d.reqId);
        if (!respond) return;
        pending.delete(d.reqId);
        const out = { ok: !!d.ok };
        if (d.data !== undefined) out.data = d.data;
        if (d.error !== undefined) out.error = d.error;
        try {
          respond(out);
        } catch (e) {
          // worker gone
        }
      } else if (d.type === "ready") {
        sendQueue();
        try {
          const p = chromeApi.runtime.sendMessage({ type: "appReady" });
          if (p && p.catch) p.catch(() => {});
        } catch (e) {
          // extension context gone
        }
      } else if (d.type === "upcoming" && Array.isArray(d.items)) {
        try {
          const p = chromeApi.runtime.sendMessage({ type: "upcoming", items: d.items });
          if (p && p.catch) p.catch(() => {});
        } catch (e) {
          // extension context gone
        }
      } else if (d.type === "ack" && d.id != null) {
        try {
          const p = chromeApi.runtime.sendMessage({ type: "ack", id: d.id, result: d.result });
          if (p && p.catch) p.catch(() => {});
        } catch (e) {
          // extension context gone
        }
      }
    }

    function onChanged(changes, area) {
      if (area === "local" && changes && changes.queue) sendQueue();
    }

    // Popup search relayed by the worker: ask the page, answer with the matching response.
    function onRuntimeMessage(msg, sender, sendResponse) {
      if (!msg || msg.type !== "appRequest" || msg.reqId == null) return false;
      const req = { type: "request", reqId: msg.reqId, op: msg.op };
      if (msg.query !== undefined) req.query = msg.query;
      if (msg.tvId !== undefined) req.tvId = msg.tvId;
      pending.set(msg.reqId, sendResponse);
      post(req);
      return true;
    }

    win.addEventListener("message", onMessage);
    if (chromeApi.runtime.onMessage) chromeApi.runtime.onMessage.addListener(onRuntimeMessage);
    chromeApi.storage.onChanged.addListener(onChanged);
    post({ type: "hello" });
    return { onMessage, onChanged, sendQueue, onRuntimeMessage };
  }

  W.createBridge = createBridge;

  if (typeof window !== "undefined" && typeof chrome !== "undefined" && chrome.storage && !window.__watchwiseBridge) {
    window.__watchwiseBridge = true;
    createBridge(window, chrome);
  }
})();
