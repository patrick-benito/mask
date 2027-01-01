interface Destination {
  email: string;
  verified: boolean;
  source: string;
}

interface Alias {
  id: string;
  localPart: string;
  address: string;
  note: string;
  enabled: boolean;
  destinations: string[];
  expiresAt: string | null;
  maxForwards: number | null;
  forwardCount: number;
  stats?: { forwarded: number; blocked: number };
}

interface LogEntry {
  timestamp: string;
  sender: string;
  subject: string;
  action: string;
  detail: string;
}

interface ConfigResponse {
  aliasDomain: string;
  defaultDestination: string;
  destinations: Destination[];
  liveDestinations: boolean;
}

const state = {
  config: null as ConfigResponse | null,
  aliases: [] as Alias[],
  status: "",
  query: "",
};

const $ = <T extends HTMLElement>(id: string) => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing #${id}`);
  return el as T;
};

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    ...init,
    headers: {
      "content-type": "application/json",
      ...(init?.headers || {}),
    },
  });
  const body = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) throw new Error(body.error || `Request failed (${response.status})`);
  return body;
}

function banner(message: string | null) {
  const el = $("banner");
  if (!message) {
    el.hidden = true;
    el.textContent = "";
    return;
  }
  el.hidden = false;
  el.textContent = message;
}

function formatDate(value: string | null): string {
  if (!value) return "Never";
  return new Date(value).toLocaleString();
}

async function loadAll() {
  const [me, config, stats, aliases] = await Promise.all([
    api<{ email: string }>("/api/me"),
    api<ConfigResponse>("/api/config"),
    api<{ aliases: number; active: number; forwarded: number; blocked: number }>("/api/stats"),
    api<{ aliases: Alias[] }>(`/api/aliases?${new URLSearchParams({
      q: state.query,
      status: state.status,
    })}`),
  ]);

  state.config = config;
  state.aliases = aliases.aliases;
  $("user-email").textContent = me.email;
  $("stat-aliases").textContent = String(stats.aliases);
  $("stat-active").textContent = String(stats.active);
  $("stat-forwarded").textContent = String(stats.forwarded);
  $("stat-blocked").textContent = String(stats.blocked);
  renderAliases();
}

