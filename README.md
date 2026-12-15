# LazyPoe2 for KDE Wayland

A native Linux edition of [andyanthoine’s LazyPoe2](https://github.com/andyanthoine/LazyPoe2) for Path of Exile 2 running through Proton. It retains the original crafting browser and adds local gear comparisons for a physical sword build. Based on upstream 0.3.3. Distributed under the [GNU GPL v3](LICENSE).

**Hover an item in the game and press Ctrl+Alt+C.** PoE2 copies the advanced item text. LazyPoe2 compares it with your saved equipment and shows a panel over the game. No modification of Steam, the game directory or the Wine prefix is needed.

## Install on Plasma 6

Build with a current Rust toolchain supporting edition 2024, a C/C++ compiler, Node.js 22.12+ or newer, npm, pkg-config and the development files for GTK 3, WebKitGTK 4.1, GTK Layer Shell and AppIndicator. Enable KDE’s Clipboard widget (Klipper).

On Gentoo the relevant library packages include `x11-libs/gtk+:3`, `net-libs/webkit-gtk` providing `webkit2gtk-4.1`, `gui-libs/gtk-layer-shell` and `dev-libs/libayatana-appindicator`. The installer checks the library interfaces before building.

```sh
git clone -b linux-wayland https://github.com/firesand/LazyPoe2.git
cd LazyPoe2
./scripts/install-kde.sh
```

Start **LazyPoe2** from the KDE application launcher. The installer writes the native executable to `~/.local/bin/lazypoe2` and installs a menu entry and icon under the user's XDG data directory. Closing the dashboard leaves it in the system tray. Quit from the tray before updating with the same script. Login autostart is optional in Options.

The [original Windows instructions](README.windows.md) cover the upstream release. The Windows binary updater is inactive on Linux.

## Set up gear comparisons

1. Open **Edit totals**. Enter your level and character sheet totals with each set active. Use uncapped resistances where available. Leave missing values blank. The minimums protect attributes used by your skills and supports, and Spirit used by persistent buffs.
2. Copy each equipped item. Choose the correct hand or ring, then **Save as equipped** and **Confirm save**. The first entry for a slot records an already worn item and preserves the existing totals.
3. Inspect a new item. Set I uses a two-handed sword. Set II compares a one-handed sword with either hand separately. Armour, jewellery and other shared slots affect both sets.
4. Check the average physical hit and physical DPS, losses in attributes or resistances, and equipment, level and Spirit warnings. **All changes & rolls** expands compact results. A blocked item can be inspected but cannot replace a saved slot.
5. If you change gear in PoE2, save that item in the corresponding slot. Check the estimated totals after swaps and update them as you level. The app never equips items or spends currency.

**Crafting advice** uses the base type, rarity, item level, open affixes, existing modifiers, build priorities and the comparison. The suggested orb adds a random modifier. Estimates cover any eligible tier of each displayed family. Some sword weights are borrowed from other bases and missing weights can bias the result. Turn off experimental chances in Options to hide percentages.

These comparisons model tracked flat stats and the individual weapon's displayed damage. They cannot predict complete skill or bleed DPS, unique interactions, passive multipliers or the value of a trade. Character data is a local snapshot. The copy parser supports English and French items. The new Linux and gear panels are in English.

## Desktop controls

| Action | Effect |
| --- | --- |
| Ctrl+Alt+C in PoE2 | Advanced copy with affix information for crafting |
| Ctrl+C in PoE2 | Simple copy with fewer details |
| Currency | Show selectable crafting currencies and their effects |
| Pin / × | Keep the overlay visible or dismiss it. Otherwise it closes after 18 seconds away from the panel. |
| Dashboard | Open the full comparison and editable profile |
| Options | Choose a monitor and left or right edge, opacity, text size, price settings and automatic checks |

The panel uses the [Wayland overlay layer](https://wmww.github.io/gtk-layer-shell/) with keyboard interaction disabled. The game keeps keyboard input. The mouse can interact with the panel. Use the dashboard to type.

KDE launcher actions are also available from the command line. You can assign one to a KDE shortcut in System Settings.

```sh
~/.local/bin/lazypoe2 --demo      # Try a sample sword
~/.local/bin/lazypoe2 --inspect   # Read the current copied item once
~/.local/bin/lazypoe2 --hide      # Dismiss the overlay
~/.local/bin/lazypoe2 --tray      # Start in the tray
~/.local/bin/lazypoe2 --quit      # Exit
```

## Privacy and troubleshooting

- The default mode listens for Klipper change signals and checks Linux process names for a running Path of Exile client. While a matching process runs, the app reads the current clipboard text on changes, including copies from other programs. It discards text that fails the item check. No clipboard history is requested. The app sends no keyboard or mouse events to the game.
- **Manual only** turns off automatic reads. Use **Inspect clipboard** or paste in the dashboard. Use **Whenever LazyPoe2 is open** if a custom Proton launcher changes the process name. This mode checks all new clipboard text while the app runs.
- If copying the same item twice produces no new notification, use **Inspect clipboard**. If Klipper is disabled, use the manual paste field. Without layer-shell support the dashboard still works.
- The profile and previous save are `gear.json` and `gear.backup.json` under `~/.config/io.github.firesand.LazyPoe2/` by default. The profile contains selected gear stats. Clipboard text and profiles stay local. Public data requests go to the upstream GitHub repository for mod data and to poe.ninja for enabled price lookups.
- The application log is normally `~/.local/share/io.github.firesand.LazyPoe2/logs/lazypoe2.log`. If diagnostics are needed, review them before sharing.

## Verification

```sh
npm test
npm run build
cd src-tauri
cargo fmt --all --check
cargo clippy --locked --all-targets --features tauri/custom-protocol -- -D warnings
cargo test --locked --features tauri/custom-protocol
```

The extra live price test uses `cargo test --locked --features tauri/custom-protocol -- --ignored`. For an integration check, open the sample sword, dismiss the panel, and copy a different item through Proton. Confirm that the toolbar returns, the new item replaces the previous one and typing still goes to the foreground application.
