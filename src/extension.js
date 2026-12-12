import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';
import St from 'gi://St';

import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {AppIcon, AppSearchProvider} from 'resource:///org/gnome/shell/ui/appDisplay.js';
import * as DND from 'resource:///org/gnome/shell/ui/dnd.js';

const MAX_ICONS = 5;

// Grid geometry, loaded from GSettings in enable().
let COLS = 3;
let ROWS = 5;
let COLUMN_NAMES = [];

const colOf = i => Math.floor(i / ROWS);
const rowOf = i => i % ROWS;
const indexOf = (c, r) => c * ROWS + r;

// Central grid picker.
class GridOverlay {
    constructor(onPick, onClosed) {
        this._onPick = onPick;
        this._onClosed = onClosed;
        this._cells = [];
        this._grab = null;
        this._bg = null;
        this._editing = null;
        this._nameLabels = [];
        this._wmSettings = new Gio.Settings({schema_id: 'org.gnome.desktop.wm.preferences'});
    }

    _getName(i) {
        return this._wmSettings.get_strv('workspace-names')[i] ?? '';
    }

    _setName(i, name) {
        const names = this._wmSettings.get_strv('workspace-names');
        while (names.length < COLS * ROWS)
            names.push('');
        names[i] = name;
        this._wmSettings.set_strv('workspace-names', names);
    }

    _rename(i) {
        if (this._editing) {
            if (this._editing.i === i)
                return;
            this._endEdit(true); // commit the current edit and move on to the other cell
        }
        this._sel = i;
        this._updateSelection();
        this._startEdit(i);
    }

    _startEdit(i) {
        if (this._editing || !this._bg)
            return;
        const label = this._nameLabels[i];
        const parent = label.get_parent();
        const entry = new St.Entry({
            style_class: 'wsgrid-entry',
            text: this._getName(i),
            hint_text: 'Name',
            x_expand: true,
            can_focus: true,
        });
        parent.insert_child_above(entry, label);
        label.hide();
        this._editing = {i, entry, label};
        entry.clutter_text.connect('activate', () => this._endEdit(true));
        // Arrow keys while editing: commit and move through the grid (no Esc needed)
        entry.clutter_text.connect('key-press-event', (_a, event) => {
            const dirs = {
                [Clutter.KEY_Left]: [-1, 0], [Clutter.KEY_Right]: [1, 0],
                [Clutter.KEY_Up]: [0, -1], [Clutter.KEY_Down]: [0, 1],
            };
            const d = dirs[event.get_key_symbol()];
            if (!d)
                return Clutter.EVENT_PROPAGATE;
            this._endEdit(true);
            this._step(d[0], d[1]);
            return Clutter.EVENT_STOP;
        });
        entry.grab_key_focus();
        entry.clutter_text.set_selection(0, -1);
    }

    _endEdit(commit) {
        const ed = this._editing;
        if (!ed)
            return;
        this._editing = null;
        if (commit) {
            const name = ed.entry.get_text().trim();
            this._setName(ed.i, name);
            ed.label.text = name;
        }
        ed.entry.destroy();
        ed.label.show();
        this._bg?.grab_key_focus();
    }

    open() {
        const wm = global.workspace_manager;
        this._current = wm.get_active_workspace_index();
        this._sel = this._current;

        const mon = Main.layoutManager.primaryMonitor;
        this._bg = new St.Widget({
            style_class: 'wsgrid-bg',
            reactive: true,
            can_focus: true,
            layout_manager: new Clutter.BinLayout(),
            x: mon.x, y: mon.y, width: mon.width, height: mon.height,
            opacity: 0,
        });

        const panel = new St.BoxLayout({
            style_class: 'wsgrid-panel',
            reactive: true,
            x_align: Clutter.ActorAlign.CENTER,
            y_align: Clutter.ActorAlign.CENTER,
            x_expand: true,
            y_expand: true,
        });

        for (let c = 0; c < COLS; c++) {
            const col = new St.BoxLayout({
                style_class: 'wsgrid-col',
                orientation: Clutter.Orientation.VERTICAL,
            });
            col.add_child(new St.Label({
                text: COLUMN_NAMES[c] || `Column ${c + 1}`,
                style_class: 'wsgrid-colname',
                x_align: Clutter.ActorAlign.CENTER,
            }));
            for (let r = 0; r < ROWS; r++)
                col.add_child(this._buildCell(indexOf(c, r)));
            panel.add_child(col);
        }
        this._bg.add_child(panel);

        this._bg.connect('button-press-event', (_a, event) => {
            if (event.get_source() === this._bg) {
                this.close();
                return Clutter.EVENT_STOP;
            }
            return Clutter.EVENT_PROPAGATE;
        });
        this._bg.connect('key-press-event', (_a, event) => this._onKey(event));

        Main.uiGroup.add_child(this._bg);
        this._grab = Main.pushModal(this._bg, {actionMode: Shell.ActionMode.POPUP});
        if (!this._grab) {
            this._bg.destroy();
            this._bg = null;
            return false;
        }
        this._bg.grab_key_focus();
        this._updateSelection();
        this._bg.ease({
            opacity: 255,
            duration: 120,
            mode: Clutter.AnimationMode.EASE_OUT_QUAD,
        });
        return true;
    }

