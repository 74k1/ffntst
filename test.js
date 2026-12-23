// Test for tree-tabs.js. Load it after tree-tabs.js in a disposable profile.
{
  const report = [];
  const check = (name, actual, expected) => {
    const pass = JSON.stringify(actual) == JSON.stringify(expected);
    report.push(
      `${pass ? "PASS" : "FAIL"} ${name}` +
        (pass ? "" : `\n  expected ${JSON.stringify(expected)}\n  actual   ${JSON.stringify(actual)}`)
    );
  };

  async function run(window) {
    const { gBrowser, SessionStore, document } = window;
    const strip = gBrowser.tabContainer;
    const names = new Map();
    const wait = (ms = 60) => new Promise(done => window.setTimeout(done, ms));
    const level = tab => Number(tab.style.getPropertyValue("--tree-level"));
    const state = (win = window) =>
      win.gBrowser.openTabs
        .filter(tab => names.has(tab) || win != window)
        .map(tab => `${names.get(tab) ?? "?"}${level(tab)}${tab.hidden ? "h" : ""}`)
        .join(" ");
    const open = async (name, openerTab) => {
      const tab = gBrowser.addTrustedTab("about:blank#" + name, {
        skipAnimation: true,
        openerBrowser: openerTab?.linkedBrowser,
      });
      names.set(tab, name);
      await wait();
      return tab;
    };
    const close = async (...tabs) => {
      tabs.forEach(tab => gBrowser.removeTab(tab, { animate: false }));
      await wait();
    };
    const mouse = (target, button, types) => {
      const box = target.getBoundingClientRect();
      for (const type of types) {
        window.synthesizeMouseEvent(
          type, box.x + box.width / 2, box.y + box.height / 2, { button, clickCount: 1 }
        );
      }
      return wait();
    };
    const click = async (tab, part, button = 0) => {
      await mouse(tab, 0, ["mousemove"]); // The close button shows on hover.
      await mouse(tab.querySelector(part), button, ["mousedown", "mouseup"]);
    };
    const press = async name => {
      document.getElementById("tree-tabs-" + name).doCommand();
      await wait();
    };

    const initial = gBrowser.selectedTab;
    const a = await open("A");
    await close(initial);
    const b = await open("B", a);
    const c = await open("C", b);
    const d = await open("D", a);
    const e = await open("E");
    check("opener makes a tree", state(), "A0 B1 C2 D1 E0");

    gBrowser.moveTabAfter(a, e);
    await wait();
    check("tree follows its root", state(), "E0 A0 B1 C2 D1");
    gBrowser.moveTabBefore(e, d);
    await wait();
    check("drop between siblings nests", state(), "A0 B1 C2 E1 D1");
    gBrowser.moveTabAfter(e, d);
    await wait();
    check("move after last sibling keeps level", state(), "A0 B1 C2 D1 E1");
    gBrowser.selectedTab = e;
    await press("outdent");
    check("outdent", state(), "A0 B1 C2 D1 E0");
    await press("indent");
    check("indent", state(), "A0 B1 C2 D1 E1");
    await press("outdent");
    gBrowser.selectedTab = b;
    await press("outdent");
    check("outdent moves past the siblings", state(), "A0 D1 B0 C1 E0");
    await press("indent");
    check("indent joins the previous tree", state(), "A0 D1 B1 C2 E0");

    gBrowser.selectedTab = e;
    await wait();
    await click(a, ".tab-icon-stack");
    check("favicon collapses", state(), "A0 D1h B1h C2h E0");
    check("favicon does not select", names.get(gBrowser.selectedTab), "E");
    check("aria-expanded", a.getAttribute("aria-expanded"), "false");
    gBrowser.moveTabAfter(a, e);
    await wait();
    check("collapsed tree moves", state(), "E0 A0 D1h B1h C2h");
    gBrowser.moveTabAfter(e, a);
    await wait();
    check("drop after collapsed tree stays visible", state(), "A0 D1h B1h C2h E0");
    gBrowser.selectedTab = c;
    await wait();
    check("selection expands ancestors", state(), "A0 D1 B1 C2 E0");
    await mouse(a.querySelector(".tab-icon-stack"), 2, ["contextmenu"]);
    check("right click selects the tree", gBrowser.selectedTabs.map(t => names.get(t)), ["A", "D", "B", "C"]);
    document.getElementById("tabContextMenu").hidePopup();
    gBrowser.clearMultiSelectedTabs();

    await close(b);
    check("close moves children up", state(), "A0 D1 C1 E0");
    gBrowser.selectedTab = e;
    await click(a, ".tab-icon-stack");
    await close(a);
    await wait(300);
    check("close of collapsed root closes the tree", state(), "E0");
    const f = await open("F", e);
    await open("G", f);
    gBrowser.pinTab(e);
    await wait();
    check("pin releases children", state().replace(/E0 /, ""), "F0 G1");
    gBrowser.unpinTab(e);
    await wait();
    check("unpin", state(), "E0 F0 G1");
    await click(f, ".tab-close-button", 1);
    await wait(300);
    check("middle click on close closes the tree", state(), "E0");

    const h = await open("H", e);
    const i = await open("I", h);
    const group = gBrowser.addTabGroup([h], { insertBefore: h });
    await wait();
    check("tree enters a tab group", [state(), i.group == group], ["E0 H0 I1", true]);
    group.ungroupTabs();
    await wait();
    check("tree leaves a tab group", [state(), i.group], ["E0 H0 I1", null]);

    const [j, k, l] = ["J", "K", "L"].map(name => {
      const tab = gBrowser.addTrustedTab("about:blank#" + name, {
        openerBrowser: e.linkedBrowser,
      });
      names.set(tab, name);
      return tab;
    });
    await wait();
    check("several children in one task", state(), "E0 J1 K1 L1 H0 I1");
    await close(j, k, l);

    // Drag and drop
    const events = {
      window, parent: window, _EU_Ci: Ci, _EU_Cc: Cc, navigator: window.navigator,
      setTimeout: window.setTimeout.bind(window), KeyboardEvent: window.KeyboardEvent,
    };
    Services.scriptloader.loadSubScript(
      "chrome://remote/content/external/EventUtils.js", events
    );
    const m = await open("M");
    gBrowser.selectedTab = m;
    await wait(300);
    let dragged;
    window.addEventListener("drop", () => {
      dragged = gBrowser.selectedTabs.map(tab => names.get(tab));
    }, { capture: true, once: true });
    const drag = async (from, to, fraction, clientX = 110) => {
      const { top, height } = to.getBoundingClientRect();
      await events.synthesizePlainDragAndDrop({
        srcElement: from.querySelector(from.pinned ? ".tab-icon-stack" : ".tab-label-container"),
        destElement: to,
        dragEvent: { clientX, clientY: top + height * fraction },
        srcWindow: window,
        destWindow: window,
      });
      await wait(300);
    };
    const newTab = document.getElementById("tabs-newtab-button");
    let overNewTab;
    strip.addEventListener("dragenter", () => {
      const over = events.createDragEventObject("dragover", newTab, window, null, {});
      events.sendDragEvent(over, newTab, window);
      overNewTab = m.getAttribute("tree-drop");
      events.sendDragEvent({ type: "dragleave" }, newTab, window);
      check("leaving the strip clears the indicator", !!strip.querySelector("[tree-drop]"), false);
    }, { once: true });
    await drag(h, m, 0.9);
    check("New Tab keeps the tree drop handler", overNewTab, "after");
    check("drag takes the tree", dragged, ["H", "I"]);
    check("drag clears its selection", gBrowser.multiSelectedTabsCount, 0);
    check("returning to the strip moves the tree", state(), "E0 M0 H0 I1");
    await drag(h, i, 0.5);
    check("cannot drop on a descendant", state(), "E0 M0 H0 I1");
    await drag(h, e, 0.5);
    check("drop on a tab nests the tree", state(), "E0 H1 I2 M0");
    await drag(m, e, 0.1);
    check("drop above a tree", state(), "M0 E0 H1 I2");
    await drag(m, e, 0.9);
    check("drop below a tree", state(), "E0 H1 I2 M0");
    await drag(h, m, 0.9);
    check("drop at root level", state(), "E0 M0 H0 I1");
    check("drop clears the indicator", !!strip.querySelector("[tree-drop]"), false);
    await drag(i, i, 0.5, 12);
    check("pull the last child out", state(), "E0 M0 H0 I0");
    await drag(i, h, 0.5);
    await drag(i, newTab, 0.5);
    check("empty space drops at root", state(), "E0 M0 H0 I0");
    await drag(i, h, 0.5);

    const [n, o] = [await open("N", h), await open("O", h)];
    // At the start of a drag, Firefox gathers the selection in this order.
    [o, n, i].forEach(tab => gBrowser.moveTabAfter(tab, h));
    await wait();
    check("gathering for a drag keeps the levels", state(), "E0 M0 H0 I1 N1 O1");
    await close(n, o);

    // Panels
    const { prompt } = Services;
    const answer = value => {
      Services.prompt = {
        prompt: (w, t, m, input) => ((input.value = value), true),
      };
    };
    const header = document.getElementById("tree-tabs-header");
    const current = (win = window) =>
      win.document.querySelector('#tree-tabs-header [aria-pressed="true"]').label;
    const buttons = (win = window) => [...win.document.querySelectorAll("#tree-tabs-header > toolbarbutton")]
      .filter(button => button.getBoundingClientRect().width > 0).map(button => button.label);
    const menu = async (label, button = header.lastChild) => {
      const popup = document.getElementById(
        button == strip.arrowScrollbox ? "toolbar-context-menu" : "tree-tabs-panel-menu"
      );
      await mouse(button, 2, ["contextmenu"]);
      check(`right click for ${label}`, popup.state, "open");
      const command = [...popup.querySelectorAll("menuitem")].find(node => node.label == label);
      check(`${label} enabled`, !command.closest("[hidden]") && !command.disabled, true);
      command.doCommand();
      popup.hidePopup();
      Services.prompt = prompt;
      await wait(500);
    };
    const pins = strip.pinnedTabsContainer;
    const visiblePins = (win = window) => win.gBrowser.visibleTabs.filter(tab => tab.pinned);
    gBrowser.pinTab(e);
    await wait();
    check("one panel takes no space", header.getBoundingClientRect().height, 0);
    const splitter = document.getElementById("vertical-pinned-tabs-splitter");
    check("no pin resize handle", splitter.getBoundingClientRect().height, 0);
    const row = pins.getBoundingClientRect().height;
    pins.style.height = "300px";
    check("pin tray ignores saved height", pins.getBoundingClientRect().height, row);
    pins.style.height = "";
    answer("Work");
    await menu("New Panel…", strip.arrowScrollbox);
    names.set(gBrowser.selectedTab, "W");
    const w = gBrowser.selectedTab;
    check("new panel", [current(), state()], ["Work", "E0h M0h H0h I1h W0"]);
    check("empty pin tray takes no space", [visiblePins().length, pins.getBoundingClientRect().height], [0, 0]);
    const x = await open("X", w);
    check("both panels visible", buttons(), ["Main", "Work"]);
    await menu("Moon");
    check("toolkit panel icon", header.lastChild.style.getPropertyValue("--panel-icon"), "url(chrome://global/skin/icons/moon.svg)");
    await menu("Mail", header.firstChild);
    check("set inactive panel icon", [current(), header.firstChild.style.getPropertyValue("--panel-icon")], ["Work", "url(chrome://browser/skin/mail.svg)"]);
    await mouse(header.firstChild, 0, ["mousedown", "mouseup"]);
    check("click switches panel", current(), "Main");
    check("pins below panel buttons", header.getBoundingClientRect().bottom <= pins.getBoundingClientRect().top && e.getBoundingClientRect().height > 0, true);
    await mouse(header.lastChild, 0, ["mousedown", "mouseup"]);
    check("click switches back", current(), "Work");
    await press("nextPanel");
    check("next panel", [current(), state()], ["Main", "E0 M0 H0 I1 W0h X1h"]);
    await press("previousPanel");
    check("previous panel", current(), "Work");
    await drag(w, header.lastChild, 0.5, 180);
    check("drop on current panel does nothing", [current(), level(x)], ["Work", 1]);
    let overPanel;
    window.addEventListener("drop", () => {
      overPanel = [current(), header.firstChild.getAttribute("tree-drop")];
    }, { capture: true, once: true });
    await drag(w, header.firstChild, 0.5, 60);
    check("hover marks panel without switching", overPanel, ["Work", "inside"]);
    check("drop moves tree to panel", [current(), state()], ["Main", "E0 M0 H0 I1 W0 X1"]);
    check("panel drop clears marker", !!strip.querySelector("[tree-drop]"), false);
    check("moving the last tree hides the bar", header.getBoundingClientRect().height, 0);
    const moveMenu = document.getElementById("moveTabOptionsMenu");
    const moveTo = async (tab, name) => {
      await mouse(tab, 2, ["contextmenu"]);
      const move = moveMenu.parentElement;
      check("Move Tab enabled", !move.hidden && !move.disabled, true);
      move.open = true;
      await wait();
      const command = [...moveMenu.children].find(node => node.label == name);
      check(`Move Tab lists ${name}`, [moveMenu.state, command?.disabled], ["open", false]);
      moveMenu.activateItem(command);
      await wait();
    };
    gBrowser.selectedTab = w;
    await moveTo(w, "Work");
    check("move tree back to empty panel", [current(), state(), buttons()], ["Work", "E0h M0h H0h I1h W0 X1", ["Main", "Work"]]);
    await moveTo(x, "Main");
    check("move to panel", state(), "E0h M0h H0h I1h W0 X1h");
    const pin = gBrowser.addTrustedTab("about:blank#pin", { pinned: true });
    await wait();
    check("new pin in current panel", visiblePins().map(t => t == pin), [true]);
    await moveTo(pin, "Main");
    check("move pin to panel", [pin.pinned, pin.hidden, visiblePins().length], [true, true, 0]);
    await press("nextPanel");
    await drag(pin, header.lastChild, 0.5, 180);
    check("drop keeps pin in new panel", [current(), pin.pinned, pin.hidden, e.hidden], ["Work", true, false, true]);
    gBrowser.selectedTab = w;
    await close(pin);
    gBrowser.pinTab(w);
    await wait();
    answer("Play");
    await menu("Rename Panel…");
    check("rename panel", [current(), state()], ["Play", "E0h W0 M0h H0h I1h X1h"]);
    await press("nextPanel");
    check("other panel's pins stay hidden", visiblePins().map(t => names.get(t)), ["E"]);
    gBrowser.unpinTab(e);
    await wait();
    await press("previousPanel");
    check("panel with only a pin", [gBrowser.selectedTab == w, w.pinned, e.hidden], [true, true, true]);
    await moveTo(w, "Main");
    check("move the only visible tab", [current(), buttons(), w.pinned], ["Main", [], true]);
    await moveTo(w, "Play");
    await close(w);
    await wait(300);
    check("last tab of a panel keeps the window", [window.closed, current()], [false, "Main"]);
    check("closing the last pin hides the bar", header.getBoundingClientRect().height, 0);
    await press("nextPanel");
    check("cycling does not reopen an empty panel", current(), "Main");
    answer("Other");
    await menu("New Panel…", strip.arrowScrollbox);
    const otherTab = gBrowser.selectedTab;
    check("empty middle panel has no button", buttons(), ["Main", "Other"]);
    await press("previousPanel");
    check("keys skip empty panels", current(), "Main");
    header.dispatchEvent(new window.WheelEvent("wheel", { deltaY: 1 }));
    await wait();
    check("scrolling skips empty panels", current(), "Other");
    await menu("Play", strip.arrowScrollbox);
    names.set(gBrowser.selectedTab, "Y");
    const y = gBrowser.selectedTab;
    check("opening in an empty panel restores its position and icon", [current(), buttons(), header.children[1].style.getPropertyValue("--panel-icon")], ["Play", ["Main", "Play", "Other"], "url(chrome://global/skin/icons/moon.svg)"]);
    await close(otherTab);
    gBrowser.pinTab(y);
    await wait();

    // A tab group in a hidden panel
    await press("nextPanel");
    const p = gBrowser.addTabGroup([m], { insertBefore: m });
    await press("nextPanel");
    check("group of hidden panel has no height", [current(), Math.round(p.getBoundingClientRect().height)], ["Play", 0]);

    // Sessions and windows
    await press("nextPanel");
    p.ungroupTabs();
    const q = await open("Q", e);
    await open("R", q);
    gBrowser.selectedTab = h;
    await wait();
    await click(e, ".tab-icon-stack");
    const other = window.OpenBrowserWindow();
    await new Promise(done => other.addEventListener("load", done, { once: true }));
    await wait(2500);
    const shape = win => win.gBrowser.openTabs.filter(tab => !tab.pinned)
      .map(tab => `${tab.style.getPropertyValue("--tree-level")}${tab.hidden ? "h" : ""}`).join(" ");
    SessionStore.setWindowState(other, SessionStore.getWindowState(window), true);
    await wait(1500);
    check("session restore", [shape(other), current(other)], [shape(window), "Main"]);
    const restoredPin = other.gBrowser.openTabs.find(tab => tab.pinned);
    check("empty panel stays hidden after restore", buttons(other), ["Main", "Play"]);
    check("restored pin in other panel", restoredPin?.hidden, true);
    other.gBrowser.selectedTab = restoredPin;
    await wait();
    check("select pin switches panel", [current(other), restoredPin.hidden], ["Play", false]);
    other.document.getElementById("tree-tabs-nextPanel").doCommand();
    await wait();

    other.gBrowser.addTrustedTab("about:blank#guest");
    const count = other.gBrowser.openTabs.length;
    other.gBrowser.adoptTab(e, { tabIndex: other.gBrowser.tabs.length });
    await wait(500);
    const tail = other.gBrowser.openTabs.slice(count - 1).map(tab => [Number(tab.style.getPropertyValue("--tree-level")), tab.hidden]);
    check("collapsed tree goes to another window", [other.gBrowser.openTabs.length - count, tail], [3, [[0, false], [0, false], [1, false], [2, false]]]);
    other.close();
    await wait(300);

    const s = await open("S");
    const t = await open("T", s);
    const u = await open("U", s);
    await close(t);
    const again = SessionStore.undoCloseTab(window, 0);
    names.set(again, "T");
    await wait(800);
    check("undo close restores the level", state().split(" ").slice(-3), ["S0", "T1", "U1"]);
    const copy = gBrowser.duplicateTab(s);
    names.set(copy, "S'");
    await wait(800);
    check("duplicate does not take the children", state().split(" ").slice(-4), ["S0", "T1", "U1", "S'0"]);
    await open("V", again);
    gBrowser.addTabSplitView([again, u], { insertBefore: again });
    await wait(300);
    gBrowser.moveTabAfter(s, copy);
    await wait(300);
    check("split view goes with its tree", [again.splitview == u.splitview && !!u.splitview, names.get(gBrowser.tabs.at(-4))], [true, "S"]);

    // Horizontal tabs
    const attributes = () =>
      gBrowser.tabs.filter(tab => tab.hidden || tab.hasAttribute("aria-expanded") || tab.style.getPropertyValue("--tree-level")).length;
    Services.prefs.setBoolPref("sidebar.verticalTabs", false);
    await wait(500);
    check("horizontal: no trace", [
      strip.getAttribute("orient"), attributes(),
      document.querySelectorAll("[id^=tree-tabs]").length,
      [...moveMenu.children].filter(n => n.label == "Main" || n.label == "Work").length,
    ], ["horizontal", 0, 0, 0]);
    const order = gBrowser.tabs.map(tab => names.get(tab));
    const z = gBrowser.addTrustedTab("about:blank#Z", { openerBrowser: h.linkedBrowser });
    await wait();
    check("horizontal: native open position", gBrowser.tabs.indexOf(z), gBrowser.tabs.indexOf(h) + 1);
    await close(z);
    check("horizontal: order untouched", gBrowser.tabs.map(tab => names.get(tab)), order);
    gBrowser.moveTabAfter(h, gBrowser.tabs.at(-1));
    await wait();
    check("horizontal: move takes one tab", names.get(gBrowser.tabs.at(-1)), "H");
    check("horizontal: still no trace", attributes(), 0);
    Services.prefs.setBoolPref("sidebar.verticalTabs", true);
    await wait(500);
    check("vertical again", [strip.getAttribute("orient"), header.isConnected || !!document.getElementById("tree-tabs-header")], ["vertical", true]);
    check("pin hidden again", y.hidden, true);
    await menu("Remove Panel", document.getElementById("tree-tabs-header").lastChild);
    check("removing panel keeps its pins", [y.hidden, y.pinned, document.getElementById("tree-tabs-header").getBoundingClientRect().height], [false, true, 0]);
  }

  const observer = async window => {
    Services.obs.removeObserver(observer, "browser-delayed-startup-finished");
    const errors = [];
    const listener = { observe: message => {
      if (message instanceof Ci.nsIScriptError && !(message.flags & 1) && /cfg|tabbrowser/i.test(message.sourceName)) {
        errors.push(`${message.sourceName}:${message.lineNumber} ${message.errorMessage}`);
      }
    } };
    Services.console.registerListener(listener);
    await window.SidebarController.promiseInitialized;
    await new Promise(done => window.setTimeout(done, 1500));
    try {
      await run(window);
    } catch (error) {
      report.push(`FAIL ${error}\n${error.stack}`);
    }
    check("no console errors", errors, []);
    await window.IOUtils.writeUTF8(Services.env.get("TREE_TABS_REPORT"), report.join("\n") + "\n");
    Services.startup.quit(Ci.nsIAppStartup.eForceQuit);
  };
  Services.obs.addObserver(observer, "browser-delayed-startup-finished");
}
