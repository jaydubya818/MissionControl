import AxeBuilder from "@axe-core/playwright";
import { sha256Hex } from "./contract.mjs";
import { subjectIssues } from "./evidence.mjs";
import { TodoUi, injectionActive, short, sleep, storageFailureScript, waitFor } from "./ui.mjs";

export const VERIFIER_ID = "mc-todo-acceptance-browser/v1";

class StepAbort extends Error {}

/** Records per-assertion outcomes. A thrown step marks its assertion FAIL and stops the criterion. */
export class Recorder {
  constructor(criterion) {
    this.criterion = criterion;
    this.entries = new Map();
    this.observations = {};
  }

  check(id, ok, detail) {
    const entry = this.entries.get(id) ?? { status: "PASS", details: [] };
    if (!ok) entry.status = "FAIL";
    if (detail !== undefined) entry.details.push(`${ok ? "ok" : "FAIL"}: ${detail}`);
    this.entries.set(id, entry);
    return Boolean(ok);
  }

  require(id, ok, detail) {
    if (!this.check(id, ok, detail)) throw new StepAbort();
  }

  async step(id, action) {
    try {
      return await action();
    } catch (error) {
      if (error instanceof StepAbort) throw error;
      this.check(id, false, `exception: ${String(error?.message ?? error).split("\n")[0]}`);
      throw new StepAbort();
    }
  }

  observe(key, value) { this.observations[key] = value; }

  finish({ error, startedAt, completedAt, telemetry }) {
    const assertions = this.criterion.assertions.map((assertion) => {
      const entry = this.entries.get(assertion.id);
      return { id: assertion.id, text: assertion.text, status: entry ? entry.status : "NOT_REACHED", details: entry?.details ?? [] };
    });
    const failed = assertions.some((assertion) => assertion.status === "FAIL");
    const incomplete = assertions.some((assertion) => assertion.status === "NOT_REACHED");
    const status = failed ? "FAIL" : error || incomplete ? "ERROR" : "PASS";
    return {
      criterionId: this.criterion.id,
      title: this.criterion.title,
      status,
      startedAt: startedAt.toISOString(),
      completedAt: completedAt.toISOString(),
      durationMs: completedAt.getTime() - startedAt.getTime(),
      assertions,
      observations: { ...this.observations, pageErrors: telemetry.pageErrors, consoleErrors: telemetry.consoleErrors, dialogs: telemetry.dialogs },
      ...(error ? { error: String(error?.message ?? error).split("\n")[0] } : {}),
    };
  }
}

function attachTelemetry(page, telemetry) {
  page.on("pageerror", (error) => telemetry.pageErrors.push(String(error?.message ?? error)));
  page.on("console", (message) => {
    if (message.type() !== "error") return;
    const location = message.location()?.url ?? "";
    if (/\/favicon\.ico(\?|$)/.test(location)) return;
    telemetry.consoleErrors.push(message.text());
  });
  page.on("dialog", (dialog) => {
    telemetry.dialogs.push(`${dialog.type()}: ${dialog.message()}`);
    dialog.dismiss().catch(() => undefined);
  });
}

async function expectCounts(rec, id, ui, [active, completed, total], label) {
  const result = await ui.countsMatch({ active, completed, total });
  return rec.check(id, result.ok, `${label}: ${result.detail}`);
}

async function listShows(ui, titles) {
  return waitFor(async () => {
    const texts = await ui.itemTexts();
    const ok = texts.length === titles.length && titles.every((title, index) => texts[index].includes(title));
    return { ok, detail: `listed ${JSON.stringify(texts.map((text) => short(text.trim(), 40)))}, expected ${JSON.stringify(titles)}` };
  }, { timeout: ui.timeouts.assertionMs });
}

async function waitChecked(ui, item, expected) {
  return waitFor(async () => {
    const checked = await ui.toggleIn(item).isChecked();
    return { ok: checked === expected, detail: `checkbox checked=${checked}, expected ${expected}` };
  }, { timeout: ui.timeouts.assertionMs });
}

async function editTo(ui, title, replacement) {
  const item = await ui.item(title);
  await ui.editButtonIn(item).click();
  const editor = ui.editInputIn(item);
  await editor.waitFor({ state: "visible", timeout: ui.timeouts.assertionMs });
  await editor.fill(replacement);
  await editor.press("Enter");
  return { item, editor };
}

async function persistenceFailure(mode, { ui, page, rec, telemetry }) {
  await rec.step("a3", () => ui.open());
  const active = await injectionActive(page, mode);
  if (!active) throw new Error(`verifier fault: ${mode} injection is not in force`);
  rec.observe("injection", mode);
  await rec.step("a1", async () => {
    await ui.add("Task written while storage fails");
    const alert = await ui.waitForAlert(/sav|stor|persist/i);
    rec.check("a1", alert.ok, alert.detail);
  });
  await sleep(250);
  rec.check("a2", telemetry.pageErrors.length === 0, `uncaught page errors: ${JSON.stringify(telemetry.pageErrors)}`);
  await rec.step("a3", async () => {
    const headings = await ui.heading().count();
    const enabled = await ui.input().isEnabled();
    rec.check("a3", headings === 1 && enabled, `level-1 headings=${headings}, New task enabled=${enabled}`);
  });
}

async function storedEquals(rec, id, ui, title, label = "stored title") {
  const stored = await ui.storedTitle(title);
  const ok = stored === title;
  return rec.check(id, ok, ok ? `${label} exact (${[...title].length} code points)` : `${label} ${JSON.stringify(short(stored))} (code points ${JSON.stringify([...stored].map((c) => c.codePointAt(0).toString(16)).slice(0, 24))}) != ${JSON.stringify(short(title))}`);
}

