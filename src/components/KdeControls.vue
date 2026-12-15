<script setup lang="ts">
import { onMounted, onUnmounted, ref, watch } from "vue";
import { invoke } from "@tauri-apps/api/core";
import { getSettings, saveSettings, type Settings } from "../settings";
import { layerStatus, type KdeSettings, type LayerStatus } from "../kde";

const props = defineProps<{ settings: Settings | null; options: boolean; currentItem?: object | null }>();
const status = ref<LayerStatus>();
const environment = ref<{ klipper: boolean; game: boolean }>();
const error = ref("");
const busy = ref(false);
const modes = [
  { id: "game", title: "While PoE is running" },
  { id: "manual", title: "Manual only" },
  { id: "always", title: "Whenever LazyPoe2 is open" },
] as const;
const hints = {
  game: "KDE checks new clipboard text for items while the game is running.",
  manual: "Copy an item, then use Inspect clipboard or the launcher shortcut.",
  always: "KDE checks new clipboard text for items even when the game is closed.",
};

async function action(task: () => Promise<unknown>) {
  if (busy.value) return;
  busy.value = true;
  error.value = "";
  try { await task(); }
  catch (e) { error.value = String(e); }
  finally { busy.value = false; }
}
function update(change: Partial<KdeSettings>) {
  return action(async () => {
    const current = await getSettings();
    if (!current.kde) throw new Error("Wayland settings unavailable");
    await saveSettings({ ...current, kde: { ...current.kde, ...change } });
  });
}
function setMode(e: Event) {
  const watch = (e.target as HTMLSelectElement).value as KdeSettings["watch"];
  update({ watch });
}
function setMonitor(e: Event) {
  const index = (e.target as HTMLSelectElement).value;
  update({ monitor: index === "" ? null : Number(index) });
}
async function refresh() {
  if (!("__TAURI_INTERNALS__" in window)) return;
  try {
    status.value = await layerStatus();
    environment.value = await invoke("clipboard_status");
  } catch (e) {
    error.value = String(e);
  }
}
watch(() => props.currentItem, refresh);
onMounted(() => {
  refresh();
  window.addEventListener("focus", refresh);
});
onUnmounted(() => window.removeEventListener("focus", refresh));
</script>

<template>
  <section class="desktop">
    <div class="line">
      <span class="os">KDE Wayland</span>
      <span v-if="status" class="state" :class="{ ok: status.available }">{{ status.available ? "Overlay ready" : "Dashboard only" }}</span>
      <span v-if="environment && settings?.kde?.watch === 'game'" class="state" :class="{ ok: environment.game }">
        {{ environment.game ? "PoE detected" : "Waiting for PoE" }}
      </span>
      <span class="spacer"></span>
      <button v-if="!options" :disabled="busy" @click="action(() => invoke('demo_item'))">Try sample sword</button>
      <button v-if="!options" class="primary" :disabled="busy" @click="action(() => invoke('inspect_clipboard'))">Inspect clipboard</button>
    </div>
    <p v-if="!options" class="instruction">Hover an item in Path of Exile 2 and press <kbd>Ctrl</kbd> + <kbd>Alt</kbd> + <kbd>C</kbd>.</p>
    <template v-if="props.settings?.kde">
      <div class="line">
        <label>Show copied items
          <select :value="settings?.kde?.watch" :disabled="busy" @change="setMode">
            <option v-for="mode in modes" :key="mode.id" :value="mode.id">{{ mode.title }}</option>
          </select>
        </label>
        <template v-if="options">
          <label>Display
            <select :value="settings?.kde?.monitor ?? ''" :disabled="busy" @change="setMonitor">
              <option value="">Active display</option>
              <option v-for="(name, i) in status?.monitors" :key="i" :value="i">{{ i + 1 }} · {{ name }}</option>
            </select>
          </label>
          <label>Edge
            <select :value="settings?.kde?.rightSide ? 'right' : 'left'" :disabled="busy"
              @change="update({ rightSide: ($event.target as HTMLSelectElement).value === 'right' })">
              <option value="left">Left</option><option value="right">Right</option>
            </select>
          </label>
        </template>
      </div>
      <p class="hint">{{ hints[props.settings.kde.watch] }} Other text is discarded.</p>
      <p v-if="options" class="hint">Changes to the display or edge apply to the next item. Unpinned items close after 18 seconds away from the panel.</p>
    </template>
    <p v-if="status && !status.available" class="notice">The compositor could not open a Wayland layer. You can still check items here.</p>
    <p v-if="environment && !environment.klipper" class="notice">KDE Clipboard is unavailable. Enable the Clipboard widget in Plasma or paste your item below.</p>
    <p v-if="error" class="notice" role="alert">{{ error }}</p>
  </section>
</template>

<style scoped>
.desktop { padding: 1rem; border: 1px solid #51412c; border-radius: 7px; margin-bottom: 1rem; background: linear-gradient(110deg,#231f17,#171512); }
.line { display:flex; align-items:center; gap: .5rem; flex-wrap: wrap; }
.os { font-size:1.03em; font-weight:bold; color:#ecd6a6; }
.state { color:#f1b37d; font-size: .87em; }
.state::before { content:""; display:inline-block; width:.46em; height:.46em; background:currentColor; margin-right:.34rem; border-radius:50%; vertical-align:.08em; }
.ok { color:#7cd8b3; }
.instruction { margin:.9rem 0; line-height:1.7; }
.spacer { flex:1; }
label { display:flex; align-items:center; gap:.5rem; font-size:.9em; }
button, select, kbd { font:inherit; color:#e8ddc4; background:#221e18; border:1px solid #5a503e; border-radius:4px; padding:.34em .6em; }
button, select { cursor:pointer; font-size:.91rem; }
select { color-scheme: dark; }
kbd { font-size:.9em; padding:.14em .38em; box-shadow: 0 1px #66553a; }
button:hover,select:hover { border-color:#b2935c; }
button.primary { color:#e1fff0; background:#164834; border-color:#3a936c; }
button.primary:hover { background:#205c46; }
.hint, .notice { margin:.5rem 0 0; font-size:.86em; color:#bbaf96; line-height:1.5; }
.notice { color:#f2ad82; }
</style>
