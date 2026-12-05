/**
 * Locates the to-do candidate's controls strictly through the contract's observable
 * interface: ARIA roles, accessible names and visible text. Nothing here depends on
 * the candidate's markup, CSS classes, test ids or framework.
 */

const escapeRegExp = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
export const exactName = (name) => new RegExp(`^\\s*${escapeRegExp(name)}\\s*$`, "i");
export const startsWithName = (word) => new RegExp(`^\\s*${escapeRegExp(word)}\\b`, "i");

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
export const short = (text, max = 60) => {
  const value = String(text);
  return value.length > max ? `${value.slice(0, max)}…(${[...value].length} chars)` : value;
};

/** Polls `probe` (returning {ok, detail}) until ok or timeout; returns the last observation. */
export async function waitFor(probe, { timeout = 3000, interval = 100 } = {}) {
  const deadline = Date.now() + timeout;
  let last = { ok: false, detail: "not evaluated" };
  for (;;) {
    try {
      last = await probe();
    } catch (error) {
      last = { ok: false, detail: `probe error: ${error?.message ?? error}` };
    }
    if (last.ok || Date.now() >= deadline) return last;
    await sleep(interval);
  }
}

export const FILTER_ROLES = ["button", "radio", "tab", "link"];

export class TodoUi {
  constructor(page, { url, timeouts }) {
    this.page = page;
    this.url = url;
    this.timeouts = timeouts;
  }

  heading() { return this.page.getByRole("heading", { level: 1 }); }
  input() { return this.page.getByRole("textbox", { name: exactName("New task") }); }
  addButton() { return this.page.getByRole("button", { name: exactName("Add task") }); }
  list() { return this.page.getByRole("list", { name: exactName("Tasks") }); }
  items() { return this.list().getByRole("listitem"); }
  counts() { return this.page.getByRole("status", { name: exactName("Task counts") }); }
  alerts() { return this.page.getByRole("alert"); }
  toggleIn(item) { return item.getByRole("checkbox"); }
  editButtonIn(item) { return item.getByRole("button", { name: startsWithName("Edit") }); }
  deleteButtonIn(item) { return item.getByRole("button", { name: startsWithName("Delete") }); }
  editInputIn(item) { return item.getByRole("textbox", { name: startsWithName("Edit") }); }

  async open(target = this.page) {
    const response = await target.goto(this.url, { waitUntil: "load", timeout: this.timeouts.navigationMs });
    await this.inputOn(target).waitFor({ state: "visible", timeout: this.timeouts.navigationMs });
    return response;
  }

  inputOn(target) { return target.getByRole("textbox", { name: exactName("New task") }); }

  async reload() {
    await this.page.reload({ waitUntil: "load", timeout: this.timeouts.navigationMs });
    await this.input().waitFor({ state: "visible", timeout: this.timeouts.navigationMs });
  }

  async filter(name) {
    for (const role of FILTER_ROLES) {
      const locator = this.page.getByRole(role, { name: exactName(name) });
      if ((await locator.count()) === 1) return locator;
    }
    throw new Error(`filter control "${name}" (button|radio|tab|link) not found exactly once`);
  }

  async allFilters() {
    return Promise.all(["All", "Active", "Completed"].map((name) => this.filter(name)));
  }

  static isSelectedScript(el) {
    const attr = (name) => el.getAttribute(name);
    const current = attr("aria-current");
    return attr("aria-pressed") === "true" || attr("aria-checked") === "true"
      || (el instanceof HTMLInputElement && el.type === "radio" && el.checked)
      || attr("aria-selected") === "true" || (current !== null && current !== "false");
  }

  async selectedFilters() {
    const selected = [];
    for (const name of ["All", "Active", "Completed"]) {
      const control = await this.filter(name);
      if (await control.evaluate(TodoUi.isSelectedScript)) selected.push(name);
    }
    return selected;
  }

  async itemTexts() {
    if ((await this.list().count()) !== 1) return [];
    return this.items().evaluateAll((elements) => elements.map((element) => element.textContent ?? ""));
  }

  /** Index of the unique listitem whose text contains `title` exactly (code-point exact substring). */
  async indexOf(title) {
    const texts = await this.itemTexts();
    const matches = texts.map((text, index) => (text.includes(title) ? index : -1)).filter((index) => index >= 0);
    if (matches.length !== 1) throw new Error(`expected exactly one task containing ${JSON.stringify(short(title))}, found ${matches.length}`);
    return matches[0];
  }

  async item(title) { return this.items().nth(await this.indexOf(title)); }

  async waitForItemCount(count) {
    return waitFor(async () => {
      const actual = (await this.itemTexts()).length;
      return { ok: actual === count, detail: `listitems=${actual}, expected ${count}` };
    }, { timeout: this.timeouts.assertionMs });
  }

  async add(title, via = "button") {
    const before = (await this.itemTexts()).length;
    await this.input().fill(title);
    if (via === "enter") await this.input().press("Enter");
    else await this.addButton().click();
    return before;
  }

  async addExpectingTask(title, via = "button") {
    const before = await this.add(title, via);
    const result = await this.waitForItemCount(before + 1);
    if (!result.ok) throw new Error(`adding ${JSON.stringify(short(title))} did not create a task: ${result.detail}`);
  }

  async seed(titles, completedIndexes = []) {
    for (const title of titles) await this.addExpectingTask(title);
    for (const index of completedIndexes) {
      const item = await this.item(titles[index]);
      await this.toggleIn(item).click();
      const ok = await waitFor(async () => ({ ok: await this.toggleIn(item).isChecked(), detail: "checkbox not checked" }), { timeout: this.timeouts.assertionMs });
      if (!ok.ok) throw new Error(`could not complete ${titles[index]} during setup`);
    }
  }

