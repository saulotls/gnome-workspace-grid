# Workspace Grid

A GNOME Shell extension (Ubuntu-friendly) that turns your workspaces into a
**configurable grid** (default 3 columns × 5 rows) and adds a central picker on
<kbd>Super</kbd>+<kbd>Tab</kbd>.

- **Grid picker** – a centered overlay showing every workspace, with the app icons of its windows.
- **Keyboard**: arrows, <kbd>Tab</kbd>/<kbd>Shift+Tab</kbd>, <kbd>Enter</kbd>/<kbd>Space</kbd> to go, <kbd>Esc</kbd> to close.
- **Mouse**: click a cell to go there; drag a window icon onto another cell to move that window.
- **Rename workspaces inline**: right-click a cell or press <kbd>F2</kbd>.
- **Directional shortcuts** to move between workspaces and to send the focused window along.
- **Directional transition**: each shortcut slides the screen towards its arrow (up, down, left or right), so you see which way you went.
- Optional: launcher search opens a *new window* for apps that are already running.

## Screenshots

**Grid picker** (<kbd>Super</kbd>+<kbd>Tab</kbd>): named columns, renamed workspaces,
window icons per cell and the current workspace highlighted.

![Grid picker showing 15 workspaces in a 3×5 grid](docs/screenshots/grid-picker.png)

**GNOME Overview** with the 15 workspaces managed by the extension.

![GNOME Overview with the workspace strip](docs/screenshots/overview.png)

**Demo**: <kbd>Ctrl</kbd>+<kbd>Alt</kbd>+arrows slide the screen up, down, left and right
([full video, 35 s](docs/screenshots/demo.mp4)).

![Demo of the directional workspace transition](docs/screenshots/demo.gif)

## Requirements

GNOME Shell 46–50 (Ubuntu 24.04+). Developed and tested on GNOME Shell 50; other
versions are untested, issues and PRs welcome.

## Install

```bash
git clone https://github.com/saulotls/gnome-workspace-grid.git
cd gnome-workspace-grid
./install.sh
```

Then restart the shell (log out/in on Wayland; <kbd>Alt+F2</kbd>, `r` on X11) and enable it:

```bash
gnome-extensions enable workspace-grid@gnome-workspace-grid
```

Uninstall: `./install.sh --uninstall`.

## Shortcuts (defaults)

| Action | Shortcut |
|---|---|
| Open grid picker | `Super+Tab` |
| Go left/right/up/down | `Ctrl+Alt+Arrows` |
| Move focused window and follow | `Ctrl+Shift+Alt+Arrows` |

Each go/move shortcut slides the screen towards its arrow (see the demo above); set `directional-animation` to `false` to keep GNOME's default animation.

Ubuntu already binds some of these keys, so free them first or the extension's
bindings may not fire:

```bash
gsettings set org.gnome.desktop.wm.keybindings switch-applications "['<Alt>Tab']"
gsettings set org.gnome.desktop.wm.keybindings switch-to-workspace-left  "[]"
gsettings set org.gnome.desktop.wm.keybindings switch-to-workspace-right "[]"
gsettings set org.gnome.desktop.wm.keybindings switch-to-workspace-up    "[]"
gsettings set org.gnome.desktop.wm.keybindings switch-to-workspace-down  "[]"
gsettings set org.gnome.desktop.wm.keybindings move-to-workspace-left  "[]"
gsettings set org.gnome.desktop.wm.keybindings move-to-workspace-right "[]"
gsettings set org.gnome.desktop.wm.keybindings move-to-workspace-up    "[]"
gsettings set org.gnome.desktop.wm.keybindings move-to-workspace-down  "[]"
```

(Use `gsettings reset ...` on those keys to restore the defaults.)

## Configuration

All options live in the extension's GSettings schema. Shortcuts are
configured with the schema's `show-grid`, `go-*` and `move-*` keys.

```bash
S="gsettings --schemadir ~/.local/share/gnome-shell/extensions/workspace-grid@gnome-workspace-grid/schemas"
eval $S set org.gnome.shell.extensions.workspace-grid columns 4
eval $S set org.gnome.shell.extensions.workspace-grid rows 3
eval $S set org.gnome.shell.extensions.workspace-grid column-names "\"['Work','Study','Fun','Misc']\""
eval $S set org.gnome.shell.extensions.workspace-grid new-window-from-search true
```

| Key | Default | Meaning |
|---|---|---|
| `columns` / `rows` | `3` / `5` | Grid size (1–10 each) |
| `column-names` | `[]` | Titles above the columns (empty → "Column N") |
| `manage-workspaces` | `true` | Sets static workspaces with `columns × rows` count while enabled |
| `new-window-from-search` | `false` | Launcher search opens a new window of running apps |
| `directional-animation` | `true` | Slide up/down/left/right with the go/move shortcuts (`false` = GNOME's default animation) |

Workspaces are numbered column by column: with 5 rows, workspace 1–5 is the
first column, 6–10 the second, and so on. Workspace names are stored in the
standard `org.gnome.desktop.wm.preferences workspace-names` key.

## License

MIT