    _buildCell(i) {
        const wm = global.workspace_manager;
        const ws = wm.get_workspace_by_index(i);

        const btn = new St.Button({
            style_class: 'wsgrid-cell',
            reactive: true,
            track_hover: true,
            x_expand: true,
            button_mask: St.ButtonMask.ONE | St.ButtonMask.THREE,
        });
        if (i === this._current)
            btn.add_style_class_name('current');

        const box = new St.BoxLayout({
            orientation: Clutter.Orientation.VERTICAL,
            x_expand: true,
            y_expand: true,
        });
        const top = new St.BoxLayout({x_expand: true});
        top.add_child(new St.Label({text: String(i + 1), style_class: 'wsgrid-num'}));
        const nameLabel = new St.Label({
            text: this._getName(i),
            style_class: 'wsgrid-name',
            x_expand: true,
        });
        this._nameLabels[i] = nameLabel;
        top.add_child(nameLabel);

        const wins = (ws ? ws.list_windows() : []).filter(w =>
            !w.is_skip_taskbar() &&
            !w.is_on_all_workspaces() &&
            w.get_window_type() === Meta.WindowType.NORMAL);
        if (wins.length > 0)
            top.add_child(new St.Label({text: String(wins.length), style_class: 'wsgrid-count'}));
        box.add_child(top);

        const icons = new St.BoxLayout({style_class: 'wsgrid-icons'});
        const tracker = Shell.WindowTracker.get_default();
        for (const w of wins) {
            if (icons.get_n_children() >= MAX_ICONS)
                break;
            const app = tracker.get_window_app(w);
            if (!app)
                continue;
            icons.add_child(this._buildWindowIcon(w, app));
        }
        box.add_child(icons);

        btn.set_child(box);
        btn.connect('clicked', (_b, button) => {
            if (button === Clutter.BUTTON_SECONDARY)
                this._rename(i);
            else
                this._pick(i);
        });
        btn.connect('button-release-event', (_a, event) => {
            if (this._editing?.i === i)
                return Clutter.EVENT_PROPAGATE;
            if (event.get_button() === Clutter.BUTTON_SECONDARY) {
                this._rename(i);
                return Clutter.EVENT_STOP;
            }
            if (event.get_button() !== Clutter.BUTTON_PRIMARY)
                return Clutter.EVENT_PROPAGATE;
            this._pick(i);
            return Clutter.EVENT_STOP;
        });
        btn.connect('notify::hover', () => {
            if (btn.hover) {
                this._sel = i;
                this._updateSelection();
            }
        });
        // Drop target: a dragged window moves to this workspace
        btn._delegate = {
            handleDragOver: source => source._wsgridWindow
                ? DND.DragMotionResult.MOVE_DROP : DND.DragMotionResult.NO_DROP,
            acceptDrop: source => {
                const win = source._wsgridWindow;
                if (!win)
                    return false;
                this._moveWindow(win, i);
                return true;
            },
        };
        this._cells[i] = btn;
        return btn;
    }