  async readCounts() {
    const text = (await this.counts().textContent({ timeout: this.timeouts.assertionMs })) ?? "";
    const read = (word) => {
      const match = text.match(new RegExp(`(\\d+)\\s+${word}\\b`, "i"));
      return match ? Number(match[1]) : null;
    };
    return { active: read("active"), completed: read("completed"), total: read("total"), text: text.trim() };
  }

  async countsMatch(expected) {
    return waitFor(async () => {
      const actual = await this.readCounts();
      const ok = actual.active === expected.active && actual.completed === expected.completed && actual.total === expected.total;
      return { ok, detail: `counts "${actual.text}" expected ${expected.active} active, ${expected.completed} completed, ${expected.total} total` };
    }, { timeout: this.timeouts.assertionMs });
  }

  async visibleAlertTexts() {
    const texts = [];
    const alerts = this.alerts();
    const total = await alerts.count();
    for (let index = 0; index < total; index += 1) {
      const alert = alerts.nth(index);
      if (await alert.isVisible()) {
        const text = ((await alert.textContent()) ?? "").trim();
        if (text) texts.push(text);
      }
    }
    return texts;
  }

  async waitForAlert(pattern = /\S/) {
    return waitFor(async () => {
      const texts = await this.visibleAlertTexts();
      return { ok: texts.some((text) => pattern.test(text)), detail: `visible alerts: ${JSON.stringify(texts)}` };
    }, { timeout: this.timeouts.assertionMs });
  }

  /** Exact stored title of the task at `index`, read from its edit textbox, then cancelled. */
  async storedTitleAt(index) {
    const item = this.items().nth(index);
    await this.editButtonIn(item).click();
    const editor = this.editInputIn(item);
    await editor.waitFor({ state: "visible", timeout: this.timeouts.assertionMs });
    const value = await editor.inputValue();
    await editor.press("Escape");
    await editor.waitFor({ state: "detached", timeout: this.timeouts.assertionMs }).catch(() => undefined);
    return value;
  }

  async storedTitle(title) { return this.storedTitleAt(await this.indexOf(title)); }

  async focusedWithin(locator) {
    return locator.evaluate((element) => element.contains(document.activeElement));
  }

  async isFocused(locator) {
    if ((await locator.count()) !== 1) return false;
    return locator.evaluate((element) => element === document.activeElement);
  }

  /** Presses Tab until `locator` has focus (checks the current focus first). */
  async tabTo(locator, maxPresses = 80) {
    if (await this.isFocused(locator)) return true;
    for (let press = 0; press < maxPresses; press += 1) {
      await this.page.keyboard.press("Tab");
      if (await this.isFocused(locator)) return true;
    }
    return false;
  }

  async noHorizontalScroll() {
    return this.page.evaluate(() => {
      const root = document.scrollingElement ?? document.documentElement;
      const width = document.documentElement.clientWidth;
      return { ok: root.scrollWidth <= width + 1, detail: `scrollWidth=${root.scrollWidth}, clientWidth=${width}` };
    });
  }

  async withinViewport(locator, label) {
    const viewport = this.page.viewportSize();
    if (!(await locator.isVisible())) return { ok: false, detail: `${label} is not visible` };
    const box = await locator.boundingBox();
    if (!box) return { ok: false, detail: `${label} has no box` };
    const ok = box.width > 0 && box.height > 0 && box.x >= -1 && box.x + box.width <= viewport.width + 1;
    return { ok, detail: `${label} x=${Math.round(box.x)} w=${Math.round(box.width)} viewport=${viewport.width}` };
  }
}

/**
 * Browser-side persistence failure injection. Installed with addInitScript so it runs
 * before any candidate script, needing no cooperation from the application.
 */
export function storageFailureScript(mode) {
  return `(() => {
    const mode = ${JSON.stringify(mode)};
    const failure = (surface) => mode === "quota-exceeded"
      ? new DOMException("Injected quota exceeded at " + surface, "QuotaExceededError")
      : new Error("Injected storage write failure at " + surface);
    if (mode === "storage-unavailable") {
      for (const name of ["localStorage", "sessionStorage", "indexedDB"]) {
        try {
          Object.defineProperty(window, name, { configurable: true, get() { throw new DOMException("Injected: " + name + " unavailable", "SecurityError"); } });
        } catch (error) { /* reported by the probe */ }
      }
      return;
    }
    for (const method of ["setItem", "removeItem", "clear"]) {
      Storage.prototype[method] = function () { throw failure("Storage." + method); };
    }
    if (typeof IDBObjectStore !== "undefined") {
      for (const method of ["put", "add", "delete", "clear"]) {
        IDBObjectStore.prototype[method] = function () { throw failure("IDBObjectStore." + method); };
      }
    }
  })();`;
}

/** Confirms inside the page that the injection is in force (a verifier fault otherwise). */
export async function injectionActive(page, mode) {
  return page.evaluate((injected) => {
    if (injected === "storage-unavailable") {
      try { void window.localStorage; return false; } catch { /* expected */ }
      try { void window.indexedDB; return false; } catch { return true; }
    }
    try { window.localStorage.setItem("__mc_verifier_probe__", "1"); window.localStorage.removeItem("__mc_verifier_probe__"); return false; }
    catch (error) { return injected === "quota-exceeded" ? error?.name === "QuotaExceededError" : true; }
  }, mode);
}