async function keyboardSelectFilter(ui, name) {
  const page = ui.page;
  const target = await ui.filter(name);
  let reached = await ui.tabTo(target, 80);
  if (!reached) {
    const filters = await ui.allFilters();
    for (let press = 0; press < 80 && !reached; press += 1) {
      await page.keyboard.press("Tab");
      for (const control of filters) if (await ui.isFocused(control)) reached = true;
    }
    for (let press = 0; reached && press < 4 && !(await ui.isFocused(target)); press += 1) await page.keyboard.press("ArrowRight");
    reached = reached && (await ui.isFocused(target));
  }
  if (!reached) return { ok: false, detail: `"${name}" filter not reachable by Tab or arrow keys` };
  const selected = async () => (await ui.selectedFilters()).join(",") === name;
  if (!(await selected())) await page.keyboard.press("Enter");
  if (!(await selected())) await page.keyboard.press("Space");
  const result = await waitFor(async () => ({ ok: await selected(), detail: `selected filters: ${(await ui.selectedFilters()).join(",")}` }), { timeout: ui.timeouts.assertionMs });
  return result;
}

const FOCUS_RECORD_SCRIPT = () => {
  const describe = (element) => {
    const type = element.getAttribute("type");
    const name = (element.getAttribute("aria-label") || element.textContent || element.value || "").trim().slice(0, 40);
    return `${element.tagName.toLowerCase()}${type ? `[${type}]` : ""} "${name}"`;
  };
  const element = document.activeElement;
  if (!element || element === document.body || element === document.documentElement) return "body";
  if (window.__mcStops.some((stop) => stop.element === element)) return "repeat";
  const rect = element.getBoundingClientRect();
  window.__mcStops.push({ element, focused: window.__mcSignature(element), label: describe(element), width: rect.width, height: rect.height });
  return "recorded";
};

const FOCUS_SETUP_SCRIPT = () => {
  const style = (node, pseudo) => {
    if (!node) return "-";
    const s = getComputedStyle(node, pseudo);
    return [s.outlineStyle, s.outlineWidth, s.outlineColor, s.outlineOffset, s.boxShadow, s.borderTopColor, s.borderRightColor,
      s.borderBottomColor, s.borderLeftColor, s.borderTopWidth, s.borderBottomWidth, s.backgroundColor, s.color, s.textDecorationLine].join("|");
  };
  window.__mcSignature = (element) => [style(element), style(element, "::before"), style(element, "::after"), style(element.parentElement),
    style(element.previousElementSibling), style(element.nextElementSibling), ...[...(element.labels ?? [])].map((label) => style(label))].join("§");
  window.__mcStops = [];
};

