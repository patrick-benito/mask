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

async function loadAll() {
  const [config, aliases] = await Promise.all([
    api<ConfigResponse>("/api/config"),
    api<{ aliases: Alias[] }>(`/api/aliases?${new URLSearchParams({
      q: state.query,
      status: state.status,
    })}`),
  ]);

  state.config = config;
  state.aliases = aliases.aliases;
  fillAliasDomain();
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
            <h2>
              <button type="button" class="copy-addr" data-copy="${escapeHtml(alias.address)}" aria-label="Copy ${escapeHtml(alias.address)}">${escapeHtml(alias.address)}</button>
            </h2>
            <span class="tag ${alias.enabled ? "on" : "off"}">${alias.enabled ? "Active" : "Disabled"}</span>
          </div>
          <p>${stats.forwarded} forwarded · ${stats.blocked} blocked</p>
        </div>
        <div class="actions">
          <button type="button" class="switch" role="switch" aria-checked="${alias.enabled}" data-toggle="${alias.id}" aria-label="Toggle ${escapeHtml(alias.address)}"></button>
          <button type="button" class="danger" data-delete="${alias.id}">Delete</button>
        </div>
      </article>`;
    })
    .join("");
}

function wait(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function paintAliasEnabled(id: string, enabled: boolean) {
  const card = document.querySelector<HTMLElement>(`.card[data-id="${id}"]`);
  if (!card) return;
  card.querySelector("[data-toggle]")?.setAttribute("aria-checked", String(enabled));
  const tag = card.querySelector(".tag");
  if (!tag) return;
  tag.textContent = enabled ? "Active" : "Disabled";
  tag.classList.toggle("on", enabled);
  tag.classList.toggle("off", !enabled);
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function fillDestinations() {
  const select = $<HTMLSelectElement>("destination");
  const destinations = state.config?.destinations ?? [];
  const selected = state.config?.defaultDestination;
  select.innerHTML = destinations
    .map(
      (item) =>
        `<option value="${escapeHtml(item.email)}" ${item.email === selected ? "selected" : ""} ${
          item.verified ? "" : "disabled"
        }>${escapeHtml(item.email)}${item.verified ? "" : " (pending)"}</option>`,
    )
    .join("");
  $("add-destination").hidden = !state.config?.liveDestinations;
}

function fillAliasDomain() {
  const domain = state.config?.aliasDomain || "";
  $("alias-domain").textContent = domain ? `@${domain}` : "";
}

function confirmDelete(address: string): Promise<boolean> {
  const dialog = $<HTMLDialogElement>("delete-dialog");
  $("delete-address").textContent = address;
  dialog.returnValue = "";
  dialog.showModal();
  return new Promise((resolve) => {
    const onClose = () => {
      dialog.removeEventListener("close", onClose);
      resolve(dialog.returnValue === "delete");
    };
    dialog.addEventListener("close", onClose);
  });
}

async function openCreate() {
  fillDestinations();
  fillAliasDomain();
  $<HTMLInputElement>("local-part").value = "";
  $<HTMLDialogElement>("create-dialog").showModal();
  $<HTMLInputElement>("local-part").focus();
}

async function createAlias(event: SubmitEvent) {
  const dialog = $<HTMLDialogElement>("create-dialog");
  const submitter = event.submitter as HTMLButtonElement | null;
  if (submitter?.value !== "create") return;
  event.preventDefault();

  const destination = $<HTMLSelectElement>("destination").value;
  const localPart = $<HTMLInputElement>("local-part").value.trim();
  if (!localPart) {
    banner("Enter an alias");
    return;
  }

  try {
    await api("/api/aliases", {
      method: "POST",
      body: JSON.stringify({
        localPart,
        destinations: destination ? [destination] : [],
      }),
    });
    dialog.close();
    banner(null);
    await loadAll();
  } catch (error) {
    banner(error instanceof Error ? error.message : "Could not create alias");
  }
}

function bind() {
  $("new-alias").addEventListener("click", () => void openCreate());
  $("create-form").addEventListener("submit", (event) => void createAlias(event as SubmitEvent));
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
    const del = target.closest<HTMLElement>("[data-delete]")?.dataset.delete;
    try {
      if (copy) {
        await navigator.clipboard.writeText(copy);
        banner(`Copied ${copy}`);
      } else if (toggle) {
        const alias = state.aliases.find((item) => item.id === toggle);
        if (!alias) return;
        const next = !alias.enabled;
        alias.enabled = next;
        paintAliasEnabled(toggle, next);
        try {
          await api(`/api/aliases/${toggle}`, {
            method: "PATCH",
            body: JSON.stringify({ enabled: next }),
          });
          const hides =
            (state.status === "active" && !next) || (state.status === "disabled" && next);
          if (hides) {
            await wait(220);
            await loadAll();
          }
        } catch (error) {
          alias.enabled = !next;
          paintAliasEnabled(toggle, !next);
          throw error;
        }
      } else if (del) {
        const alias = state.aliases.find((item) => item.id === del);
        if (!alias) return;
        if (!(await confirmDelete(alias.address))) return;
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