    // Draggable icon: one per window
    _buildWindowIcon(win, app) {
        const actor = new St.Bin({reactive: true, child: app.create_icon_texture(28)});
        actor._wsgridWindow = win;
        actor._delegate = actor;
        actor.getDragActor = () => app.create_icon_texture(48);
        actor.getDragActorSource = () => actor;
        const drag = DND.makeDraggable(actor);
        drag.connect('drag-end', () => this._rebuildLater());
        return actor;
    }

    _moveWindow(win, i) {
        const ws = global.workspace_manager.get_workspace_by_index(i);
        if (ws && win)
            win.change_workspace(ws);
    }

    _rebuildLater() {
        if (!this._bg || this._rebuilding)
            return;
        this._rebuilding = true;
        GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
            this._rebuilding = false;
            if (this._bg) {
                const sel = this._sel;
                this.close();
                if (this.open())
                    this._sel = sel, this._updateSelection();
            }
            return GLib.SOURCE_REMOVE;
        });
    }

    _updateSelection() {
        this._cells.forEach((btn, i) => {
            if (i === this._sel)
                btn.add_style_class_name('selected');
            else
                btn.remove_style_class_name('selected');
        });
    }

    _step(dc, dr) {
        const c = colOf(this._sel) + dc;
        const r = rowOf(this._sel) + dr;
        if (c < 0 || c >= COLS || r < 0 || r >= ROWS)
            return; // stop at the edges
        this._sel = indexOf(c, r);
        this._updateSelection();
    }

    _onKey(event) {
        if (this._editing) {
            if (event.get_key_symbol() === Clutter.KEY_Escape) {
                this._endEdit(false);
                return Clutter.EVENT_STOP;
            }
            return Clutter.EVENT_PROPAGATE; // o campo trata o resto
        }
        switch (event.get_key_symbol()) {
        case Clutter.KEY_Left: this._step(-1, 0); break;
        case Clutter.KEY_Right: this._step(1, 0); break;
        case Clutter.KEY_Up: this._step(0, -1); break;
        case Clutter.KEY_Down: this._step(0, 1); break;
        case Clutter.KEY_Tab:
            this._sel = (this._sel + 1) % (COLS * ROWS);
            this._updateSelection();
            break;
        case Clutter.KEY_ISO_Left_Tab:
            this._sel = (this._sel + COLS * ROWS - 1) % (COLS * ROWS);
            this._updateSelection();
            break;
        case Clutter.KEY_Return:
        case Clutter.KEY_KP_Enter:
        case Clutter.KEY_space:
            this._pick(this._sel);
            break;
        case Clutter.KEY_F2:
            this._startEdit(this._sel);
            break;
        case Clutter.KEY_Escape:
            this.close();
            break;
        default:
            return Clutter.EVENT_PROPAGATE;
        }
        return Clutter.EVENT_STOP;
    }

    _pick(i) {
        if (!this._bg)
            return;
        if (this._editing) {
            if (this._editing.i === i)
                return; // click inside the field being edited
            this._endEdit(true);
        }
        this.close();
        this._onPick(i);
    }

    close() {
        if (!this._bg)
            return;
        const bg = this._bg;
        this._bg = null;
        if (this._grab) {
            Main.popModal(this._grab);
            this._grab = null;
        }
        bg.destroy();
        this._cells = [];
        this._nameLabels = [];
        this._editing = null;
        this._onClosed();
    }

    get isOpen() {
        return this._bg !== null;
    }
}

export default class WorkspaceGridExtension extends Extension {
    enable() {
        this._settings = this.getSettings();
        this._overlay = null;
        this._bound = [];
        this._pendingDir = null;
        this._pendingTimeout = 0;
        this._layoutRestore = null;

        this._loadGeometry();
        this._applyWorkspaces();
        this._settingsIds = [
            this._settings.connect('changed::columns', () => this._onGeometryChanged()),
            this._settings.connect('changed::rows', () => this._onGeometryChanged()),
            this._settings.connect('changed::column-names', () => this._loadGeometry()),
            this._settings.connect('changed::new-window-from-search', () => this._syncSearchPatch()),
            this._settings.connect('changed::directional-animation', () => this._syncAnimationPatch()),
        ];

        const bind = (name, handler) => {
            Main.wm.addKeybinding(name, this._settings,
                Meta.KeyBindingFlags.IGNORE_AUTOREPEAT,
                Shell.ActionMode.NORMAL, handler);
            this._bound.push(name);
        };

        this._syncSearchPatch();
        this._syncAnimationPatch();

        bind('show-grid', () => this._toggleOverlay());
        bind('go-left', () => this._go(-1, 0));
        bind('go-right', () => this._go(1, 0));
        bind('go-up', () => this._go(0, -1));
        bind('go-down', () => this._go(0, 1));
        bind('move-left', () => this._move(-1, 0));
        bind('move-right', () => this._move(1, 0));
        bind('move-up', () => this._move(0, -1));
        bind('move-down', () => this._move(0, 1));
    }

