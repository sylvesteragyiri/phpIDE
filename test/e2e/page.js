// Runs inside the real phpIDE page (debug build with PHPIDE_E2E_SCRIPT set; see
// run.mjs). Drives the UI with in-page events, so nothing is sent to the desktop,
// and asks the driver (through files in .e2e/) for disk changes and window
// captures. Writes .e2e/result.json, then quits the app.
(async () => {
  const results = [];
  const check = (name, ok, detail = "") => results.push({ name, ok: !!ok, detail });
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const files = window.go.files.Service;
  const write = (path, text) => files.Write({ path, text, eol: "lf", bom: false, baseModTime: 0 });

  async function waitFor(name, fn, timeout = 5000) {
    const end = Date.now() + timeout;
    let last;
    while (Date.now() < end) {
      try {
        last = await fn();
        if (last) {
          check(name, true);
          return last;
        }
      } catch (e) {
        last = String(e);
      }
      await sleep(40);
    }
    check(name, false, "last: " + JSON.stringify(last));
    return null;
  }

  let asks = 0;
  /** Asks the driver to do something outside the page; waits until it is done. */
  async function ask(req) {
    const name = `.e2e/ask-${String(++asks).padStart(3, "0")}.json`;
    await write(name, JSON.stringify(req));
    const end = Date.now() + 15000;
    while (Date.now() < end) {
      try {
        await files.Read(name);
      } catch {
        return; // the driver deleted it: done
      }
      await sleep(40);
    }
    throw new Error("driver did not answer " + JSON.stringify(req));
  }

  function key(k, mods = {}) {
    const code = /^[a-z]$/i.test(k) ? "Key" + k.toUpperCase() : k;
    const target = document.activeElement || document.body;
    target.dispatchEvent(
      new KeyboardEvent("keydown", { key: k, code, ctrlKey: !!mods.ctrl, shiftKey: !!mods.shift, altKey: !!mods.alt, bubbles: true, cancelable: true }),
    );
  }
  async function palette(text, expect) {
    key("p", { ctrl: true, shift: true });
    await waitFor(`palette opens for ${expect}`, () => document.querySelector(".quick-input")?.value === ">");
    setInput(">" + text);
    await waitFor(`palette lists ${expect}`, () => quickItems()[0]?.includes(expect));
    key("Enter");
  }
  const searchFiles = () => [...document.querySelectorAll(".search-row.file .search-file")].map((e) => e.textContent);
  const scmRow = (name) => [...document.querySelectorAll(".scm-row")].find((r) => r.querySelector(".scm-name")?.textContent === name);
  const scmGroup = (title) => [...document.querySelectorAll(".scm-group")].find((g) => g.querySelector(".scm-group-title")?.textContent === title);
  const useCloseDiffs = () => [...document.querySelectorAll(".diff-tab .tab-close")].forEach((b) => b.click());
  const routeRows = () => [...document.querySelectorAll(".routes-table tbody tr")];
  async function claudeLog() {
    try {
      return (await files.Read(".e2e/claude.log")).text.split("\n").filter(Boolean).map((l) => JSON.parse(l));
    } catch {
      return [];
    }
  }
  const exists = async (p) => {
    try {
      await files.Read(p);
      return true;
    } catch {
      return false;
    }
  };
  function setInput(text, el = document.querySelector(".quick-input")) {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, text);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  }
  const byText = (sel, text) => [...document.querySelectorAll(sel)].find((e) => e.textContent.trim() === text);
  const panelTabs = () => [...document.querySelectorAll(".panel-tab")].map((t) => t.textContent);
  const logRows = () => [...document.querySelectorAll(".log-row")].filter((r) => r.querySelector(".log-level"));
  const modal = () => document.querySelector(".modal");
  function typeInEditor(text) {
    document.querySelector(".cm-host .cm-content").focus();
    document.execCommand("insertText", false, text);
  }
  const labels = () => [...document.querySelectorAll(".tree-label")].map((e) => e.textContent);
  const tab = (name) => [...document.querySelectorAll(".tab")].find((t) => t.querySelector(".tab-label")?.textContent === name);
  const tabHas = (name, cls) => !!tab(name)?.classList.contains(cls);
  const editorText = () => document.querySelector(".cm-host .cm-content")?.innerText ?? "";
  const editorTextIn = (sel) => document.querySelector(`${sel} .cm-content`)?.innerText ?? "";
  const status = () => document.querySelector(".status-bar")?.innerText ?? "";
  const quickItems = () => [...document.querySelectorAll(".quick-item")].map((e) => e.innerText.replace(/\s+/g, " "));

  try {
    localStorage.removeItem("phpide.settings");
    await waitFor("explorer shows the folder", () => labels().includes("app"), 10000);

    // 1. watcher → explorer
    await ask({ op: "write", path: "NewFile.php", text: "<?php\n" });
    await ask({ op: "mkdir", path: "database" });
    await waitFor("new file and folder appear in the explorer", () => labels().includes("NewFile.php") && labels().includes("database"));
    await ask({ op: "rm", path: "NewFile.php" });
    await waitFor("deleted file disappears from the explorer", () => !labels().includes("NewFile.php"));

    // 2. quick open, served by the Go index
    key("p", { ctrl: true });
    await waitFor("Ctrl+P opens quick open", () => document.activeElement === document.querySelector(".quick-input"));
    setInput("ordcon");
    await waitFor("quick open ranks OrderController first", () => quickItems()[0]?.includes("OrderController.php"));
    setInput("order");
    await waitFor(
      "gitignored vendor/ is left out of quick open",
      () => quickItems().length >= 2 && !quickItems().some((t) => t.includes("OrderVendor")),
    );
    await ask({ op: "shot", name: "e2e-quickopen.png" });
    setInput("models/order:3");
    await waitFor("file:line query lists Order.php", () => quickItems()[0]?.includes("Order.php"));
    key("Enter");
    await waitFor("Enter opens the file at line 3", () => tabHas("Order.php", "active") && status().includes("Ln 3"));

    // 3. a change on disk reloads a clean tab
    await ask({ op: "write", path: "app/Models/Order.php", text: "<?php\r\n\r\nclass Order extends Model\r\n{\r\n}\r\n" });
    await waitFor("clean tab reloads after a change on disk", () => editorText().includes("extends Model"));
    check("line endings stay CRLF", status().includes("CRLF"));

    // 4. a change on disk with unsaved edits: conflict, then reload
    typeInEditor("// mine ");
    await waitFor("typing marks the tab dirty", () => tabHas("Order.php", "dirty"));
    await ask({ op: "write", path: "app/Models/Order.php", text: "<?php\r\n\r\nclass Order extends Model // theirs\r\n{\r\n}\r\n" });
    await waitFor("conflict notice appears", () => document.querySelector(".toast.warning"));
    await ask({ op: "shot", name: "e2e-conflict.png" });
    key("s", { ctrl: true });
    await sleep(600);
    const disk1 = await files.Read("app/Models/Order.php");
    check("Ctrl+S does not overwrite their change", disk1.text.includes("// theirs") && !disk1.text.includes("// mine"), disk1.text);
    [...document.querySelectorAll(".toast-actions button")].find((b) => b.textContent === "Reload from Disk").click();
    await waitFor(
      "Reload from Disk takes their text",
      () => editorText().includes("// theirs") && !editorText().includes("// mine") && !tabHas("Order.php", "dirty"),
    );

    // 5. auto save after a delay, turned on from the command palette
    key("p", { ctrl: true, shift: true });
    await waitFor("Ctrl+Shift+P opens commands", () => document.querySelector(".quick-input")?.value === ">");
    setInput(">toggle auto save");
    await waitFor("palette lists Toggle Auto Save", () => quickItems()[0]?.includes("Toggle Auto Save"));
    key("Enter");
    await sleep(100);
    typeInEditor("/* auto */");
    await waitFor("tab is dirty right after typing", () => tabHas("Order.php", "dirty"), 500);
    await waitFor("auto save saves after the delay", () => !tabHas("Order.php", "dirty"), 4000);
    const disk2 = await files.Read("app/Models/Order.php");
    check("auto-saved text is on disk, still CRLF", disk2.text.includes("/* auto */") && disk2.eol === "crlf", JSON.stringify(disk2.text));

    // 6. go to line
    key("g", { ctrl: true });
    await waitFor("Ctrl+G opens go to line", () => document.querySelector(".quick-input")?.value === ":");
    setInput(":2");
    key("Enter");
    await waitFor("go to line 2", () => status().includes("Ln 2,"));

    // 7. deleted on disk: tab marked, auto save does not bring it back
    await ask({ op: "rm", path: "app/Models/Order.php" });
    await waitFor("deleted file's tab is struck through", () => tabHas("Order.php", "deleted"));
    typeInEditor("x");
    await sleep(1800);
    let recreated = true;
    try {
      await files.Read("app/Models/Order.php");
    } catch {
      recreated = false;
    }
    check("auto save does not recreate a deleted file", !recreated);

    // 8. explorer: new file from the palette, rename with F2, delete asks first
    key("p", { ctrl: true, shift: true });
    await waitFor("the palette opens again", () => document.querySelector(".quick-input")?.value === ">");
    setInput(">new file");
    await waitFor("palette lists File: New File", () => quickItems()[0]?.includes("New File"));
    key("Enter");
    await waitFor("New File asks for a name", () => document.querySelector(".quick-input")?.placeholder.includes("New file"));
    setInput("bad:name.php");
    await waitFor("invalid names are refused", () => document.querySelector(".quick-error"));
    setInput("app/Services/Report.php");
    await waitFor("a valid name clears the error", () => !document.querySelector(".quick-error"));
    key("Enter");
    await waitFor("the new file opens in a tab", () => tabHas("Report.php", "active"));
    await waitFor("the new file is on disk", async () => (await files.Read("app/Services/Report.php")).text === "");
    key("e", { ctrl: true, shift: true });
    await waitFor("Ctrl+Shift+E focuses the explorer", () => document.activeElement === document.querySelector(".tree"));
    await waitFor("the explorer selects the new file", () => document.querySelector(".tree-row.selected")?.textContent.includes("Report.php"));
    key("F2");
    await waitFor("F2 asks for a new name", () => document.querySelector(".quick-input")?.value === "Report.php");
    setInput("Summary.php");
    await sleep(50); // let React render the new value before Enter
    key("Enter");
    await waitFor("rename moves the open tab", () => tabHas("Summary.php", "active") && !tab("Report.php"));
    await waitFor("rename moves the file on disk", async () => (await files.Read("app/Services/Summary.php")) && true);
    document.querySelector(".tree").focus();
    key("Delete");
    await waitFor("Delete asks for confirmation", () => modal()?.textContent.includes('Delete file "Summary.php"'));
    byText(".modal button", "Cancel").click();
    await sleep(300);
    check("cancelled delete keeps the file", !modal() && (await files.Read("app/Services/Summary.php")));

    // 9. Laravel: restricted until trusted, then Artisan from the side bar and the palette
    await waitFor("status bar shows Laravel and restricted mode", () => status().includes("Laravel ^13.0") && status().includes("Restricted Mode"), 10000);
    document.querySelector('.activity[title="Laravel"]').click();
    await waitFor("Laravel view shows the restricted banner", () => document.querySelector(".lv-banner"));
    document.querySelector(".lv-banner button").click();
    await waitFor("Trust Folder lifts restricted mode", () => !status().includes("Restricted Mode") && !document.querySelector(".lv-banner"));
    await waitFor("Artisan commands load (php artisan list)", () => byText(".lv-cmd", "make:model"), 20000);
    await ask({ op: "shot", name: "e2e-laravel.png" });
    byText(".lv-cmd", "make:model").closest("button").click();
    await waitFor("make:model opens its form", () => document.querySelector(".artisan-form"));
    setInput("Flight", document.querySelector(".artisan-form .af-field input"));
    [...document.querySelectorAll(".artisan-form .af-check")].find((l) => l.textContent.includes("--migration")).querySelector("input").click();
    await waitFor("the form previews the command line", () => document.querySelector(".af-preview")?.textContent.includes("make:model Flight --migration"));
    await ask({ op: "shot", name: "e2e-artisan-form.png" });
    byText(".artisan-form button", "Run").click();
    await waitFor("the run opens a terminal tab", () => panelTabs().some((t) => t.includes("make:model")));
    await waitFor("the finished run reports the created file", () => [...document.querySelectorAll(".toast")].some((t) => t.textContent.includes("Created app/Models/Flight.php")), 20000);
    await waitFor("the run's tab shows success", () => document.querySelector(".panel-tab .panel-tab-exit:not(.failed)"));
    byText(".toast-actions button", "Open File").click();
    await waitFor("Open File opens the new model", () => tabHas("Flight.php", "active") && editorText().includes("class Flight"));
    const tabCount = panelTabs().length;
    key("a", { ctrl: true, shift: true });
    await waitFor("Ctrl+Shift+A lists Artisan commands", () => quickItems().some((t) => t.startsWith("migrate:fresh")));
    setInput("migrate:fresh");
    await waitFor("filtering finds migrate:fresh", () => quickItems()[0]?.startsWith("migrate:fresh"));
    key("Enter");
    await waitFor("migrate:fresh opens its form", () => document.querySelector(".artisan-form .modal-title")?.textContent.includes("migrate:fresh"));
    byText(".artisan-form button", "Run").click();
    await waitFor("a destructive command asks first", () => modal()?.textContent.includes("can delete or change data"));
    byText(".modal button", "Cancel").click();
    await sleep(400);
    check("a cancelled run starts nothing", panelTabs().length === tabCount, panelTabs().join(", "));

    // 10. Laravel Logs: entries, live updates, stack frames, level filter
    document.querySelector('.activity[title^="Laravel Logs"]').click();
    await waitFor("the logs tab shows the file's entries", () => logRows().length === 2, 8000);
    await ask({ op: "append", path: "storage/logs/laravel.log", text: '[2026-12-17 10:00:05] local.WARNING: Slow query {"ms":900}\n' });
    await waitFor("new entries appear live", () => logRows().length === 3, 5000);
    logRows().find((r) => r.textContent.includes("e2e boom")).click();
    await waitFor("the detail pane shows the stack trace", () => document.querySelector(".log-frames"));
    check("vendor frames are hidden at first", !document.querySelector(".log-frame.vendor"));
    const frame = [...document.querySelectorAll(".log-frame .link-btn")].find((b) => b.textContent.startsWith("routes/web.php:3"));
    check("project frames link to their files", frame);
    await ask({ op: "shot", name: "e2e-logs.png" });
    frame?.click();
    await waitFor("a frame opens its file", () => tabHas("web.php", "active"));
    const chip = [...document.querySelectorAll(".level-chip")].find((c) => c.textContent.startsWith("error"));
    chip.click();
    await waitFor("the level filter shows only errors", () => logRows().length === 1 && logRows()[0].textContent.includes("e2e boom"));
    chip.click();
    await waitFor("clearing the filter shows all entries", () => logRows().length === 3);

    // 12. Routes: route:list as a table, rows open their code, and it follows changes
    await palette("show routes", "Show Routes");
    await waitFor("the routes tab lists route:list", () => routeRows().length === 9, 20000);
    setInput("post flights", document.querySelector(".routes-filter"));
    await waitFor("the filter narrows to POST flights", () => routeRows().length === 1 && routeRows()[0].textContent.includes("flights.store"));
    setInput("", document.querySelector(".routes-filter"));
    await waitFor("clearing the filter lists all routes", () => routeRows().length === 9);
    await ask({ op: "shot", name: "e2e-routes.png" });
    routeRows().find((r) => r.textContent.includes("flights.index")).click();
    await waitFor("a row opens the controller method", () => tabHas("FlightController.php", "active") && status().includes("Ln 7,"));
    const list = JSON.parse((await files.Read("routes.json")).text);
    list.push({ domain: null, method: "GET|HEAD", uri: "health", name: "health", action: "Closure", middleware: [], path: "routes/web.php:2" });
    await ask({ op: "write", path: "routes.json", text: JSON.stringify(list) });
    await ask({ op: "write", path: "routes/web.php", text: "<?php\nRoute::get('health', fn () => 'ok')->name('health');\n" });
    await waitFor("a change in routes/ reloads the list", () => routeRows().length === 10, 20000);

    // 13. Claude Code: the panel runs the CLI (fake-claude.mjs), which connects back
    // the side bar may still be open from an earlier run (layout is saved)
    const auxShown = () => document.querySelector(".sidebar.aux") && document.querySelector(".sidebar.aux").style.display !== "none";
    if (!auxShown()) document.querySelector('.activity[title^="Claude Code"]').click();
    await waitFor("the Claude icon opens the secondary side bar", auxShown);
    await waitFor("the Claude panel starts the CLI and it connects", () => document.querySelector(".claude-conn.on"), 30000);
    const started = (await claudeLog()).find((e) => e.started);
    check("the CLI finds phpIDE's lock file", started?.ideName === "phpIDE" && started.folders?.length === 1, JSON.stringify(started));
    check("the CLI runs with IDE integration on", started?.ide === "true");
    const init = (await claudeLog()).find((e) => e.initialized);
    check("phpIDE offers the IDE tools", init?.initialized === "phpIDE" && ["openDiff", "getOpenEditors", "getDiagnostics", "close_tab"].every((t) => init.tools.includes(t)), JSON.stringify(init));
    await ask({ op: "shot", name: "e2e-claude.png" });
    key("p", { ctrl: true });
    await waitFor("quick open opens again", () => document.activeElement === document.querySelector(".quick-input"));
    setInput("ordercontroller");
    await waitFor("quick open finds OrderController", () => quickItems()[0]?.includes("OrderController.php"));
    key("Enter");
    await waitFor("OrderController opens", () => tabHas("OrderController.php", "active") && editorText().includes("class OrderController"));
    document.querySelector(".cm-host .cm-content").focus();
    key("a", { ctrl: true });
    await waitFor(
      "Claude hears about the selection",
      async () => (await claudeLog()).some((e) => e.notification === "selection_changed" && e.params.text.includes("class OrderController") && e.params.filePath.endsWith("OrderController.php")),
    );
    key("k", { ctrl: true, alt: true });
    await waitFor("Ctrl+Alt+K @-mentions the selected lines", async () => (await claudeLog()).some((e) => e.notification === "at_mentioned" && e.params.lineStart === 0));
    await waitFor("Claude's proposal opens as a diff tab", () => document.querySelector(".diff-tab.active") && document.querySelector(".cm-merge-b .cm-content"), 10000);
    check("the diff shows the current file and the proposal", editorTextIn(".cm-merge-a").includes("class OrderController") && editorTextIn(".cm-merge-b").includes("/** Orders. */"));
    await ask({ op: "shot", name: "e2e-claude-diff.png" });
    document.querySelector(".cm-merge-b .cm-content").focus();
    key("End", { ctrl: true });
    document.execCommand("insertText", false, "// reviewed\n");
    await sleep(100);
    byText(".diff-bar button", "Accept").click();
    await waitFor("accepting saves the edited proposal", async () => {
      const t = (await files.Read("app/Http/Controllers/OrderController.php")).text;
      return t.includes("/** Orders. */") && t.includes("// reviewed");
    }, 10000);
    await waitFor("a proposed new file opens as a diff tab", () => [...document.querySelectorAll(".diff-tab .tab-label")].some((l) => l.textContent === "BillingController.php"), 10000);
    check("the diff says it is a new file", document.querySelector(".diff-sides")?.textContent.includes("new file"));
    document.querySelector(".diff-tab .tab-close").click();
    await waitFor("closing the diff tab rejects it", async () => (await claudeLog()).some((e) => e.openDiff2?.[0] === "DIFF_REJECTED"));
    check("a rejected new file is not created", !(await exists("app/Http/Controllers/BillingController.php")));
    check("no diff tabs are left", !document.querySelector(".diff-tab"));
    // the file tab took Claude's write from disk while the next proposal was shown
    await waitFor("the open tab shows Claude's change", () => tabHas("OrderController.php", "active") && editorText().includes("// reviewed"));
    await waitFor("Claude can list the open editors", async () =>
      (await claudeLog()).some((e) => e.editors?.tabs?.some((t) => t.label === "OrderController.php" && t.isActive)),
    );

    // 14. workspace search and replace (gitignored routes.json is left out)
    key("f", { ctrl: true, shift: true });
    await waitFor("Ctrl+Shift+F focuses the search box", () => document.activeElement === document.querySelector(".search-view .search-input"));
    setInput("FlightController", document.querySelector(".search-view .search-input"));
    await waitFor("search finds the controller", () => searchFiles().includes("FlightController.php"), 8000);
    check("gitignored files are not searched", !searchFiles().includes("routes.json"), searchFiles().join(", "));
    await ask({ op: "shot", name: "e2e-search.png" });
    [...document.querySelectorAll(".search-row.match")].find((r) => r.title.endsWith("FlightController.php:5")).click();
    await waitFor("a result opens the file with the match selected", () => tabHas("FlightController.php", "active") && status().includes("Ln 5, Col 23 (16 selected)"));
    key("h", { ctrl: true, shift: true });
    await waitFor("Ctrl+Shift+H shows the replace box", () => document.querySelector(".search-view .replace-input"));
    setInput("ShowDashboard", document.querySelector(".search-view .search-input"));
    await waitFor("search finds ShowDashboard", () => searchFiles().length === 1 && searchFiles()[0] === "ShowDashboard.php", 8000);
    setInput("DashboardPage", document.querySelector(".search-view .replace-input"));
    await waitFor("the results preview the replacement", () => document.querySelector(".search-view .seg-replace")?.textContent === "DashboardPage");
    document.querySelector('.search-view button[title^="Replace All"]').click();
    await waitFor("Replace All asks first", () => modal()?.textContent.includes("Replace 1 occurrence in app/Http/Controllers/ShowDashboard.php"));
    byText(".modal button", "Replace").click();
    await waitFor("the replacement is on disk", async () => (await files.Read("app/Http/Controllers/ShowDashboard.php")).text.includes("class DashboardPage"));
    check("ignored files are not replaced in", (await files.Read("routes.json")).text.includes("ShowDashboard"));
    await waitFor("the search runs again and finds nothing", () => document.querySelector(".search-summary")?.textContent === "No results found.");

    // 15. Git: changes, diff, stage, commit, gutter, branch, discard, publish
    key("g", { ctrl: true, shift: true });
    await waitFor("Ctrl+Shift+G shows Source Control", () => document.querySelector(".scm-view .scm-message"));
    await waitFor("the status bar shows the branch with changes", () => status().includes("main*"), 8000);
    await waitFor("changed files are listed", () => scmRow("OrderController.php") && scmRow("Flight.php"));
    check("new files are marked untracked", scmRow("Flight.php")?.querySelector(".scm-letter")?.textContent === "U");
    scmRow("OrderController.php").click();
    await waitFor("a change opens as a diff tab", () => document.querySelector(".diff-tab.active .tab-hint")?.textContent === "working tree");
    check("the diff shows the committed and current text", editorTextIn(".cm-merge-a").includes("class OrderController") && editorTextIn(".cm-merge-b").includes("// reviewed"));
    await ask({ op: "shot", name: "e2e-git.png" });
    scmRow("OrderController.php").querySelector('button[title="Stage Changes"]').click();
    await waitFor("staging moves the file to Staged Changes", () => scmGroup("Staged Changes")?.textContent.includes("OrderController.php"));
    await waitFor("the open diff follows (now staged, no working changes)", () => editorTextIn(".cm-merge-b").includes("// reviewed"));
    const box = document.querySelector(".scm-message");
    box.focus();
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(box, "Document the order controller");
    box.dispatchEvent(new Event("input", { bubbles: true }));
    await sleep(50);
    key("Enter", { ctrl: true });
    await waitFor("Ctrl+Enter commits", () => [...document.querySelectorAll(".toast")].some((t) => /Committed [0-9a-f]{7}/.test(t.textContent)), 8000);
    await waitFor("the committed file leaves the list", () => !scmGroup("Staged Changes") && !scmRow("OrderController.php"));
    check("the commit box empties", document.querySelector(".scm-message").value === "");
    useCloseDiffs();
    key("p", { ctrl: true });
    await waitFor("quick open opens for the gutter check", () => document.activeElement === document.querySelector(".quick-input"));
    setInput("ShowDashboard");
    await waitFor("quick open finds ShowDashboard", () => quickItems()[0]?.includes("ShowDashboard.php"));
    key("Enter");
    await waitFor("the gutter marks the replaced line", () => tabHas("ShowDashboard.php", "active") && document.querySelector(".cm-git-gutter .cm-git-modified"), 8000);
    await palette("create branch", "Create Branch");
    await waitFor("Create Branch asks for a name", () => document.querySelector(".quick-input")?.placeholder.includes("New branch name"));
    setInput("feature/e2e");
    await sleep(50);
    key("Enter");
    await waitFor("the new branch is checked out", () => status().includes("feature/e2e"), 8000);
    scmRow("ShowDashboard.php").querySelector('button[title="Discard Changes"]').click();
    await waitFor("discarding asks first", () => modal()?.textContent.includes("Discard changes in ShowDashboard.php"));
    byText(".modal button", "Discard Changes").click();
    await waitFor("discard restores the committed text", async () => (await files.Read("app/Http/Controllers/ShowDashboard.php")).text.includes("class ShowDashboard"));
    await waitFor("the clean tab reloads and loses its marker", () => editorText().includes("class ShowDashboard") && !document.querySelector(".cm-git-gutter .cm-git-modified"), 8000);
    [...document.querySelectorAll(".status-item")].find((b) => b.textContent.trim() === "Publish").click();
    await waitFor("Publish pushes the branch in a terminal tab", () => panelTabs().some((t) => t.includes("git push --set-upstream origin feature/e2e")));
    await waitFor("the push succeeds", () => [...document.querySelectorAll(".panel-tab")].some((t) => t.textContent.includes("git push") && t.querySelector(".panel-tab-exit:not(.failed)")), 20000);
    await waitFor("the branch now tracks origin", () => ![...document.querySelectorAll(".status-item")].some((b) => b.textContent.trim() === "Publish"), 8000);

    // 16. PHP language server (fake-lsp.mjs via PHPIDE_PHP_LSP): symbols, problems,
    // completion, hover, definition, references, workspace symbols
    key("p", { ctrl: true });
    await waitFor("quick open opens for the language server", () => document.activeElement === document.querySelector(".quick-input"));
    setInput("FlightController");
    await waitFor("quick open finds FlightController", () => quickItems()[0]?.includes("FlightController.php"));
    key("Enter");
    await waitFor("FlightController opens", () => tabHas("FlightController.php", "active") && editorText().includes("class FlightController"));
    await waitFor("the status bar shows the running language server", () => status().includes("fake-lsp") && !status().includes("fake-lsp…"), 15000);
    key("o", { ctrl: true, shift: true });
    await waitFor("Ctrl+Shift+O lists the file's symbols", () => document.querySelector(".quick-input")?.value === "@" && quickItems().length === 4 && quickItems()[0].includes("FlightController"));
    check("methods are listed with their kind", document.querySelectorAll(".quick-item .sym-method").length === 3);
    setInput("@store");
    await waitFor("typing filters the symbols", () => quickItems().length === 1 && quickItems()[0].includes("store"));
    key("Enter");
    await waitFor("a symbol moves the cursor to it", () => status().includes("Ln 15, Col 21"));
    document.querySelector(".cm-host .cm-content").focus();
    key("End", { ctrl: true });
    typeInEditor("missingCall();");
    await waitFor("a problem shows as a squiggle", () => document.querySelector(".cm-host .cm-lintRange-error"), 8000);
    await waitFor("the status bar counts the error", () => document.querySelector(".problems-status")?.textContent === "10");
    key("m", { ctrl: true, shift: true });
    await waitFor("Ctrl+Shift+M opens Problems with the error", () => document.querySelector(".problems-row")?.textContent.includes("Call to undefined function missingCall()"));
    check("the problem names its file and position", document.querySelector(".problems-file")?.textContent.includes("FlightController.php") && document.querySelector(".problems-row").textContent.includes("[Ln 19, Col 1]"));
    await ask({ op: "shot", name: "e2e-problems.png" });
    document.querySelector(".cm-host .cm-content").focus();
    key("z", { ctrl: true });
    await waitFor("fixing the code clears the problem", () => !document.querySelector(".problems-row") && document.querySelector(".problems-status")?.textContent === "00", 8000);
    typeInEditor("$this->st");
    await waitFor("typing offers the server's completions", () => document.querySelector(".cm-tooltip-autocomplete")?.textContent.includes("store"), 8000);
    check("completions filter by what was typed", !document.querySelector(".cm-tooltip-autocomplete").textContent.includes("index"));
    await ask({ op: "shot", name: "e2e-completion.png" });
    await sleep(150); // CodeMirror ignores Enter for 75 ms after the list opens
    key("Enter");
    await waitFor("Enter inserts the completion", () => editorText().includes("$this->store") && !document.querySelector(".cm-tooltip-autocomplete"));
    key("F12");
    await waitFor("F12 goes to the definition", () => status().includes("Ln 15, Col 21"));
    key("F12", { shift: true });
    await waitFor("Shift+F12 lists the references", () => document.querySelector(".quick-input")?.placeholder === "2 references" && quickItems().some((t) => t.includes("$this->store")));
    key("Escape");
    // hover: the pointer rests on the class name
    const word = [...document.querySelectorAll(".cm-host .cm-line")].find((l) => l.textContent.startsWith("class FlightController"));
    const lineBox = word.getBoundingClientRect();
    const at = { clientX: lineBox.left + 100, clientY: lineBox.top + lineBox.height / 2, bubbles: true };
    word.dispatchEvent(new MouseEvent("mousemove", at));
    await sleep(100);
    word.dispatchEvent(new MouseEvent("mousemove", at));
    await waitFor("hovering shows the server's description", () => document.querySelector(".cm-lsp-hover")?.textContent.includes("From the e2e language server"), 8000);
    key("t", { ctrl: true });
    await waitFor("Ctrl+T searches symbols in the project", () => document.querySelector(".quick-input")?.value === "#");
    setInput("#OrderCon");
    await waitFor("workspace symbols find OrderController", () => quickItems()[0]?.includes("OrderController") && quickItems()[0].includes("OrderController.php"), 8000);
    key("Enter");
    await waitFor("a workspace symbol opens its file", () => tabHas("OrderController.php", "active"));

    // 11. closing with unsaved changes (the deleted Order.php tab) asks first
    window.runtime.Quit();
    await waitFor("closing with unsaved changes asks first", () => modal()?.textContent.includes("Do you want to save the changes"));
    await ask({ op: "shot", name: "e2e-close.png" });
  } catch (e) {
    check("script error", false, String(e && e.stack ? e.stack : e));
  }
  localStorage.removeItem("phpide.settings");
  localStorage.removeItem("phpide.artisanHistory");
  localStorage.removeItem("phpide.layout");
  await write(".e2e/result.json", JSON.stringify(results, null, 2));
  // the driver checks that the app then quits by itself
  const dontSave = byText(".modal button", "Don't Save");
  if (dontSave) dontSave.click();
  else window.runtime.Quit();
})();
