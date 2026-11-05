#!/usr/bin/env bash
# Install (or uninstall with --uninstall) the extension for the current user.
set -euo pipefail

UUID="workspace-grid@gnome-workspace-grid"
SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/src"
DEST="${XDG_DATA_HOME:-$HOME/.local/share}/gnome-shell/extensions/$UUID"

if [[ "${1:-}" == "--uninstall" ]]; then
    gnome-extensions disable "$UUID" 2>/dev/null || true
    rm -rf "$DEST"
    echo "Removed $DEST"
    exit 0
fi

command -v glib-compile-schemas >/dev/null || {
    echo "glib-compile-schemas not found (Ubuntu: sudo apt install libglib2.0-bin)" >&2
    exit 1
}

mkdir -p "$DEST"
cp -r "$SRC"/. "$DEST"/
glib-compile-schemas "$DEST/schemas"

echo "Installed to $DEST"
echo "Log out and back in (Wayland) or press Alt+F2, type 'r', Enter (X11),"
echo "then run: gnome-extensions enable $UUID"
