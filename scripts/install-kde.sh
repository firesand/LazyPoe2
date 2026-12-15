#!/usr/bin/env bash
# Build from the two lockfiles and install only for the current desktop user.
set -euo pipefail
cd -- "$(dirname -- "$0")/.."
for dependency in cargo npm pkg-config; do
  command -v "$dependency" >/dev/null || { echo "Missing $dependency" >&2; exit 1; }
done
for package in gtk+-3.0 webkit2gtk-4.1 gtk-layer-shell-0; do
  pkg-config --exists "$package" || { echo "Missing $package" >&2; exit 1; }
done
if ! pkg-config --atleast-version=0.6 gtk-layer-shell-0; then
  echo "GTK Layer Shell 0.6 or newer is required." >&2
  exit 1
fi
if ! pkg-config --exists ayatana-appindicator3-0.1 && ! pkg-config --exists appindicator3-0.1; then
  echo "Install a GTK3 AppIndicator provider for the tray." >&2
  exit 1
fi

npm ci --no-fund --no-audit --ignore-scripts
npm run build
(
  cd src-tauri
  cargo build --locked --profile linux --features tauri/custom-protocol --target-dir "$PWD/target"
)

id=io.github.firesand.LazyPoe2
data="${XDG_DATA_HOME:-$HOME/.local/share}"
bin="$HOME/.local/bin"
icon="$data/icons/hicolor/128x128/apps"
apps="$data/applications"
mkdir -p "$apps" "$bin" "$icon"
scratch=$(mktemp -d "$bin/.lazypoe2.XXXXXXXX")
trap 'rm -rf -- "$scratch"' EXIT
install -m 755 src-tauri/target/linux/lazy-poe2 "$scratch/lazypoe2"
install -m 644 src-tauri/icons/128x128.png "$icon/$id.png"
# Escape Desktop Entry Exec metacharacters in the absolute path.
path=$(printf '%s' "$bin/lazypoe2" | sed 's/\\/\\\\\\\\/g; s/[$"]/\\\\&/g; s/%/%%/g')
cat > "$scratch/$id.desktop" <<LAUNCHER
[Desktop Entry]
Type=Application
Name=LazyPoe2
GenericName=Path of Exile 2 gear and crafting overlay
Comment=Compare copied gear and check possible crafts on KDE Wayland
Exec=env GDK_BACKEND=wayland "$path"
Icon=$id
Categories=Game;
Keywords=PoE2;Proton;Crafting;Gear;Path of Exile;
Terminal=false
StartupNotify=false
Actions=Inspect;Demo;Hide;Quit;

[Desktop Action Inspect]
Name=Inspect copied item
Exec=env GDK_BACKEND=wayland "$path" --inspect

[Desktop Action Demo]
Name=Try sample sword
Exec=env GDK_BACKEND=wayland "$path" --demo

[Desktop Action Hide]
Name=Hide overlay
Exec=env GDK_BACKEND=wayland "$path" --hide

[Desktop Action Quit]
Name=Quit LazyPoe2
Exec=env GDK_BACKEND=wayland "$path" --quit
LAUNCHER
if command -v desktop-file-validate >/dev/null; then
  desktop-file-validate "$scratch/$id.desktop"
fi
mv -f "$scratch/lazypoe2" "$bin/lazypoe2"
install -m 644 "$scratch/$id.desktop" "$apps/$id.desktop"
if command -v update-desktop-database >/dev/null; then
  update-desktop-database "$apps"
fi
printf 'Installed LazyPoe2 at %s. Launch it from the KDE application menu.\n' "$bin/lazypoe2"
