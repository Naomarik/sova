// Client Tabs, its own page: one row per session with a client to pick. Plain browser JS, no build.
const said = document.getElementById("said");
const api = new URL("./api/sort", location.href);

// Follow Sova's theme, as every extension page does.
try {
  const from = parent.document.documentElement;
  const to = document.documentElement;
  const copy = () => {
    const theme = from.getAttribute("data-theme");
    if (theme) to.setAttribute("data-theme", theme);
    else to.removeAttribute("data-theme");
    to.style.cssText = from.style.cssText;
  };
  copy();
  new MutationObserver(copy).observe(from, { attributes: true, attributeFilter: ["style", "data-theme", "class"] });
} catch {
  // opened on its own, outside Sova
}

async function ask(init) {
  const r = await fetch(api, init);
  const body = await r.json().catch(() => null);
  if (!r.ok) throw new Error(body?.error ?? `HTTP ${r.status}`);
  return body;
}

function row(session, clients, i) {
  const li = document.createElement("li");
  const label = document.createElement("label");
  label.htmlFor = `s${i}`;
  const cwd = document.createElement("small");
  cwd.textContent = session.cwd;
  label.append(session.title, cwd);
  const select = document.createElement("select");
  select.id = `s${i}`;
  select.append(new Option("No client", ""), ...clients.map((c) => new Option(c.name, c.id)));
  select.value = session.client ?? "";
  let kept = select.value;
  select.addEventListener("change", async () => {
    select.disabled = true;
    try {
      await ask({ method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: session.id, client: select.value || null }) });
      kept = select.value;
      said.textContent = `"${session.title}" is under ${select.selectedOptions[0].text}.`;
    } catch (err) {
      select.value = kept;
      said.textContent = `Not saved: ${err.message}`;
    }
    select.disabled = false;
  });
  li.append(label, select);
  return li;
}

try {
  const { clients, sessions } = await ask();
  sessions.sort((a, b) => b.at - a.at);
  document.getElementById("sessions").append(...sessions.map((s, i) => row(s, clients, i)));
  said.textContent = sessions.length ? "" : "No open sessions on this computer yet.";
} catch (err) {
  said.textContent = `Couldn't read the sessions: ${err.message}`;
}
