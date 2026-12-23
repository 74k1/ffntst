# Native Tree Style Tabs

Collapsible trees and per-panel pins for the native vertical tabs in Firefox
and LibreWolf. One file, no userscript loader. Tested on LibreWolf 162.

![Dragging Lobsters from Main to Unix preserves the nesting of suckless.org, Plan 9 and OpenBSD and shows the pins for Unix.](showcase.png)

## Install

Turn on vertical tabs to use the script. It leaves horizontal tabs unchanged.

The browser reads the file as part of its AutoConfig file. With Nix:

```nix
pkgs.librewolf.override (old: {
  extraAutoConfig = ''pref("general.config.sandbox_enabled", false);'';
  extraPrefsFiles = (old.extraPrefsFiles or [ ]) ++ [ "${./tree-tabs.js}" ];
  extraPrefs = ''lockPref("autoadmin.global_config_url", "");'';
})
```

Keep `old.extraPrefsFiles`: it contains the default configuration of LibreWolf.

The first preference turns off the AutoConfig sandbox. It does not change the
sandbox for web pages. AutoConfig code then has all the permissions of the
browser process. On LibreWolf, this includes `librewolf.overrides.cfg` in the
home directory, which other programs can write. The last preference stops
LibreWolf from using that file. If you use the file, move its contents into
`extraPrefs`.

Without Nix, append `tree-tabs.js` to the AutoConfig file in the program
directory, and set the sandbox preference in `defaults/pref/autoconfig.js`.

To configure, edit the constants at the top of `tree-tabs.js`.

## Trees

| Action                                    | Result                                 |
| ----------------------------------------- | -------------------------------------- |
| Open a link in a new tab                  | The new tab becomes the last child     |
| Click the favicon of a parent             | Collapse or expand the tree            |
| Right-click the favicon of a parent       | Select the tree and open the tab menu  |
| Middle-click the close button of a parent | Close the tree                         |
| Close a collapsed parent                  | Close the tree                         |
| Close an expanded parent                  | The children move up one level         |
| Drag a parent                             | The tree moves, also to another window |
| Ctrl+Alt+Left, Ctrl+Alt+Right             | Change the level of the tree           |
| Ctrl+Alt+Space                            | Collapse or expand the tree            |

Hover over a parent favicon to see the arrow. A collapsed parent keeps the arrow
and shows the number of tabs it hides.

Drop on the middle of a row to make the tree its first child. Drop on the top
or bottom quarter to place it before or after the entire tree at that level.
To move a child out, drag toward the start of its row, 12 pixels per level.
Drop below the last tab to move the tree to the root level.

A drop on a tab stays in the same panel and tab group. Firefox handles drops in
other windows, explicit multiselections, and drags started with a modifier key.

Ctrl+Shift+Page Down does not move an expanded parent. Collapse it first.

## Panels

To create a panel, right-click empty space in the tab strip and select
"New Panel…". Buttons appear above the pinned tabs when at least two panels
have tabs. Pinned tabs count. To switch panels, click a button, scroll on the
buttons, or press Ctrl+Alt+Page Up or Ctrl+Alt+Page Down.

When a panel loses its last tab, its button disappears and switching skips it.
To open a tab there, right-click empty space and select "New Tab in Panel".
Select the panel name. The button returns with its original icon and position.

Right-click a button to change its name or icon, or to add or remove a panel.
If you remove a panel, its tabs go to a neighboring visible panel.

Each panel has its own pinned tabs. The pinned area expands to fit all rows.

To move a tab, a tree, or a pin, drag it onto another panel's button. You can
also right-click the tab and select "Move Tab", then the panel name. This menu
includes empty panels. Pinned tabs stay pinned. If you move the selected tab,
the destination panel opens.

## Design

Each tab stores its level, panel, and collapsed state in SessionStore. The order
of the tab strip supplies the rest of the tree, so there are no tab identifiers
and no second tab list. After each change, one function (`settle`) corrects the
order and the levels. The file replaces no browser functions. It uses tab events
and the `gBrowser` functions that move, hide, and select tabs.

## Remove

Before you remove the file, change to horizontal tabs. This shows all tabs that
the file hid. Then remove the file and restart the browser. If you remove the
file first, hidden tabs stay hidden. "List all tabs" shows them.

## Test

Build the browser with `test.js` after `tree-tabs.js` in `extraPrefsFiles`. Then
run it with an empty profile. The preference `sidebar.verticalTabs` must be
true.

```sh
TREE_TABS_REPORT=/tmp/report xvfb-run librewolf --no-remote --profile "$(mktemp -d)"
```