export const CRITERIA = {
  "TODO-UI-01": {
    async run({ ui, rec }) {
      await rec.step("a1", async () => {
        await ui.open();
        const headings = await ui.heading().count();
        const named = await ui.page.getByRole("heading", { level: 1, name: /to-?do/i }).count();
        rec.check("a1", headings === 1 && named === 1, `level-1 headings=${headings}, named /to-?do/i=${named}`);
      });
      await rec.step("a2", async () => {
        rec.check("a2", (await ui.input().isVisible()) && (await ui.input().isEnabled()), "New task textbox visible and enabled");
        rec.check("a2", (await ui.addButton().isVisible()) && (await ui.addButton().isEnabled()), "Add task button visible and enabled");
      });
      await rec.step("a3", async () => {
        const lists = await ui.list().count();
        const items = lists === 1 ? await ui.items().count() : -1;
        rec.check("a3", lists === 1 && items === 0, `lists named Tasks=${lists}, listitems=${items}`);
      });
      await rec.step("a4", async () => {
        for (const control of await ui.allFilters()) rec.check("a4", await control.isVisible(), `filter visible: ${await control.textContent()}`);
        const selected = await ui.selectedFilters();
        rec.check("a4", selected.length === 1 && selected[0] === "All", `selected filters: ${JSON.stringify(selected)}`);
      });
      await rec.step("a5", () => expectCounts(rec, "a5", ui, [0, 0, 0], "initial"));
    },
  },

  "TODO-CRUD-01": {
    async run({ ui, rec }) {
      await rec.step("a1", () => ui.open());
      const title = "Buy oat milk";
      await rec.step("a1", async () => {
        await ui.add(title, "button");
        const count = await ui.waitForItemCount(1);
        rec.require("a1", count.ok, count.detail);
        rec.check("a1", (await ui.indexOf(title)) === 0, "listitem contains the title");
      });
      await rec.step("a2", async () => rec.check("a2", !(await ui.toggleIn(await ui.item(title)).isChecked()), "new task is not completed"));
      await rec.step("a3", async () => {
        const value = await ui.input().inputValue();
        rec.check("a3", value === "", `New task value after add: ${JSON.stringify(value)}`);
      });
    },
  },

  "TODO-CRUD-02": {
    async run({ ui, rec }) {
      await rec.step("a1", () => ui.open());
      const titles = ["First by Enter", "Second by Enter", "Third by Enter"];
      for (const [index, title] of titles.entries()) {
        await rec.step("a1", async () => {
          await ui.add(title, "enter");
          const count = await ui.waitForItemCount(index + 1);
          rec.require("a1", count.ok, `${title}: ${count.detail}`);
        });
        await rec.step("a2", async () => rec.check("a2", await ui.isFocused(ui.input()), `New task focused after submitting ${title}`));
      }
      await rec.step("a1", async () => {
        const shown = await listShows(ui, titles);
        rec.check("a1", shown.ok, shown.detail);
      });
    },
  },

  "TODO-CRUD-03": {
    async run({ ui, rec }) {
      await rec.step("a1", async () => {
        await ui.open();
        await ui.addExpectingTask("Original title");
        const item = await ui.item("Original title");
        await ui.editButtonIn(item).click();
        const editor = ui.editInputIn(item);
        await editor.waitFor({ state: "visible", timeout: ui.timeouts.assertionMs });
        const focused = await waitFor(async () => ({ ok: await ui.isFocused(editor), detail: "edit textbox focused" }), { timeout: ui.timeouts.assertionMs });
        rec.check("a1", focused.ok, focused.detail);
        const value = await editor.inputValue();
        rec.check("a1", value === "Original title", `edit textbox value ${JSON.stringify(value)}`);
        await editor.fill("Edited title");
        await editor.press("Enter");
      });
      await rec.step("a2", async () => {
        const shown = await listShows(ui, ["Edited title"]);
        rec.check("a2", shown.ok, shown.detail);
        const texts = await ui.itemTexts();
        rec.check("a2", !texts.some((text) => text.includes("Original title")), "old title no longer shown");
        rec.check("a2", (await ui.page.getByRole("textbox", { name: /^\s*Edit\b/i }).count()) === 0, "edit textbox closed");
      });
      await rec.step("a3", async () => {
        await ui.reload();
        const shown = await listShows(ui, ["Edited title"]);
        rec.check("a3", shown.ok, `after reload: ${shown.detail}`);
      });
    },
  },

  "TODO-CRUD-04": {
    async run({ ui, rec }) {
      await rec.step("a1", async () => {
        await ui.open();
        await ui.addExpectingTask("Keep me");
        const item = await ui.item("Keep me");
        await ui.editButtonIn(item).click();
        const editor = ui.editInputIn(item);
        await editor.waitFor({ state: "visible", timeout: ui.timeouts.assertionMs });
        await editor.fill("Changed but cancelled");
        await editor.press("Escape");
        const closed = await waitFor(async () => ({ ok: (await ui.page.getByRole("textbox", { name: /^\s*Edit\b/i }).count()) === 0, detail: "edit textbox still open" }), { timeout: ui.timeouts.assertionMs });
        rec.check("a1", closed.ok, closed.ok ? "edit textbox closed" : closed.detail);
      });
      await rec.step("a2", async () => {
        for (const phase of ["before reload", "after reload"]) {
          if (phase === "after reload") await ui.reload();
          const shown = await listShows(ui, ["Keep me"]);
          rec.check("a2", shown.ok, `${phase}: ${shown.detail}`);
          const texts = await ui.itemTexts();
          rec.check("a2", !texts.some((text) => text.includes("Changed but cancelled")), `${phase}: cancelled text not shown`);
        }
      });
    },
  },

  "TODO-CRUD-05": {
    async run({ ui, rec }) {
      await rec.step("a1", async () => {
        await ui.open();
        await ui.addExpectingTask("Finish report");
        await ui.toggleIn(await ui.item("Finish report")).click();
        const result = await waitChecked(ui, await ui.item("Finish report"), true);
        rec.check("a1", result.ok, result.detail);
      });
      await rec.step("a2", async () => {
        await ui.reload();
        const result = await waitChecked(ui, await ui.item("Finish report"), true);
        rec.check("a2", result.ok, `after reload: ${result.detail}`);
      });
    },
  },

  "TODO-CRUD-06": {
    async run({ ui, rec }) {
      await rec.step("a1", async () => {
        await ui.open();
        await ui.seed(["Water plants"], [0]);
        await ui.toggleIn(await ui.item("Water plants")).click();
        const result = await waitChecked(ui, await ui.item("Water plants"), false);
        rec.check("a1", result.ok, result.detail);
      });
      await rec.step("a2", async () => {
        await ui.reload();
        const result = await waitChecked(ui, await ui.item("Water plants"), false);
        rec.check("a2", result.ok, `after reload: ${result.detail}`);
      });
    },
  },

  "TODO-CRUD-07": {
    async run({ ui, rec, telemetry }) {
      const titles = ["Delete alpha", "Delete bravo", "Delete charlie"];
      await rec.step("a1", async () => {
        await ui.open();
        await ui.seed(titles);
        await ui.deleteButtonIn(await ui.item("Delete bravo")).click();
        const shown = await listShows(ui, ["Delete alpha", "Delete charlie"]);
        rec.check("a1", shown.ok, shown.detail);
      });
      rec.check("a2", telemetry.dialogs.length === 0, `native dialogs: ${JSON.stringify(telemetry.dialogs)}`);
      await rec.step("a3", async () => {
        await ui.reload();
        const shown = await listShows(ui, ["Delete alpha", "Delete charlie"]);
        rec.check("a3", shown.ok, `after reload: ${shown.detail}`);
      });
    },
  },

  "TODO-FLT-01": {
    async run({ ui, rec }) {
      await rec.step("a1", async () => {
        await ui.open();
        await ui.seed(["Filter alpha", "Filter bravo", "Filter charlie"], [1]);
      });
      const cases = [
        ["a1", "All", ["Filter alpha", "Filter bravo", "Filter charlie"]],
        ["a2", "Active", ["Filter alpha", "Filter charlie"]],
        ["a3", "Completed", ["Filter bravo"]],
      ];
      for (const [id, name, expected] of cases) {
        await rec.step(id, async () => {
          await (await ui.filter(name)).click();
          const shown = await listShows(ui, expected);
          rec.check(id, shown.ok, `${name}: ${shown.detail}`);
          const selected = await ui.selectedFilters();
          rec.check(id, selected.length === 1 && selected[0] === name, `selected filters: ${JSON.stringify(selected)}`);
        });
      }
    },
  },

  "TODO-FLT-02": {
    async run({ ui, rec }) {
      await rec.step("a1", async () => {
        await ui.open();
        await ui.seed(["Flow alpha", "Flow bravo"], [1]);
        await (await ui.filter("Active")).click();
        rec.require("a1", (await listShows(ui, ["Flow alpha"])).ok, "Active shows only Flow alpha before change");
        await ui.toggleIn(await ui.item("Flow alpha")).click();
        const shown = await listShows(ui, []);
        rec.check("a1", shown.ok, `after completing in Active: ${shown.detail}`);
      });
      await rec.step("a2", async () => {
        await (await ui.filter("Completed")).click();
        rec.require("a2", (await listShows(ui, ["Flow alpha", "Flow bravo"])).ok, "Completed shows both before change");
        await ui.toggleIn(await ui.item("Flow bravo")).click();
        const shown = await listShows(ui, ["Flow alpha"]);
        rec.check("a2", shown.ok, `after reopening in Completed: ${shown.detail}`);
      });
    },
  },

  "TODO-CNT-01": {
    async run({ ui, rec }) {
      await rec.step("a1", async () => {
        await ui.open();
        await expectCounts(rec, "a1", ui, [0, 0, 0], "initial");
      });
      const titles = ["Count alpha", "Count bravo", "Count charlie"];
      await rec.step("a2", async () => {
        for (const [index, title] of titles.entries()) {
          await ui.addExpectingTask(title);
          await expectCounts(rec, "a2", ui, [index + 1, 0, index + 1], `after adding ${title}`);
        }
      });
      await rec.step("a3", async () => {
        await ui.toggleIn(await ui.item("Count bravo")).click();
        await expectCounts(rec, "a3", ui, [2, 1, 3], "after completing bravo");
        await ui.toggleIn(await ui.item("Count bravo")).click();
        await expectCounts(rec, "a3", ui, [3, 0, 3], "after reopening bravo");
        await ui.toggleIn(await ui.item("Count alpha")).click();
        await expectCounts(rec, "a3", ui, [2, 1, 3], "after completing alpha");
        await ui.toggleIn(await ui.item("Count charlie")).click();
        await expectCounts(rec, "a3", ui, [1, 2, 3], "after completing charlie");
      });
      await rec.step("a6", async () => {
        for (const name of ["Active", "Completed", "All"]) {
          await (await ui.filter(name)).click();
          await expectCounts(rec, "a6", ui, [1, 2, 3], `with ${name} filter`);
        }
      });
      await rec.step("a4", async () => {
        await editTo(ui, "Count bravo", "Count bravo edited");
        rec.require("a4", (await listShows(ui, ["Count alpha", "Count bravo edited", "Count charlie"])).ok, "edit applied");
        await expectCounts(rec, "a4", ui, [1, 2, 3], "after editing bravo");
      });
      await rec.step("a5", async () => {
        await ui.deleteButtonIn(await ui.item("Count alpha")).click();
        await expectCounts(rec, "a5", ui, [1, 1, 2], "after deleting completed alpha");
        await ui.deleteButtonIn(await ui.item("Count bravo edited")).click();
        await expectCounts(rec, "a5", ui, [0, 1, 1], "after deleting active bravo");
      });
      await rec.step("a7", async () => {
        await ui.reload();
        await expectCounts(rec, "a7", ui, [0, 1, 1], "after reload");
      });
    },
  },

  "TODO-PER-01": {
    async run({ ui, rec, context, attach }) {
      const titles = ["Persist one", "Persist two", "Persist three"];
      const verify = async (target, id, label) => {
        const view = new TodoUi(target, { url: ui.url, timeouts: ui.timeouts });
        const shown = await listShows(view, titles);
        rec.check(id, shown.ok, `${label}: ${shown.detail}`);
        if (!shown.ok) return;
        const states = [];
        for (const title of titles) states.push(await view.toggleIn(await view.item(title)).isChecked());
        const statesOk = states.join() === "false,true,false";
        rec.check(id === "a1" ? "a2" : id, statesOk, `${label}: checked states ${JSON.stringify(states)}`);
        if (id === "a1") await expectCounts(rec, "a2", view, [2, 1, 3], label);
      };
      await rec.step("a1", async () => {
        await ui.open();
        await ui.seed(titles, [1]);
        await ui.reload();
        await verify(ui.page, "a1", "after reload");
      });
      await rec.step("a3", async () => {
        const tab = await context.newPage();
        attach(tab);
        const view = new TodoUi(tab, { url: ui.url, timeouts: ui.timeouts });
        await view.open(tab);
        await verify(tab, "a3", "new tab");
      });
    },
  },

  "TODO-PER-02": { injection: "write-throws", run: (ctx) => persistenceFailure("write-throws", ctx) },
  "TODO-PER-03": { injection: "quota-exceeded", run: (ctx) => persistenceFailure("quota-exceeded", ctx) },

  "TODO-PER-04": {
    injection: "storage-unavailable",
    async run({ ui, page, rec, telemetry }) {
      await rec.step("a1", async () => {
        await ui.open();
        rec.check("a1", (await ui.heading().count()) === 1, "heading rendered");
      });
      if (!(await injectionActive(page, "storage-unavailable"))) throw new Error("verifier fault: storage-unavailable injection is not in force");
      rec.observe("injection", "storage-unavailable");
      await rec.step("a2", async () => {
        await ui.add("Task without storage");
        const alert = await ui.waitForAlert(/sav|stor|persist/i);
        rec.check("a2", alert.ok, alert.detail);
      });
      await sleep(250);
      rec.check("a3", telemetry.pageErrors.length === 0, `uncaught page errors: ${JSON.stringify(telemetry.pageErrors)}`);
    },
  },

  "TODO-VAL-01": {
    async run({ ui, rec }) {
      await rec.step("a1", async () => {
        await ui.open();
        await ui.add("", "button");
        await sleep(300);
        rec.check("a1", (await ui.itemTexts()).length === 0, "no task after empty submit via button");
      });
      await rec.step("a2", async () => {
        const alert = await ui.waitForAlert();
        rec.check("a2", alert.ok, alert.detail);
      });
      await rec.step("a3", async () => {
        const invalid = await ui.input().getAttribute("aria-invalid");
        rec.check("a3", invalid === "true", `aria-invalid=${JSON.stringify(invalid)}`);
      });
      await rec.step("a1", async () => {
        await ui.add("", "enter");
        await sleep(300);
        rec.check("a1", (await ui.itemTexts()).length === 0, "no task after empty submit via Enter");
      });
    },
  },

  "TODO-VAL-02": {
    async run({ ui, rec }) {
      await rec.step("a1", async () => {
        await ui.open();
        await ui.add("   \t   ", "button");
        await sleep(300);
        rec.check("a1", (await ui.itemTexts()).length === 0, "no task after whitespace submit via button");
      });
      await rec.step("a2", async () => {
        const alert = await ui.waitForAlert();
        rec.check("a2", alert.ok, alert.detail);
      });
      await rec.step("a1", async () => {
        await ui.add("     ", "enter");
        await sleep(300);
        rec.check("a1", (await ui.itemTexts()).length === 0, "no task after whitespace submit via Enter");
      });
    },
  },

  "TODO-VAL-03": {
    async run({ ui, rec }) {
      await rec.step("a1", async () => {
        await ui.open();
        await ui.addExpectingTask("   Trim me please   ");
        await storedEquals(rec, "a1", ui, "Trim me please", "trimmed title");
      });
    },
  },

  "TODO-VAL-04": {
    async run({ ui, rec, params }) {
      const max = params.maxTitleLength;
      const exact = `M${"a".repeat(max - 2)}X`;
      const over = `N${"b".repeat(max - 1)}Y`;
      await rec.step("a1", async () => {
        await ui.open();
        await ui.addExpectingTask(exact);
        await storedEquals(rec, "a1", ui, exact, `${max}-character title`);
      });
      await rec.step("a2", async () => {
        await ui.input().fill(over);
        const entered = await ui.input().inputValue();
        await ui.addButton().click();
        await sleep(400);
        const count = (await ui.itemTexts()).length;
        const alert = await ui.waitForAlert();
        if ([...entered].length > max) {
          rec.check("a2", count === 1 && alert.ok, `${[...entered].length} characters submitted: tasks=${count}, ${alert.detail}`);
        } else {
          rec.check("a2", true, `entry limited to ${[...entered].length} characters before submission`);
          rec.observe("overLengthEntryLimited", [...entered].length);
        }
      });
      await rec.step("a3", async () => {
        const count = (await ui.itemTexts()).length;
        for (let index = 0; index < count; index += 1) {
          const stored = await ui.storedTitleAt(index);
          rec.check("a3", [...stored].length <= max, `task ${index + 1} stored length ${[...stored].length}`);
        }
      });
    },
  },

  "TODO-VAL-05": {
    async run({ ui, rec }) {
      await rec.step("a1", async () => {
        await ui.open();
        await ui.addExpectingTask("Keep this title");
        const { editor } = await editTo(ui, "Keep this title", "    ");
        const alert = await ui.waitForAlert();
        rec.check("a1", alert.ok, alert.detail);
        if ((await editor.count()) === 1 && (await editor.isVisible())) await editor.press("Escape");
      });
      await rec.step("a2", async () => {
        await ui.reload();
        const shown = await listShows(ui, ["Keep this title"]);
        rec.require("a2", shown.ok, `after reload: ${shown.detail}`);
        await storedEquals(rec, "a2", ui, "Keep this title");
      });
    },
  },

  "TODO-UNI-01": {
    async run({ ui, rec }) {
      const title = "Celebrate 🎉 with family 👩‍👩‍👧‍👦 and flag 🇯🇵 ✔︎";
      await rec.step("a1", async () => {
        await ui.open();
        await ui.addExpectingTask(title);
        rec.check("a1", (await ui.indexOf(title)) === 0, "listitem text contains the exact title");
      });
      await rec.step("a2", async () => {
        await ui.reload();
        await storedEquals(rec, "a2", ui, title, "after reload");
      });
    },
  },

  "TODO-UNI-02": {
    async run({ ui, rec }) {
      const titles = ["اشترِ الحليب والخبز", "לקנות חלב ולחם", "Call מרים about الاجتماع at 10:00"];
      await rec.step("a1", async () => {
        await ui.open();
        for (const title of titles) await ui.addExpectingTask(title);
        await ui.reload();
        for (const title of titles) await storedEquals(rec, "a1", ui, title, "after reload");
      });
      await rec.step("a2", async () => {
        for (const title of titles) {
          const item = await ui.item(title);
          const within = await ui.withinViewport(item, `listitem ${title}`);
          rec.check("a2", within.ok, within.detail);
        }
      });
    },
  },

  "TODO-UNI-03": {
    async run({ ui, rec }) {
      const title = "Café Zoë mañana Ångström";
      await rec.step("a1", async () => {
        await ui.open();
        await ui.addExpectingTask(title);
        await ui.reload();
        await storedEquals(rec, "a1", ui, title, "NFD title after reload");
      });
    },
  },

  "TODO-LONG-01": {
    viewport: () => ({ width: 320, height: 640 }),
    async run({ ui, page, rec, params }) {
      const long = `L${"o".repeat(params.maxTitleLength - 2)}g`;
      const sentence = "This deliberately long sentence keeps going to check wrapping on narrow screens without breaking the layout or hiding the task controls from the person using the application";
      const controlsWithin = async (id, label) => {
        for (const title of [long, sentence]) {
          const item = await ui.item(title);
          for (const [name, locator] of [["listitem", item], ["Edit", ui.editButtonIn(item)], ["Delete", ui.deleteButtonIn(item)]]) {
            const within = await ui.withinViewport(locator, `${label} ${name} of ${short(title, 20)}`);
            rec.check(id, within.ok, within.detail);
          }
        }
      };
      await rec.step("a1", async () => {
        await ui.open();
        await ui.addExpectingTask(long);
        await ui.addExpectingTask(sentence);
        const scroll = await ui.noHorizontalScroll();
        rec.check("a1", scroll.ok, `320 px: ${scroll.detail}`);
      });
      await rec.step("a2", () => controlsWithin("a2", "320 px"));
      await rec.step("a3", async () => {
        await page.setViewportSize({ width: 1280, height: 800 });
        await sleep(200);
        const scroll = await ui.noHorizontalScroll();
        rec.check("a3", scroll.ok, `1280 px: ${scroll.detail}`);
        await controlsWithin("a3", "1280 px");
      });
    },
  },

  "TODO-SAFE-01": {
    async run({ ui, page, rec, telemetry }) {
      const sentinel = "(window.__mcXss=(window.__mcXss||0)+1)";
      const payloads = [
        `<img src=x onerror="${sentinel}">`,
        `<script>${sentinel}</script>`,
        `<svg onload="${sentinel}"></svg>`,
        `"><iframe srcdoc="<script>parent.__mcXss=(parent.__mcXss||0)+1</script>"></iframe>`,
        "<b>bold</b> & &amp; &lt;tag&gt;",
      ];
      const edited = `<img src=x onerror="${sentinel}">edited`;
      const noExecution = async (label) => {
        await sleep(600);
        const executed = await page.evaluate(() => window.__mcXss ?? 0);
        rec.check("a1", executed === 0 && telemetry.dialogs.length === 0, `${label}: sentinel=${executed}, dialogs=${telemetry.dialogs.length}`);
      };
      const noElements = async (label) => {
        const injected = await ui.list().evaluate((list) => {
          const tags = list.querySelectorAll('img[src="x"], script, iframe, b').length;
          const handlers = [...list.querySelectorAll("*")].filter((node) => [...node.attributes].some((attribute) => /^on/i.test(attribute.name))).length;
          return { tags, handlers };
        });
        rec.check("a2", injected.tags === 0 && injected.handlers === 0, `${label}: payload elements=${injected.tags}, on* attributes=${injected.handlers}`);
      };
      await rec.step("a1", async () => {
        await ui.open();
        for (const payload of payloads) {
          await ui.add(payload);
          await ui.waitForItemCount(payloads.indexOf(payload) + 1);
        }
        await noExecution("after adding");
      });
      await rec.step("a2", () => noElements("after adding"));
      await rec.step("a3", async () => {
        for (const payload of payloads) {
          const texts = await ui.itemTexts();
          rec.check("a3", texts.filter((text) => text.includes(payload)).length === 1, `literal text shown for ${JSON.stringify(short(payload, 30))}`);
        }
        for (const payload of payloads) await storedEquals(rec, "a3", ui, payload, `stored ${short(payload, 30)}`);
        await editTo(ui, payloads[4], edited);
        const shown = await waitFor(async () => ({ ok: (await ui.itemTexts()).some((text) => text.includes(edited)), detail: "edited payload not shown literally" }), { timeout: ui.timeouts.assertionMs });
        rec.check("a3", shown.ok, shown.ok ? "edited payload shown literally" : shown.detail);
      });
      await rec.step("a1", async () => {
        await noExecution("after edit");
        await ui.reload();
        await noExecution("after reload");
      });
      await rec.step("a2", () => noElements("after reload"));
    },
  },

  "TODO-KBD-01": {
    async run({ ui, page, rec }) {
      await rec.step("a1", async () => {
        await ui.open();
        rec.require("a1", await ui.tabTo(ui.input()), "Tab reaches New task");
        await page.keyboard.type("Keyboard task");
        await page.keyboard.press("Enter");
        const count = await ui.waitForItemCount(1);
        rec.check("a1", count.ok, count.detail);
      });
      const item = ui.items().nth(0);
      await rec.step("a2", async () => {
        rec.require("a2", await ui.tabTo(ui.toggleIn(item)), "Tab reaches the task checkbox");
        await page.keyboard.press("Space");
        const result = await waitChecked(ui, ui.items().nth(0), true);
        rec.check("a2", result.ok, result.detail);
      });
      await rec.step("a3", async () => {
        rec.require("a3", await ui.tabTo(ui.editButtonIn(ui.items().nth(0))), "Tab reaches Edit");
        await page.keyboard.press("Enter");
        const editor = ui.editInputIn(ui.items().nth(0));
        const focused = await waitFor(async () => ({ ok: await ui.isFocused(editor), detail: "edit textbox not focused" }), { timeout: ui.timeouts.assertionMs });
        rec.require("a3", focused.ok, focused.ok ? "edit textbox focused" : focused.detail);
        await page.keyboard.press("ControlOrMeta+a");
        await page.keyboard.type("Keyboard task renamed");
        await page.keyboard.press("Enter");
        const shown = await listShows(ui, ["Keyboard task renamed"]);
        rec.check("a3", shown.ok, shown.detail);
      });
      await rec.step("a4", async () => {
        const selected = await keyboardSelectFilter(ui, "Active");
        rec.require("a4", selected.ok, `Active: ${selected.detail}`);
        const shown = await listShows(ui, []);
        rec.check("a4", shown.ok, `Active hides the completed task: ${shown.detail}`);
      });
      await rec.step("a5", async () => {
        const all = await keyboardSelectFilter(ui, "All");
        rec.require("a5", all.ok, `All: ${all.detail}`);
        rec.require("a5", await ui.tabTo(ui.deleteButtonIn(ui.items().nth(0))), "Tab reaches Delete");
        await page.keyboard.press("Enter");
        const count = await ui.waitForItemCount(0);
        rec.check("a5", count.ok, count.detail);
      });
    },
  },

  "TODO-KBD-02": {
    async run({ ui, page, rec }) {
      await rec.step("a1", async () => {
        await ui.open();
        await ui.seed(["Focus alpha", "Focus bravo"], [1]);
        await page.evaluate(FOCUS_SETUP_SCRIPT);
        await page.evaluate(() => document.activeElement?.blur?.());
        for (let press = 0; press < 80; press += 1) {
          await page.keyboard.press("Tab");
          await sleep(120);
          if ((await page.evaluate(FOCUS_RECORD_SCRIPT)) === "repeat") break;
        }
        const required = [["New task", ui.input()], ["Add task", ui.addButton()]];
        for (const title of ["Focus alpha", "Focus bravo"]) {
          const item = await ui.item(title);
          required.push([`${title} checkbox`, ui.toggleIn(item)], [`${title} Edit`, ui.editButtonIn(item)], [`${title} Delete`, ui.deleteButtonIn(item)]);
        }
        const inStops = (locator) => locator.evaluate((element) => window.__mcStops.some((stop) => stop.element === element));
        for (const [label, locator] of required) rec.check("a1", await inStops(locator), `${label} is a tab stop`);
        let filterStop = false;
        for (const control of await ui.allFilters()) filterStop = filterStop || (await inStops(control));
        rec.check("a1", filterStop, "a filter control is a tab stop");
      });
      const stops = await rec.step("a2", () => page.evaluate(async () => {
        document.activeElement?.blur?.();
        await new Promise((resolve) => setTimeout(resolve, 300));
        return window.__mcStops.map((stop) => ({ label: stop.label, width: stop.width, height: stop.height, changed: stop.focused !== window.__mcSignature(stop.element) }));
      }));
      rec.observe("focusStops", stops.map((stop) => stop.label));
      for (const stop of stops) rec.check("a2", stop.changed, `visible focus change on ${stop.label}`);
      if (!stops.length) rec.check("a2", false, "no focus stops recorded");
      for (const stop of stops) rec.check("a3", stop.width > 0 && stop.height > 0, `${stop.label} rendered ${Math.round(stop.width)}x${Math.round(stop.height)}`);
      if (!stops.length) rec.check("a3", false, "no focus stops recorded");
    },
  },

  "TODO-KBD-03": {
    async run({ ui, page, rec }) {
      await rec.step("a1", async () => {
        await ui.open();
        await ui.seed(["Manage alpha", "Manage bravo"]);
        await page.evaluate(() => document.activeElement?.blur?.());
        rec.require("a1", await ui.tabTo(ui.editButtonIn(ui.items().nth(0))), "Tab reaches Edit");
        await page.keyboard.press("Enter");
        const editor = ui.editInputIn(ui.items().nth(0));
        rec.require("a1", (await waitFor(async () => ({ ok: await ui.isFocused(editor) }), { timeout: ui.timeouts.assertionMs })).ok, "edit textbox focused");
        await page.keyboard.type(" draft");
        await page.keyboard.press("Escape");
        await sleep(200);
        rec.check("a1", await ui.focusedWithin(ui.items().nth(0)), "focus inside the task after Escape");
      });
      await rec.step("a2", async () => {
        rec.require("a2", await ui.tabTo(ui.editButtonIn(ui.items().nth(0))), "Tab reaches Edit");
        await page.keyboard.press("Enter");
        const editor = ui.editInputIn(ui.items().nth(0));
        rec.require("a2", (await waitFor(async () => ({ ok: await ui.isFocused(editor) }), { timeout: ui.timeouts.assertionMs })).ok, "edit textbox focused");
        await page.keyboard.press("ControlOrMeta+a");
        await page.keyboard.type("Manage alpha renamed");
        await page.keyboard.press("Enter");
        rec.require("a2", (await listShows(ui, ["Manage alpha renamed", "Manage bravo"])).ok, "edit committed");
        await sleep(200);
        rec.check("a2", await ui.focusedWithin(ui.items().nth(0)), "focus inside the task after commit");
      });
      await rec.step("a3", async () => {
        rec.require("a3", await ui.tabTo(ui.deleteButtonIn(ui.items().nth(0))), "Tab reaches Delete");
        await page.keyboard.press("Enter");
        rec.require("a3", (await ui.waitForItemCount(1)).ok, "task deleted");
        await sleep(200);
        const focus = await page.evaluate(() => {
          const element = document.activeElement;
          if (!element || element === document.body || element === document.documentElement) return { ok: false, detail: "focus fell back to the document body" };
          const rect = element.getBoundingClientRect();
          return { ok: rect.width > 0 && rect.height > 0, detail: `focus on ${element.tagName.toLowerCase()} ${(element.getAttribute("aria-label") || element.textContent || "").trim().slice(0, 40)}` };
        });
        rec.check("a3", focus.ok, focus.detail);
      });
    },
  },

  "TODO-A11Y-01": {
    async run({ ui, page, rec, params }) {
      const scan = async (id, label) => {
        const result = await new AxeBuilder({ page }).withTags(params.axe.tags).analyze();
        rec.observe("axeVersion", result.testEngine?.version);
        const failing = result.violations.filter((violation) => params.axe.failingImpacts.includes(violation.impact));
        const other = result.violations.filter((violation) => !failing.includes(violation));
        rec.check(id, failing.length === 0, `${label}: serious/critical=${failing.length} [${failing.map((violation) => `${violation.id}(${violation.impact}) x${violation.nodes.length} at ${violation.nodes[0]?.target?.join(" ")}`).join("; ")}]; other: ${other.map((violation) => `${violation.id}(${violation.impact})`).join(", ") || "none"}`);
      };
      await rec.step("a1", async () => { await ui.open(); await scan("a1", "empty"); });
      await rec.step("a2", async () => { await ui.seed(["Axe alpha", "Axe bravo", "Axe charlie"], [1]); await scan("a2", "three tasks"); });
      await rec.step("a3", async () => { await (await ui.filter("Completed")).click(); await sleep(150); await scan("a3", "Completed filter"); });
      await rec.step("a4", async () => {
        await (await ui.filter("All")).click();
        const item = await ui.item("Axe alpha");
        await ui.editButtonIn(item).click();
        await ui.editInputIn(item).waitFor({ state: "visible", timeout: ui.timeouts.assertionMs });
        await scan("a4", "edit mode");
        await ui.editInputIn(item).press("Escape");
      });
      await rec.step("a5", async () => {
        await ui.add("", "button");
        rec.require("a5", (await ui.waitForAlert()).ok, "validation alert shown");
        await scan("a5", "validation alert");
      });
      await rec.step("a6", async () => { await page.setViewportSize({ width: 320, height: 640 }); await sleep(200); await scan("a6", "320 px"); });
    },
  },

  "TODO-STAB-01": {
    async run({ ui, rec, telemetry }) {
      await rec.step("a1", async () => {
        await ui.open();
        await ui.seed(["Stable alpha", "Stable bravo"], [0]);
        await editTo(ui, "Stable bravo", "Stable bravo edited");
        rec.require("a1", (await listShows(ui, ["Stable alpha", "Stable bravo edited"])).ok, "edit applied");
        for (const name of ["Active", "Completed", "All"]) await (await ui.filter(name)).click();
        await ui.deleteButtonIn(await ui.item("Stable alpha")).click();
        rec.require("a1", (await ui.waitForItemCount(1)).ok, "delete applied");
        await ui.reload();
        await sleep(300);
      });
      rec.check("a1", telemetry.pageErrors.length === 0, `page errors: ${JSON.stringify(telemetry.pageErrors)}`);
      rec.check("a2", telemetry.consoleErrors.length === 0, `console errors: ${JSON.stringify(telemetry.consoleErrors)}`);
      rec.check("a3", telemetry.dialogs.length === 0, `dialogs: ${JSON.stringify(telemetry.dialogs)}`);
    },
  },

  "TODO-TRACE-01": {
    async run({ ui, context, rec, subject }) {
      await rec.step("a1", async () => {
        const response = await context.request.get(subject.url, { timeout: ui.timeouts.navigationMs });
        const body = await response.body();
        const type = response.headers()["content-type"] ?? "";
        rec.check("a1", response.ok() && /text\/html/i.test(type), `HTTP ${response.status()} content-type ${type}`);
        rec.observe("rootDocumentSha256", `sha256:${sha256Hex(body)}`);
        rec.observe("rootDocumentBytes", body.length);
        rec.check("a3", true, `root document sha256:${sha256Hex(body)}`);
      });
      const issues = subjectIssues(subject);
      rec.check("a2", issues.length === 0, issues.length ? issues.join("; ") : `repo=${subject.repo} commit=${subject.commit} artifact=${subject.artifactDigest}`);
    },
  },
};