    _loadGeometry() {
        COLS = this._settings.get_uint('columns');
        ROWS = this._settings.get_uint('rows');
        COLUMN_NAMES = this._settings.get_strv('column-names');
    }

    // Static workspaces are required for a predictable grid.
    _applyWorkspaces() {
        if (!this._settings.get_boolean('manage-workspaces'))
            return;
        new Gio.Settings({schema_id: 'org.gnome.mutter'}).set_boolean('dynamic-workspaces', false);
        new Gio.Settings({schema_id: 'org.gnome.desktop.wm.preferences'})
            .set_int('num-workspaces', COLS * ROWS);
    }

    _onGeometryChanged() {
        this._overlay?.close();
        this._loadGeometry();
        this._applyWorkspaces();
    }

    _syncSearchPatch() {
        if (this._settings.get_boolean('new-window-from-search')) {
            if (!this._origCreate)
                this._patchSearchLaunch();
        } else {
            this._unpatchSearchLaunch();
        }
    }

    // Optional: launcher search opens a new window for already-running apps instead of focusing the existing one
    _patchSearchLaunch() {
        const origCreate = AppSearchProvider.prototype.createResultObject;
        const origActivate = AppIcon.prototype.activate;
        this._origCreate = origCreate;
        this._origActivate = origActivate;

        AppSearchProvider.prototype.createResultObject = function (meta) {
            const res = origCreate.call(this, meta);
            if (res instanceof AppIcon)
                res._wsgridSearch = true;
            return res;
        };
        AppIcon.prototype.activate = function (button) {
            if (this._wsgridSearch &&
                this.app.state === Shell.AppState.RUNNING &&
                this.app.can_open_new_window()) {
                this.app.open_new_window(-1);
                Main.overview.hide();
                return;
            }
            origActivate.call(this, button);
        };
    }

    _unpatchSearchLaunch() {
        if (this._origCreate)
            AppSearchProvider.prototype.createResultObject = this._origCreate;
        if (this._origActivate)
            AppIcon.prototype.activate = this._origActivate;
        this._origCreate = this._origActivate = null;
    }

    _syncAnimationPatch() {
        if (this._settings.get_boolean('directional-animation'))
            this._patchAnimation();
        else
            this._unpatchAnimation();
    }

    // Directional workspace transition.
    //
    // GNOME animates a workspace switch along one global axis (horizontal by
    // default) and only knows the neighbours in that strip, so Ctrl+Alt+Up/Down
    // would slide sideways. For switches started by our shortcuts we run the
    // shell's own animation with the axis and direction of the key that was
    // pressed: the view travels in the direction of the arrow, so the new
    // workspace slides in from that side. Everything else (swipes, picker,
    // other extensions) keeps the stock behaviour.
    _patchAnimation() {
        const ctrl = Main.wm._workspaceAnimation;
        if (!ctrl || this._animPatched || typeof ctrl.animateSwitch !== 'function')
            return;
        const orig = ctrl.animateSwitch;
        const ext = this;
        ctrl.animateSwitch = function (from, to, direction, onComplete) {
            const dir = ext._takePendingDir();
            if (!dir)
                return orig.call(this, from, to, direction, onComplete);
            const motion = ext._motionFor(dir);
            if (ext._layoutRestore) // another animation is still running: keep its axis
                return orig.call(this, from, to, motion, onComplete);
            const restore = ext._setAnimationAxis(dir.dr !== 0);
            return orig.call(this, from, to, motion, () => {
                restore();
                onComplete();
            });
        };
        this._animCtrl = ctrl;
        this._animPatched = true;
    }

