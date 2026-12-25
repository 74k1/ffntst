// Tree Tabs: tree structure and panels for the native vertical tabs.
{
  /* Configuration */

  const INDENT = 12; // Pixels for each tree level.
  const INDENT_LEVELS = 6; // Deeper levels get no more indentation.
  const CLOSE_COLLAPSED_TREE = true; // false: the children move up one level.
  const DEFAULT_PANEL = "Main";
  const KEYS = {
    toggleTree: { modifiers: "accel,alt", key: " " },
    outdent: { modifiers: "accel,alt", keycode: "VK_LEFT" },
    indent: { modifiers: "accel,alt", keycode: "VK_RIGHT" },
    nextPanel: { modifiers: "accel,alt", keycode: "VK_PAGE_DOWN" },
    previousPanel: { modifiers: "accel,alt", keycode: "VK_PAGE_UP" },
  };

  /* End of configuration */

  const OWNER = "tree-tabs";
  const HEADER = "tree-tabs-header";
  const BROWSER_ICONS = [
    "home", "library", "bookmark", "mail", "history", "tab", "pin", "screenshot",
    "translations",
  ];
  const ICONS = [
    ...BROWSER_ICONS, "folder", "heart", "moon", "sun", "users", "developer",
    "experiments", "lightbulb", "trophy", "newsfeed", "settings",
  ];
  const iconURL = icon => BROWSER_ICONS.includes(icon)
    ? `chrome://browser/skin/${icon}.svg`
    : `chrome://global/skin/icons/${icon}.svg`;

  const STYLE = `data:text/css,${encodeURIComponent(`
    #tabbrowser-tabs[orient="vertical"] {
      #${HEADER} > [tree-drop="inside"],
      .tabbrowser-tab[tree-drop="inside"] .tab-background {
        box-shadow: inset 0 0 0 2px AccentColor;
      }
      .tabbrowser-tab:is([tree-drop="before"], [tree-drop="after"]) {
        position: relative;
        &::after {
          content: "";
          position: absolute;
          inset-inline: var(--tab-margin-inline-inner);
          margin-inline-start: calc(min(var(--tree-drop-level), ${INDENT_LEVELS}) * ${INDENT}px);
          height: 2px;
          background-color: AccentColor;
          pointer-events: none;
        }
        &[tree-drop="before"]::after { top: 0; }
        &[tree-drop="after"]::after { bottom: 0; }
      }
      &[expanded] .tabbrowser-tab:not([pinned], tab-split-view-wrapper *) {
        > .tab-stack {
          margin-inline-start: calc(min(var(--tree-level, 0), ${INDENT_LEVELS}) * ${INDENT}px);
        }
        &[aria-expanded] .tab-icon-stack {
          position: relative;
          cursor: pointer;
        }
        &[aria-expanded] .tab-icon-stack:hover,
        &[aria-expanded="false"] .tab-icon-stack {
          > :is(.tab-icon-image, .tab-icon-pending, .tab-throbber) {
            opacity: 0;
          }
          &::before {
            content: "";
            position: absolute;
            inset-inline-start: 0;
            width: var(--icon-size);
            height: var(--icon-size);
            background-color: currentColor;
            mask: url(chrome://global/skin/icons/arrow-down.svg) center no-repeat;
            pointer-events: none;
          }
        }
        &[aria-expanded="false"] .tab-icon-stack::before {
          rotate: -90deg;
        }
        &[aria-expanded="false"]:dir(rtl) .tab-icon-stack::before {
          rotate: 90deg;
        }
        &[aria-expanded="false"] .tab-content::after {
          content: var(--tree-size);
          margin-inline: var(--space-xsmall);
          font-size: var(--font-size-small);
          font-variant-numeric: tabular-nums;
          opacity: 0.75;
        }
        .tab-close-button { order: 1; }
      }
      /* The box must stay in the layout: native drag measures group labels. */
      tab-group:not(:has(.tabbrowser-tab:not([hidden]))) {
        visibility: hidden;
        block-size: 0;
        min-block-size: 0;
        overflow: clip;
      }
      #vertical-pinned-tabs-splitter,
      #pinned-tabs-container:not(:has(> .tabbrowser-tab:not([hidden]))) {
        display: none;
      }
      #pinned-tabs-container {
        flex-shrink: 0;
        height: auto !important; /* Override the splitter height saved by Firefox. */
      }
      > #${HEADER} {
        margin-inline: var(--tab-margin-inline-inner);
        gap: var(--space-xsmall);
        flex-wrap: wrap;

        > toolbarbutton {
          appearance: none;
          flex: 1 1 5em;
          min-width: 0;
          min-height: var(--tab-min-height);
          border-radius: var(--tab-border-radius);
          padding-inline: calc(var(--tab-padding-inline) - var(--tab-margin-inline-inner));

          &:hover { background-color: var(--tab-background-color-hover); }
          &[aria-pressed="true"] {
            color: var(--tab-text-color-selected);
            background-color: var(--tab-background-color-selected);
            outline: var(--tab-border);
            outline-color: var(--tab-border-color-selected);
            outline-offset: var(--tab-outline-offset);
            box-shadow: var(--tab-box-shadow-selected);
          }
          &::before {
            content: "";
            width: var(--icon-size);
            height: var(--icon-size);
            background-color: currentColor;
            mask: var(--panel-icon) center / contain no-repeat;
          }
          > .toolbarbutton-text {
            text-align: start;
            padding-inline-start: var(--tab-icon-margin-inline-end);
          }
        }
      }
      &:not([expanded]) > #${HEADER} {
        display: none;
      }
    }
  `)}`;

  function attach(window) {
    const { document, gBrowser, SessionStore } = window;
    const strip = gBrowser.tabContainer;
    const isVertical = () => strip.getAttribute("orient") == "vertical";
    let session = null;

    const read = (tab, key) =>
      SessionStore.getCustomTabValue(tab, `${OWNER}.${key}`);
    const write = (tab, key, value) => {
      if (value) {
        SessionStore.setCustomTabValue(tab, `${OWNER}.${key}`, String(value));
      } else {
        SessionStore.deleteCustomTabValue(tab, `${OWNER}.${key}`);
      }
    };
    const reveal = tab => {
      if (SessionStore.getCustomTabValue(tab, "hiddenBy") == OWNER) {
        gBrowser.showTab(tab);
      }
    };

    // Everything that start() installs is removed when its signal aborts.
    function start(signal) {
      const opened = new Map(); // tab => true if it came from another window
      const moved = new Set();
      const departed = new Map(); // tab => its replacement in another window
      let outline = new Map(); // tab => node, as of the last settle()
      let panels;
      let visiblePanels;
      let lastInPanel = null;
      let scheduled = false;
      let settling = false;

      /* Model: a tab stores its level and panel. The strip order gives the rest. */

      const panelOf = tab => {
        const name = read(tab, "panel");
        return panels.names.includes(name) ? name : panels.names[0];
      };

      function loadPanels() {
        const saved = SessionStore.getCustomWindowValue(window, OWNER);
        panels = saved
          ? JSON.parse(saved)
          : { names: [DEFAULT_PANEL], current: DEFAULT_PANEL };
        panels.icons ??= panels.names.map((_, i) => ICONS[i % ICONS.length]);
      }

      function savePanels() {
        SessionStore.setCustomWindowValue(window, OWNER, JSON.stringify(panels));
      }

      // A tree does not cross the edge of a panel or of a tab group.
      const scopeOf = tab => JSON.stringify([panelOf(tab), tab.group?.id]);

      function scan(excluded = new Set()) {
        const nodes = new Map();
        const branches = new Map();
        for (const tab of gBrowser.openTabs) {
          if (tab.pinned || excluded.has(tab)) {
            continue;
          }
          const scope = scopeOf(tab);
          const level = Number(read(tab, "level"));
          const ancestors = (branches.get(scope) ?? []).slice(0, level);
          const node = {
            tab,
            scope,
            ancestors,
            level: ancestors.length,
            descendants: [],
            collapsed: read(tab, "collapsed") == "true",
          };
          ancestors.forEach(ancestor => ancestor.descendants.push(node));
          branches.set(scope, [...ancestors, node]);
          nodes.set(tab, node);
        }
        return nodes;
      }

      const treeOf = node => [node, ...node.descendants];

      /* Changes */

      function place(tabs, anchor, before = false) {
        const start = gBrowser.tabs.indexOf(anchor) + (before ? -tabs.length : 1);
        const inPlace = (tab, i) =>
          gBrowser.tabs[start + i] == tab && tab.group == anchor.group;
        if (!tabs.every(inPlace)) {
          const elements = new Set(tabs.map(tab => tab.splitview ?? tab));
          elements.delete(anchor.splitview);
          const nested = settling;
          settling = true; // The TabMove events of this move need no work.
          try {
            if (before) {
              gBrowser.moveTabsBefore([...elements], anchor);
            } else {
              gBrowser.moveTabsAfter([...elements], anchor);
            }
          } finally {
            settling = nested;
          }
        }
      }

      function setLevel(tree, level) {
        for (const node of tree) {
          write(node.tab, "level", level + node.level - tree[0].level);
        }
      }

      function depart(tab, replacement) {
        const node = outline.get(tab);
        const rest = node?.descendants.filter(({ tab }) => tab.isOpen) ?? [];
        if (tab.pinned) {
          write(tab, "level", "");
          write(tab, "collapsed", "");
          tab.style.removeProperty("--tree-level");
          tab.style.removeProperty("--tree-size");
          tab.removeAttribute("aria-expanded");
        }
        if (!rest.length) {
          return;
        }
        if (node.collapsed && replacement) {
          const target = replacement.ownerDocument.defaultView.gBrowser;
          const adopted = new Map([[node, replacement]]);
          let tabIndex = target.tabs.indexOf(replacement);
          for (const child of rest) {
            const copy = target.adoptTab(child.tab, { tabIndex: ++tabIndex });
            if (copy) {
              copy.openerTab = adopted.get(child.ancestors.at(-1)) ?? replacement;
              adopted.set(child, copy);
            }
          }
        } else if (node.collapsed && tab.closing && CLOSE_COLLAPSED_TREE) {
          gBrowser.removeTabs(rest.map(({ tab }) => tab));
        } else {
          for (const { tab } of rest) {
            write(tab, "level", Math.max(0, Number(read(tab, "level")) - 1));
          }
        }
      }

      // The tab and the tabs that must travel with it.
      function arrivingTree(tab, previous, pending) {
        const node = previous.get(tab);
        if (node) {
          return treeOf(node).filter(({ tab }) => tab.isOpen && !tab.pinned);
        }
        const tree = [];
        for (const next of gBrowser.tabs.slice(gBrowser.tabs.indexOf(tab))) {
          const level = Number(read(next, "level"));
          if (
            tree.length &&
            (!pending.has(next) ||
              previous.has(next) ||
              next.group != tab.group ||
              read(next, "panel") != read(tab, "panel") ||
              level <= tree[0].level)
          ) {
            break;
          }
          tree.push({ tab: next, level });
        }
        return tree;
      }

      function arrive(tree, pending) {
        const [{ tab, level, ancestors }] = tree;
        const tabs = tree.map(({ tab }) => tab);
        const opener = opened.has(tab) ? outline.get(tab.openerTab) : null;
        const neighbor = tab.group?.tabs.find(other => !pending.has(other));
        let panel = read(tab, "panel");
        if (neighbor || opener) {
          panel = panelOf(neighbor ?? opener.tab);
        } else if (!panel || opened.get(tab)) {
          panel = panels.current;
        }
        tabs.forEach(tab => write(tab, "panel", panel));

        if (opener && opener.scope == scopeOf(tab)) {
          write(opener.tab, "collapsed", "");
          place(tabs, treeOf(opener).at(-1).tab);
          setLevel(tree, opener.level + 1);
          return;
        }

        // Keep the level, within the limits that the two neighbors set. A tab that
        // is still below its parent stays a child: native drag moves such tabs too.
        const scope = scopeOf(tab);
        const peers = [...outline.values()].filter(node => node.scope == scope);
        let index = peers.findIndex(
          node =>
            tab.compareDocumentPosition(node.tab) &
            window.Node.DOCUMENT_POSITION_FOLLOWING
        );
        index = index < 0 ? peers.length : index;
        let above = peers[index - 1];
        above = above?.ancestors.find(node => node.collapsed) ?? above;
        if (above?.collapsed && above.descendants.length) {
          const last = above.descendants.at(-1);
          index = peers.indexOf(last) + 1;
          place(tabs, last.tab);
        } else {
          place(tabs.slice(1), tab);
        }
        const lowest = peers[index]?.level ?? 0;
        const parent = ancestors?.at(-1)?.tab;
        const isChild =
          parent && [...(above?.ancestors ?? []), above].some(node => node?.tab == parent);
        const highest = Math.max(lowest, isChild ? level : (above?.level ?? 0));
        setLevel(tree, Math.min(Math.max(level, lowest), highest));
      }

      function settle() {
        scheduled = false;
        if (signal.aborted || window.closed) {
          return;
        }
        settling = true;
        try {
          loadPanels();
          departed.forEach((replacement, tab) => depart(tab, replacement));
          for (const [tab, adopted] of opened) {
            if (tab.pinned && tab.isOpen && (adopted || !read(tab, "panel"))) {
              write(tab, "panel", panels.current);
            }
          }

          const previous = outline;
          const pending = new Set(
            [...moved, ...opened.keys()].filter(tab => tab.isOpen && !tab.pinned)
          );
          for (const tab of [...previous.keys(), ...gBrowser.openTabs]) {
            if (pending.has(tab)) {
              const tree = arrivingTree(tab, previous, pending);
              tree.forEach(({ tab }) => pending.add(tab));
              outline = scan(pending);
              arrive(tree, pending);
              tree.forEach(({ tab }) => pending.delete(tab));
            }
          }
          show();
        } finally {
          opened.clear();
          moved.clear();
          departed.clear();
          settling = false;
        }
      }

      function show() {
        const { selectedTab } = gBrowser;
        outline = scan();
        const selected = outline.get(selectedTab);
        if (selected) {
          for (const node of selected.ancestors.filter(node => node.collapsed)) {
            node.collapsed = false;
            write(node.tab, "collapsed", "");
          }
        }
        if (selectedTab?.isOpen && panels.current != panelOf(selectedTab)) {
          panels.current = panelOf(selectedTab);
          savePanels();
        }

        const occupied = new Set();
        for (const tab of gBrowser.openTabs) {
          const node = outline.get(tab);
          const name = panelOf(tab);
          occupied.add(name);
          if (name == panels.current && !node?.ancestors.some(n => n.collapsed)) {
            reveal(tab);
          } else if (!tab.pinned) {
            gBrowser.hideTab(tab, OWNER);
          } else if (!tab.hidden && !tab.linkedBrowser._sharingState?.webRTC?.sharing) {
            // hideTab refuses pins. Keep them pinned and out of keyboard navigation.
            tab.setAttribute("hidden", "true");
            strip._invalidateCachedVisibleTabs();
            tab.dispatchEvent(new window.Event("TabHide", { bubbles: true }));
            SessionStore.setCustomTabValue(tab, "hiddenBy", OWNER);
          }
          if (!node) {
            continue;
          }
          const { level, descendants, collapsed } = node;
          tab.style.setProperty("--tree-level", level);
          tab.style.setProperty("--tree-size", `"${descendants.length}"`);
          if (descendants.length) {
            tab.setAttribute("aria-expanded", !collapsed);
          } else {
            tab.removeAttribute("aria-expanded");
          }
        }
        visiblePanels = panels.names.filter(name => occupied.has(name));
        showPanels();

        // Without a successor, Firefox closes the window with its last visible tab.
        if (lastInPanel) {
          gBrowser.setSuccessor(lastInPanel, null);
          lastInPanel = null;
        }
        if (selectedTab?.isOpen && gBrowser.visibleTabs.length == 1) {
          const next = latest(gBrowser.openTabs.filter(tab => tab != selectedTab));
          if (next) {
            gBrowser.setSuccessor(selectedTab, next);
            lastInPanel = selectedTab;
          }
        }
      }

      function schedule() {
        if (!scheduled) {
          scheduled = true;
          window.queueMicrotask(settle);
        }
      }

      const latest = tabs =>
        tabs.reduce(
          (best, tab) => (best?.lastAccessed > tab.lastAccessed ? best : tab),
          null
        );

      /* Tree commands */

      function toggleTree(tab) {
        const node = outline.get(tab);
        if (!node?.descendants.length) {
          return;
        }
        if (node.descendants.some(({ tab }) => tab.selected)) {
          gBrowser.selectedTab = tab;
        }
        write(tab, "collapsed", node.collapsed ? "" : "true");
        schedule();
      }

      function selectTree(tab) {
        gBrowser.selectedTab = tab;
        for (const node of treeOf(outline.get(tab))) {
          gBrowser.addToMultiSelectedTabs(node.tab);
        }
      }

      function indent(tab) {
        const node = outline.get(tab);
        const peers = [...outline.values()].filter(
          peer => peer.scope == node?.scope
        );
        const above = peers[peers.indexOf(node) - 1];
        if (above?.level >= node?.level) {
          write((above.ancestors[node.level] ?? above).tab, "collapsed", "");
          setLevel(treeOf(node), node.level + 1);
          schedule();
        }
      }

      function outdent(tab) {
        const node = outline.get(tab);
        const parent = node?.ancestors.at(-1);
        if (parent) {
          setLevel(treeOf(node), parent.level);
          place(
            treeOf(node).map(({ tab }) => tab),
            parent.descendants.findLast(peer => !treeOf(node).includes(peer))?.tab ??
              parent.tab
          );
          schedule();
        }
      }

      /* Panel commands */

      const tabsIn = name =>
        gBrowser.openTabs.filter(tab => panelOf(tab) == name);

      function switchPanel(name) {
        panels.current = name;
        savePanels();
        const tab = latest(tabsIn(name));
        if (tab) {
          gBrowser.selectedTab = tab;
        } else {
          document.getElementById("cmd_newNavigatorTab").doCommand();
        }
        schedule();
      }

      function stepPanel(step) {
        const count = visiblePanels.length;
        if (count > 1) {
          const index = visiblePanels.indexOf(panels.current) + step + count;
          switchPanel(visiblePanels[index % count]);
        }
      }

      function askPanelName(title, value) {
        const input = { value };
        const accepted = Services.prompt.prompt(
          window, title, "Panel name:", input, null, {}
        );
        const name = input.value.trim();
        return accepted && name && !panels.names.includes(name) ? name : null;
      }

      function createPanel() {
        const name = askPanelName("New Panel", "");
        if (name) {
          panels.names.push(name);
          panels.icons.push(ICONS.find(icon => !panels.icons.includes(icon)) ?? "tab");
          switchPanel(name);
        }
      }

      function replacePanel(old, name) {
        const { names, icons } = panels;
        const index = names.indexOf(old);
        const neighbor = visiblePanels.indexOf(old) - 1;
        const replacement = name ?? visiblePanels[neighbor] ?? visiblePanels[1];
        tabsIn(old).forEach(tab => write(tab, "panel", replacement));
        if (panels.current == old) {
          panels.current = replacement;
        }
        if (name) {
          names[index] = name;
        } else {
          names.splice(index, 1);
          icons.splice(index, 1);
        }
        savePanels();
        schedule();
      }

      function renamePanel(old) {
        const name = askPanelName("Rename Panel", old);
        if (name) {
          replacePanel(old, name);
        }
      }

      // A tab group moves as a unit. A tree does too: see settle().
      function moveToPanel(tabs, name) {
        for (const tab of tabs.flatMap(tab => tab.group?.tabs ?? tab)) {
          write(tab, "panel", name);
          moved.add(tab);
        }
        schedule();
      }

      /* User interface */

      function element(tag, attributes, ...children) {
        const node = document.createXULElement(tag);
        for (const [name, value] of Object.entries(attributes)) {
          node.setAttribute(name, value);
        }
        node.append(...children);
        return node;
      }

      function item(label, command, attributes = {}) {
        const node = element("menuitem", { label, ...attributes });
        node.addEventListener("command", command);
        return node;
      }

      const iconItem = (label, image, command) =>
        item(label, command, { class: "menuitem-iconic", image });

      function panelIcon(name) {
        const icon = panels.icons[panels.names.indexOf(name)];
        return iconURL(ICONS.includes(icon) ? icon : "tab");
      }

      const listen = (target, types, listener, options) => {
        for (const type of types) {
          target.addEventListener(type, listener, { signal, ...options });
        }
      };

      const newPanel = item("New Panel…", createPanel, { contexttype: "tabbar" });
      const newTabMenu = element("menupopup", {});
      const newTabItem = element("menu", { label: "New Tab in Panel" }, newTabMenu);
      const panelMenu = element("menupopup", { id: `${OWNER}-panel-menu` });
      const header = element("hbox", { id: HEADER });
      const commands = { toggleTree, indent, outdent,
        nextPanel: () => stepPanel(1),
        previousPanel: () => stepPanel(-1),
      };
      const keys = Object.entries(KEYS).map(([name, attributes]) => {
        const key = element("key", { id: `${OWNER}-${name}`, ...attributes });
        key.addEventListener("command", () => commands[name](gBrowser.selectedTab));
        return key;
      });
      const keyset = element("keyset", {}, ...keys);

      function showPanels() {
        header.hidden = visiblePanels.length < 2;
        while (header.childElementCount > visiblePanels.length) {
          header.lastChild.remove();
        }
        visiblePanels.forEach((name, index) => {
          let button = header.children[index];
          if (!button) {
            button = element("toolbarbutton", { crop: "end", context: panelMenu.id });
            header.append(button);
          }
          button.style.setProperty("--panel-icon", `url(${panelIcon(name)})`);
          button.setAttribute("label", name);
          button.setAttribute("tooltiptext", name);
          button.setAttribute("aria-pressed", name == panels.current);
        });
      }

      listen(header, ["command"], event => {
        if (event.target.label != panels.current) {
          switchPanel(event.target.label);
        }
      });
      listen(panelMenu, ["popupshowing"], event => {
        if (event.target != panelMenu) {
          return;
        }
        const name = panelMenu.triggerNode.closest("toolbarbutton").label;
        const index = panels.names.indexOf(name);
        const icons = ICONS.map(icon =>
          iconItem(icon[0].toUpperCase() + icon.slice(1), iconURL(icon), () => {
            panels.icons[index] = icon;
            savePanels();
            showPanels();
          })
        );
        panelMenu.replaceChildren(
          item("New Panel…", createPanel),
          item("Rename Panel…", () => renamePanel(name)),
          element("menu", { label: "Icon" }, element("menupopup", {}, ...icons)),
          element("menuseparator", {}),
          item("Remove Panel", () => replacePanel(name))
        );
      });
      let lastStep = 0;
      listen(header, ["wheel"], ({ deltaY, timeStamp }) => {
        // A touchpad sends many events for one gesture.
        if (deltaY && timeStamp - lastStep > 200) {
          lastStep = timeStamp;
          stepPanel(Math.sign(deltaY));
        }
      });

      const toolbarMenu = document.getElementById("toolbar-context-menu");
      listen(toolbarMenu, ["popupshowing"], event => {
        if (event.target != toolbarMenu) {
          return;
        }
        const empty = panels.names.filter(name => !visiblePanels.includes(name));
        newTabItem.hidden = !strip.contains(toolbarMenu.triggerNode) || !empty.length;
        newTabMenu.replaceChildren(
          ...empty.map(name => iconItem(name, panelIcon(name), () => switchPanel(name)))
        );
      });

      const tabMenu = document.getElementById("tabContextMenu");
      const moveMenu = document.getElementById("moveTabOptionsMenu");
      const moveItems = [];
      listen(tabMenu, ["popupshowing", "popuphidden"], event => {
        if (event.target != tabMenu) {
          return;
        }
        if (event.type == "popuphidden") {
          moveItems.splice(0).forEach(node => node.remove());
          return;
        }
        const { contextTab, contextTabs } = window.TabContextMenu;
        if (panels.names.length < 2 || contextTab.hidden) {
          return;
        }
        // Firefox disables Move Tab when all visible tabs are selected.
        moveMenu.parentElement.disabled = false;
        moveItems.push(element("menuseparator", {}));
        for (const name of panels.names) {
          if (name != panels.current) {
            moveItems.push(iconItem(name, panelIcon(name), () => moveToPanel(contextTabs, name)));
          }
        }
        moveMenu.append(...moveItems);
      });

      // The favicon of a parent tab is its tree control.
      const plain = event =>
        !event.ctrlKey && !event.shiftKey && !event.altKey && !event.metaKey;
      const pointerTypes = ["mousedown", "click", "contextmenu"];
      listen(strip, pointerTypes, event => {
        const tab = event.target.closest(".tabbrowser-tab");
        if (!outline.get(tab)?.descendants.length || !plain(event)) {
          return;
        }
        const onIcon =
          strip.hasAttribute("expanded") &&
          event.target.closest(".tab-icon-stack") &&
          !event.target.closest(".tab-icon-overlay");
        if (onIcon && event.type == "contextmenu") {
          selectTree(tab);
        } else if (onIcon && event.button == 0) {
          event.stopPropagation();
          if (event.type == "click") {
            toggleTree(tab);
          }
        } else if (
          event.type == "click" &&
          event.button == 1 &&
          event.target.closest(".tab-close-button")
        ) {
          event.stopPropagation();
          gBrowser.removeTabs(treeOf(outline.get(tab)).map(({ tab }) => tab));
        }
      }, { capture: true });

      // Firefox can start a drag on the text node inside the label.
      const dragTab = event => event.composedPath().find(node => node.localName == "tab");
      let dragged = null;
      let startX;
      let dragSelection = false;
      let marked = null;

      function clearDrop() {
        marked?.removeAttribute("tree-drop");
        marked?.style.removeProperty("--tree-drop-level");
        marked = null;
      }

      listen(strip, ["dragstart"], event => {
        const tab = dragTab(event);
        const node = outline.get(tab);
        if (tab?.pinned && plain(event) && !tab.multiselected) {
          dragged = tab;
        }
        if (!node || tab.multiselected) {
          return;
        }
        if (plain(event) && !treeOf(node).some(child => child.tab.splitview)) {
          dragged = tab;
          startX = event.clientX;
        }
        // Keep the native selection for drops in another window.
        if (node.descendants.length && !node.collapsed) {
          selectTree(tab);
          dragSelection = true;
        }
      }, { capture: true });

      // Finish Firefox's multiselection animation before it stacks the rows.
      listen(strip, ["dragstart"], () => {
        if (dragged && dragSelection) {
          strip.tabDragAndDrop.finishMoveTogetherSelectedTabs(dragged);
        }
      });

      function dropAt(event, source) {
        let target = outline.get(dragTab(event));
        let zone = "after";
        if (!target) {
          const last = outline.get(gBrowser.visibleTabs.at(-1));
          if (!last || event.clientY < last.tab.getBoundingClientRect().bottom) {
            return null;
          }
          target = last.ancestors[0] ?? last;
        } else {
          const { top, height } = target.tab.getBoundingClientRect();
          const y = (event.clientY - top) / height;
          zone = y < 0.25 ? "before" : y > 0.75 ? "after" : "inside";
          const dx = (startX - event.clientX) * (window.RTL_UI ? -1 : 1);
          if (target.level && dx >= INDENT && (source == target || zone != "inside")) {
            const level = Math.max(0, target.level - Math.floor(dx / INDENT));
            target = target.ancestors[level] ?? target;
            zone = "after";
          }
        }
        if (target.scope != source.scope || target.tab.splitview ||
            target == source || target.ancestors.includes(source)) {
          return null;
        }
        const anchor = zone == "after" ? target.descendants.at(-1) ?? target : target;
        const visible = anchor.ancestors.find(node => node.collapsed) ?? anchor;
        return { target, zone, anchor, marker: visible.tab };
      }

      // Letting a single dragover through starts Firefox's group and move animation.
      listen(strip, ["dragover", "drop"], event => {
        const source = outline.get(dragged);
        const button = event.composedPath().find(node => node.parentNode == header);
        if (!source && !(dragged?.pinned && button)) {
          clearDrop();
          return;
        }
        event.stopPropagation();
        event.preventDefault();
        const drop = button
          ? button.label != panels.current && { marker: button, zone: "inside" }
          : dropAt(event, source);
        if (!drop) {
          clearDrop();
          event.dataTransfer.dropEffect = "none";
          return;
        }

        event.dataTransfer.dropEffect = "move";
        if (event.type == "dragover") {
          if (marked != drop.marker) {
            clearDrop();
            marked = drop.marker;
          }
          if (drop.target) {
            marked.style.setProperty("--tree-drop-level", drop.target.level);
          }
          marked.setAttribute("tree-drop", drop.zone);
          return;
        }

        clearDrop();
        if (button) {
          moveToPanel([dragged], button.label);
          return;
        }
        const { target, zone, anchor } = drop;
        const tree = treeOf(source);
        if (!tree.includes(anchor)) {
          place(tree.map(node => node.tab), anchor.tab, zone == "before");
        }
        if (zone == "inside") {
          write(target.tab, "collapsed", "");
        }
        setLevel(tree, target.level + (zone == "inside" ? 1 : 0));
        schedule();
      }, { capture: true });
      listen(strip, ["dragleave"], event => {
        if (!strip.contains(event.relatedTarget)) {
          clearDrop();
        }
      });
      signal.addEventListener("abort", clearDrop);
      listen(strip, ["dragend"], () => {
        dragged = null;
        clearDrop();
        if (dragSelection) {
          dragSelection = false;
          gBrowser.clearMultiSelectedTabs();
        }
      });

      const tabTypes = [
        "TabOpen", "TabMove", "TabClose", "TabPinned", "TabUnpinned",
        "TabSelect", "SSTabRestoring",
      ];
      listen(strip, tabTypes, ({ type, target: tab, detail }) => {
        if (type == "TabSelect") {
          reveal(tab);
        }
        if (settling) {
          return;
        }
        switch (type) {
          case "TabOpen":
            opened.set(tab, Boolean(detail.adoptedTab));
            break;
          case "TabUnpinned":
            opened.set(tab, false);
            break;
          case "TabMove":
            moved.add(tab);
            break;
          case "TabClose":
            departed.set(tab, detail.adoptedBy);
            break;
          case "TabPinned":
            departed.set(tab, null);
            break;
          case "SSTabRestoring":
            opened.delete(tab);
            break;
        }
        schedule();
      });
      listen(window, ["SSWindowStateReady"], schedule);

      // A back/forward cache restore can replace the media controller without
      // firing TabRemotenessChange, which normally reconnects the speaker button.
      listen(gBrowser, ["XULFrameLoaderCreated"], ({ target }) => {
        gBrowser.getTabForBrowser(target)?.registerAudibleChangeHandler?.();
      });

      window.windowUtils.loadSheetUsingURIString(
        STYLE, window.windowUtils.AUTHOR_SHEET
      );
      strip.pinnedTabsContainer.before(header);
      document.getElementById("toolbar-context-openANewTab").after(newTabItem, newPanel);
      document.documentElement.append(keyset, panelMenu);
      settle();

      signal.addEventListener("abort", () => {
        [newPanel, newTabItem, header, panelMenu, keyset, ...moveItems].forEach(node => node.remove());
        window.windowUtils.removeSheetUsingURIString(
          STYLE, window.windowUtils.AUTHOR_SHEET
        );
        if (lastInPanel) {
          gBrowser.setSuccessor(lastInPanel, null);
        }
        for (const tab of gBrowser.tabs) {
          reveal(tab);
          tab.style.removeProperty("--tree-level");
          tab.style.removeProperty("--tree-size");
          tab.removeAttribute("aria-expanded");
        }
      });
    }

    function followOrientation() {
      if (isVertical() == Boolean(session)) {
        return;
      }
      if (session) {
        session.abort();
        session = null;
      } else {
        session = new window.AbortController();
        start(session.signal);
      }
    }

    new window.MutationObserver(followOrientation).observe(strip, {
      attributeFilter: ["orient"],
    });
    followOrientation();

    // A session saved in vertical mode can contain tabs that this file hid.
    const revealAll = () => session || gBrowser.tabs.forEach(reveal);
    window.addEventListener("SSWindowStateReady", revealAll);
    revealAll();
  }

  Services.obs.addObserver(window => {
    if (window.toolbar.visible) {
      attach(window);
    }
  }, "browser-delayed-startup-finished");
}