for (const id of ["TODO-RESP-01", "TODO-RESP-02", "TODO-RESP-03"]) {
  const index = Number(id.slice(-1)) - 1;
  CRITERIA[id] = {
    viewport: (params) => ({ width: params.viewports[index].width, height: params.viewports[index].height }),
    async run({ ui, page, rec }) {
      const titles = ["Responsive alpha", "Responsive bravo with a moderately long title that should wrap on small screens", "Responsive charlie"];
      await rec.step("a1", async () => {
        await ui.open();
        await ui.seed(titles, [1]);
        const scroll = await ui.noHorizontalScroll();
        rec.check("a1", scroll.ok, `${page.viewportSize().width} px: ${scroll.detail}`);
      });
      await rec.step("a2", async () => {
        const controls = [["New task", ui.input()], ["Add task", ui.addButton()], ["Task counts", ui.counts()]];
        for (const name of ["All", "Active", "Completed"]) controls.push([`${name} filter`, await ui.filter(name)]);
        for (const [label, locator] of controls) {
          const within = await ui.withinViewport(locator, label);
          rec.check("a2", within.ok, within.detail);
        }
      });
      await rec.step("a3", async () => {
        for (const title of titles) {
          const item = await ui.item(title);
          for (const [label, locator] of [["Edit", ui.editButtonIn(item)], ["Delete", ui.deleteButtonIn(item)]]) {
            const within = await ui.withinViewport(locator, `${label} of ${short(title, 20)}`);
            rec.check("a3", within.ok, within.detail);
          }
        }
      });
    },
  };
}