function renderAliases() {
  const root = $("alias-list");
  if (!state.aliases.length) {
    root.innerHTML = `<p class="empty">No aliases yet. Create one to start masking your inbox.</p>`;
    return;
  }

  root.innerHTML = state.aliases
    .map((alias) => {
      const stats = alias.stats ?? { forwarded: 0, blocked: 0 };
      return `<article class="card" data-id="${alias.id}">
        <div>
          <div class="addr">
            <h2>${escapeHtml(alias.address)}</h2>
            <span class="tag ${alias.enabled ? "on" : "off"}">${alias.enabled ? "Active" : "Disabled"}</span>
          </div>
          <p>${escapeHtml(alias.note || "No note")} · ${stats.forwarded} forwarded · ${stats.blocked} blocked</p>
        </div>
        <div class="actions">
          <button type="button" data-copy="${escapeHtml(alias.address)}">Copy</button>
          <button type="button" class="switch" role="switch" aria-checked="${alias.enabled}" data-toggle="${alias.id}" aria-label="Toggle ${escapeHtml(alias.address)}"></button>
          <button type="button" data-open="${alias.id}">Activity</button>
          <button type="button" class="danger" data-delete="${alias.id}">Delete</button>
        </div>
      </article>`;
    })
    .join("");
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function fillDestinations() {
  const box = $("destination-options");
  const destinations = state.config?.destinations ?? [];
  const selected = state.config?.defaultDestination;
  box.innerHTML = destinations
    .map(
      (item) => `<label>
        <input type="checkbox" name="destination" value="${escapeHtml(item.email)}" ${
          item.email === selected ? "checked" : ""
        } ${item.verified ? "" : "disabled"} />
        ${escapeHtml(item.email)}${item.verified ? "" : " (pending)"}
      </label>`,
    )
    .join("");
  $("add-destination").hidden = !state.config?.liveDestinations;
}

function previewAddress() {
  const local = $<HTMLInputElement>("local-part").value.trim().toLowerCase();
  const domain = state.config?.aliasDomain || "example.com";
  $("preview-address").textContent = local ? `${local}@${domain}` : `alias@${domain}`;
}

async function openCreate() {
  fillDestinations();
  $<HTMLInputElement>("local-part").value = "";
  $<HTMLInputElement>("note").value = "";
  $<HTMLInputElement>("expires").value = "";
  $<HTMLInputElement>("max-forwards").value = "";
  previewAddress();
  $<HTMLDialogElement>("create-dialog").showModal();
  $<HTMLInputElement>("local-part").focus();
}

async function createAlias(event: SubmitEvent) {
  const dialog = $<HTMLDialogElement>("create-dialog");
  const submitter = event.submitter as HTMLButtonElement | null;
  if (submitter?.value !== "create") return;
  event.preventDefault();

  const destinations = [...document.querySelectorAll<HTMLInputElement>('input[name="destination"]:checked')].map(
    (input) => input.value,
  );
  const expires = $<HTMLInputElement>("expires").value;
  const max = $<HTMLInputElement>("max-forwards").value;

  try {
    await api("/api/aliases", {
      method: "POST",
      body: JSON.stringify({
        localPart: $<HTMLInputElement>("local-part").value,
        generate: !$<HTMLInputElement>("local-part").value.trim(),
        prefix: $<HTMLInputElement>("note").value,
        note: $<HTMLInputElement>("note").value,
        destinations,
        expiresAt: expires ? new Date(expires).toISOString() : null,
        maxForwards: max ? Number(max) : null,
      }),
    });
    dialog.close();
    banner(null);
    await loadAll();
  } catch (error) {
    banner(error instanceof Error ? error.message : "Could not create alias");
  }
}

async function openDetail(id: string) {
  const alias = state.aliases.find((item) => item.id === id);
  if (!alias) return;
  $("detail-address").textContent = alias.address;
  $("detail-note").textContent = alias.note || "No note";
  $("detail-meta").innerHTML = `
    <dt>Destinations</dt><dd>${escapeHtml(alias.destinations.join(", "))}</dd>
    <dt>Expires</dt><dd>${escapeHtml(formatDate(alias.expiresAt))}</dd>
    <dt>Forwards</dt><dd>${alias.forwardCount}${alias.maxForwards ? ` / ${alias.maxForwards}` : ""}</dd>
  `;
  const { logs } = await api<{ logs: LogEntry[] }>(`/api/aliases/${id}/logs`);
  $("detail-logs").innerHTML = logs.length
    ? logs
        .map(
          (log) => `<li>
            <strong>${escapeHtml(log.action)}</strong> · ${escapeHtml(formatDate(log.timestamp))}<br />
            ${escapeHtml(log.sender)} · ${escapeHtml(log.subject || "(no subject)")}
          </li>`,
        )
        .join("")
    : `<li>No activity yet.</li>`;
  $<HTMLDialogElement>("detail-dialog").showModal();
}

function bind() {
  $("new-alias").addEventListener("click", () => void openCreate());
  $("generate").addEventListener("click", async () => {
    const prefix = $<HTMLInputElement>("note").value || "alias";
    const { localPart } = await api<{ localPart: string }>("/api/aliases/generate", {
      method: "POST",
      body: JSON.stringify({ prefix }),
    });
    $<HTMLInputElement>("local-part").value = localPart;
    previewAddress();
  });
  $("local-part").addEventListener("input", previewAddress);
  $("create-form").addEventListener("submit", (event) => void createAlias(event as SubmitEvent));
  $("close-detail").addEventListener("click", () => $<HTMLDialogElement>("detail-dialog").close());
  $("search").addEventListener("input", (event) => {
    state.query = (event.target as HTMLInputElement).value;
    void loadAll().catch((error: unknown) => banner(String(error)));
  });
  document.querySelectorAll<HTMLButtonElement>(".chip").forEach((chip) => {
    chip.addEventListener("click", () => {
      document.querySelectorAll(".chip").forEach((item) => item.classList.remove("is-on"));
      chip.classList.add("is-on");
      state.status = chip.dataset.status || "";
      void loadAll().catch((error: unknown) => banner(String(error)));
    });
  });
  $("alias-list").addEventListener("click", async (event) => {
    const target = event.target as HTMLElement;
    const copy = target.closest<HTMLElement>("[data-copy]")?.dataset.copy;
    const toggle = target.closest<HTMLElement>("[data-toggle]")?.dataset.toggle;
    const open = target.closest<HTMLElement>("[data-open]")?.dataset.open;
    const del = target.closest<HTMLElement>("[data-delete]")?.dataset.delete;
    try {
      if (copy) {
        await navigator.clipboard.writeText(copy);
        banner(`Copied ${copy}`);
      } else if (toggle) {
        const alias = state.aliases.find((item) => item.id === toggle);
        if (!alias) return;
        await api(`/api/aliases/${toggle}`, {
          method: "PATCH",
          body: JSON.stringify({ enabled: !alias.enabled }),
        });
        await loadAll();
      } else if (open) {
        await openDetail(open);
      } else if (del) {
        const alias = state.aliases.find((item) => item.id === del);
        if (!alias) return;
        if (!confirm(`Delete ${alias.address}? Mail to this alias will stop.`)) return;
        await api(`/api/aliases/${del}`, { method: "DELETE" });
        await loadAll();
      }
    } catch (error) {
      banner(error instanceof Error ? error.message : "Something went wrong");
    }
  });
  $("add-destination-btn").addEventListener("click", async () => {
    try {
      await api("/api/destinations", {
        method: "POST",
        body: JSON.stringify({ email: $<HTMLInputElement>("new-destination").value }),
      });
      banner("Verification email sent. The address appears after it is confirmed.");
      state.config = await api<ConfigResponse>("/api/config");
      fillDestinations();
    } catch (error) {
      banner(error instanceof Error ? error.message : "Could not add destination");
    }
  });

  document.addEventListener("keydown", (event) => {
    const typing = ["INPUT", "TEXTAREA"].includes((event.target as HTMLElement).tagName);
    if (event.key === "/" && !typing) {
      event.preventDefault();
      $<HTMLInputElement>("search").focus();
    }
    if ((event.key === "n" || event.key === "N") && !typing) {
      event.preventDefault();
      void openCreate();
    }
  });
}

bind();
void loadAll().catch((error: unknown) => {
  banner(error instanceof Error ? error.message : "Unable to load Mask");
});
