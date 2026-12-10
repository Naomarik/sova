// New Session Tab Demo, the page. Two routes:
//   #/new-session  the tab Sova draws in New Session: a small form, Sova's main button worded by it, its
//                  own steps (a pretend "getting ready"), then sova:start-session and the result.
//   #/             its own page: opens New Session on its tab, or starts a session itself.
// Plain browser JS, no build. Contract: Sova's docs/customization.md, "A tab in New Session".
const $ = (id) => document.getElementById(id);
const post = (msg) => parent.postMessage(msg, location.origin);

// Follow Sova's theme, as every extension page does (§app.extensions/design-css).
function followTheme() {
  try {
    const src = parent.document.documentElement;
    const copy = () => {
      const t = src.getAttribute("data-theme");
      if (t) document.documentElement.setAttribute("data-theme", t);
      else document.documentElement.removeAttribute("data-theme");
      document.documentElement.style.cssText = src.style.cssText;
    };
    copy();
    new MutationObserver(copy).observe(src, { attributes: true, attributeFilter: ["style", "data-theme", "class"] });
  } catch {
    // opened on its own, outside Sova
  }
}
followTheme();

const route = () => location.hash.replace(/^#\/?/, "");

// ---- the tab ------------------------------------------------------------------------------------
let context = null;
let busy = false;

function primary() {
  const ready = !!$("name").value.trim();
  post({ type: "sova:primary", label: busy ? "Getting Ready…" : "Start", enabled: ready && !busy, busy });
}

function size() {
  post({ type: "sova:size", height: Math.ceil(document.documentElement.scrollHeight) });
}

function request() {
  const req = { type: "sova:start-session", id: `demo-${Date.now()}` };
  if ($("kind").value === "cwd") req.cwd = $("cwd").value.trim();
  else {
    req.target = $("target").value.trim();
    req.remoteCwd = $("remote-cwd").value.trim();
  }
  return req;
}

async function steps() {
  busy = true;
  $("error").textContent = "";
  primary();
  for (const [i, words] of ["Checking the name", "Getting the place ready", "Almost there"].entries()) {
    $("progress").textContent = `${words}… (${i + 1} of 3)`;
    await new Promise((r) => setTimeout(r, 400));
  }
  $("progress").textContent = "Asking Sova to create the session…";
  post(request());
}

function showTab() {
  $("tab").classList.remove("hidden");
  $("kind").addEventListener("change", () => {
    $("cwd-row").classList.toggle("hidden", $("kind").value !== "cwd");
    $("target-row").classList.toggle("hidden", $("kind").value !== "target");
    size();
  });
  $("name").addEventListener("input", primary);
  addEventListener("message", (e) => {
    if (e.origin !== location.origin || e.source !== parent) return;
    const m = e.data;
    if (m?.type === "sova:new-session-context") {
      context = m;
      $("where").textContent = `Contract ${m.contract} · sessions start on ${m.hostLabel}${m.host ? ` (${m.host})` : ""}.`;
      primary();
      size();
    } else if (m?.type === "sova:primary-pressed") {
      if (!busy) void steps();
    } else if (m?.type === "sova:start-session-result") {
      busy = false;
      if (m.ok) $("progress").textContent = `Created ${m.path}.`;
      else {
        $("progress").textContent = "";
        $("error").textContent = m.error;
      }
      primary();
    }
  });
  primary();
  size();
}

// ---- its own page --------------------------------------------------------------------------------
async function showHome() {
  $("home").classList.remove("hidden");
  try {
    const r = await fetch("/api/commands");
    const n = (await r.json())?.server?.extensionContract;
    $("contract").textContent = typeof n === "number" && n >= 23 ? `Sova speaks contract 1.${n}: its New Session tab is there.` : "This Sova has no New Session tab (contract below 1.23).";
  } catch {
    $("contract").textContent = "Couldn't ask Sova.";
  }
  $("open-tab").addEventListener("click", () => post({ type: "sova:open-new-session", tab: true }));
  $("start-here").addEventListener("click", () => post({ type: "sova:start-session", cwd: "/tmp", id: "home" }));
  addEventListener("message", (e) => {
    if (e.origin !== location.origin || e.source !== parent) return;
    if (e.data?.type === "sova:start-session-result") $("home-result").textContent = e.data.ok ? `Opened ${e.data.path}` : `Couldn't: ${e.data.error}`;
  });
}

if (route().startsWith("new-session")) showTab();
else void showHome();