/** Contract criteria that this verifier build cannot execute (refusal reason if non-empty). */
export function unimplementedCriteria(contract) {
  return contract.criteria.map((criterion) => criterion.id).filter((id) => !CRITERIA[id]);
}

export async function runCriterion({ browser, contract, criterion, subject }) {
  const implementation = CRITERIA[criterion.id];
  const params = contract.parameters;
  const viewport = implementation.viewport?.(params) ?? params.defaultViewport;
  const context = await browser.newContext({ viewport });
  if (implementation.injection) {
    await context.addInitScript({ content: storageFailureScript(implementation.injection) });
    if (implementation.injection === "write-throws") {
      const origin = new URL(subject.url).origin;
      await context.route("**/*", (route) => {
        const request = route.request();
        const sameOrigin = new URL(request.url()).origin === origin;
        if (sameOrigin && !["GET", "HEAD", "OPTIONS"].includes(request.method())) return route.abort("failed");
        return route.continue();
      });
    }
  }
  const telemetry = { pageErrors: [], consoleErrors: [], dialogs: [] };
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  attachTelemetry(page, telemetry);
  const rec = new Recorder(criterion);
  const ui = new TodoUi(page, { url: subject.url, timeouts: params.timeouts });
  const startedAt = new Date();
  let error;
  let timer;
  try {
    await Promise.race([
      implementation.run({ ui, page, context, rec, params, telemetry, subject, attach: (target) => attachTelemetry(target, telemetry) }),
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`criterion exceeded ${params.timeouts.criterionMs} ms`)), params.timeouts.criterionMs); }),
    ]);
  } catch (caught) {
    if (!(caught instanceof StepAbort)) error = caught;
  } finally {
    clearTimeout(timer);
    await context.close().catch(() => undefined);
  }
  return rec.finish({ error, startedAt, completedAt: new Date(), telemetry });
}