    _unpatchAnimation() {
        this._layoutRestore?.();
        if (this._animPatched)
            delete this._animCtrl.animateSwitch; // fall back to the prototype method
        this._animCtrl = null;
        this._animPatched = false;
        this._pendingDir = null;
        if (this._pendingTimeout) {
            GLib.source_remove(this._pendingTimeout);
            this._pendingTimeout = 0;
        }
    }

    _motionFor({dc, dr}) {
        if (dr < 0)
            return Meta.MotionDirection.UP;
        if (dr > 0)
            return Meta.MotionDirection.DOWN;
        return dc < 0 ? Meta.MotionDirection.LEFT : Meta.MotionDirection.RIGHT;
    }

    // The shell slides vertically exactly when layout_rows === -1. Flip the
    // layout for the duration of the animation and put it back afterwards.
    _setAnimationAxis(vertical) {
        const wm = global.workspace_manager;
        const rows = wm.layout_rows;
        const cols = wm.layout_columns;
        const apply = (r, c) =>
            wm.override_workspace_layout(Meta.DisplayCorner.TOPLEFT, false, r, c);
        if ((rows === -1) === vertical)
            return () => {};
        apply(vertical ? -1 : 1, vertical ? 1 : -1);

        let timeoutId = 0;
        const restore = () => {
            if (this._layoutRestore !== restore)
                return;
            this._layoutRestore = null;
            if (timeoutId)
                GLib.source_remove(timeoutId);
            apply(rows, cols);
        };
        this._layoutRestore = restore;
        // Safety net in case the shell ends the animation without calling back
        timeoutId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 1000, () => {
            timeoutId = 0;
            restore();
            return GLib.SOURCE_REMOVE;
        });
        return restore;
    }

    // Remember the direction of the shortcut that is about to switch workspace
    _expectSwitch(dc, dr) {
        this._pendingDir = {dc, dr};
        if (this._pendingTimeout)
            GLib.source_remove(this._pendingTimeout);
        this._pendingTimeout = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 150, () => {
            this._pendingTimeout = 0;
            this._pendingDir = null;
            return GLib.SOURCE_REMOVE;
        });
    }

    _takePendingDir() {
        const dir = this._pendingDir;
        this._pendingDir = null;
        return dir;
    }

    disable() {
        for (const id of this._settingsIds ?? [])
            this._settings.disconnect(id);
        this._settingsIds = [];
        this._unpatchSearchLaunch();
        this._unpatchAnimation();
        for (const name of this._bound ?? [])
            Main.wm.removeKeybinding(name);
        this._bound = [];
        this._overlay?.close();
        this._overlay = null;
        this._settings = null;
    }

    _target(dc, dr) {
        const cur = global.workspace_manager.get_active_workspace_index();
        const c = colOf(cur) + dc;
        const r = rowOf(cur) + dr;
        if (c < 0 || c >= COLS || r < 0 || r >= ROWS)
            return -1; // edge: do nothing
        const idx = indexOf(c, r);
        return idx < global.workspace_manager.get_n_workspaces() ? idx : -1;
    }

    _activate(idx) {
        const ws = global.workspace_manager.get_workspace_by_index(idx);
        if (ws)
            ws.activate(global.get_current_time());
    }

    _go(dc, dr) {
        const idx = this._target(dc, dr);
        if (idx < 0)
            return;
        this._expectSwitch(dc, dr);
        this._activate(idx);
    }

    _move(dc, dr) {
        const idx = this._target(dc, dr);
        const win = global.display.focus_window;
        if (idx < 0 || !win || win.is_on_all_workspaces() ||
            win.get_window_type() !== Meta.WindowType.NORMAL)
            return;
        const ws = global.workspace_manager.get_workspace_by_index(idx);
        if (!ws)
            return;
        this._expectSwitch(dc, dr);
        // Same path as the stock "move window to workspace" shortcuts: the
        // window stays put while the workspaces slide behind it.
        Main.wm.actionMoveWindow(win, ws);
    }

    _toggleOverlay() {
        if (this._overlay?.isOpen) {
            this._overlay.close();
            return;
        }
        this._overlay = new GridOverlay(i => this._activate(i), () => {});
        this._overlay.open();
    }
}
