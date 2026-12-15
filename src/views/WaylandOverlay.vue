<script setup lang="ts">
import { nextTick, onMounted, onUnmounted, ref, shallowRef } from "vue";
import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import GearAdvisor from "../components/GearAdvisor.vue";
import ItemView from "../components/ItemView.vue";
import { readItem } from "../mod-data";
import { refreshPrices } from "../prices";
import { applyLanguage } from "../i18n";
import { applyTextColors, getSettings, type Settings } from "../settings";
import type { ParsedItem } from "../item/parser";
import type { ItemCopyEvent } from "../events";

const settings = shallowRef<Settings>();
const item = shallowRef<ParsedItem | null>(null);
const failure = ref("");
const pinned = ref(false);
const currencies = ref(false);
const scroll = ref<HTMLElement>();
const dispose: UnlistenFn[] = [];
let timer: number | undefined;
let hovering = false;
const visible = ref(false);

function configure(s: Settings) {
  settings.value = s;
  applyLanguage(s.language);
  applyTextColors(s.textColors);
}
function hide() {
  return invoke("hide_overlay");
}
function countdown() {
  window.clearTimeout(timer);
  if (visible.value && !pinned.value && !hovering) timer = window.setTimeout(hide, 18000);
}
function hover(inside: boolean) {
  hovering = inside;
  countdown();
}
function pin() {
  pinned.value = !pinned.value;
  countdown();
}
async function present(payload: ItemCopyEvent) {
  item.value = payload.status === "copied" ? readItem(payload.text) : null;
  failure.value = payload.status === "failed" ? payload.error : (item.value ? "" : "Could not parse this item.");
  if (settings.value) refreshPrices(settings.value.prices);
  await nextTick();
  if (scroll.value) scroll.value.scrollTop = 0;
  try {
    await invoke("show_overlay");
    // WebKitGTK only repaints changed regions after a hidden layer remaps.
    // Recreate the whole panel, including the toolbar, on every new mapping.
    visible.value = true;
    countdown();
  } catch {
    // No layer-shell support. The dashboard still offers the complete item view.
    await invoke("show_dashboard");
  }
}

onMounted(async () => {
  document.documentElement.classList.add("wayland-panel");
  configure(await getSettings());
  dispose.push(await listen<Settings>("settings-changed", ({ payload }) => configure(payload)));
  dispose.push(await listen("overlay-hidden", () => {
    visible.value = false;
    pinned.value = false;
    hover(false);
  }));
  dispose.push(await listen<ItemCopyEvent>("item-copy", ({ payload }) => present(payload)));
  await invoke("linux_ready");
});
onUnmounted(() => {
  window.clearTimeout(timer);
  dispose.forEach((stop) => stop());
});
</script>

<template>
  <div v-if="visible" class="surface" @pointerenter="hover(true)" @pointerleave="hover(false)"
    :style="{ fontSize: (15 * (settings?.overlay.scale ?? 1)) + 'px', backgroundColor: 'rgba(20,17,14,' + (settings?.overlay.opacity ?? 0.94) + ')' }">
    <header>
      <strong>LazyPoe2</strong>
      <button v-if="item" @click="currencies = !currencies" :class="{active: currencies}">Currency</button>
      <button @click="invoke('show_dashboard')">Dashboard</button>
      <button :class="{active: pinned}" :aria-pressed="pinned" @click="pin">{{ pinned ? 'Unpin' : 'Pin' }}</button>
      <button class="close" aria-label="Close" title="Close" @click="hide">×</button>
    </header>
    <div ref="scroll" class="scroll">
      <p v-if="failure" role="alert">{{ failure }}</p>
      <ItemView v-if="item" :item="item" :currency-bar="currencies"
        :default-currencies="settings?.defaultCurrencies"
        :price-units="settings?.prices?.enabled ? settings.prices.units : []"
        :hidden="settings?.overlay.hiddenSections" :show-chances="settings?.showChances">
        <GearAdvisor :show-chances="settings?.showChances" :item="item" overlay />
      </ItemView>
    </div>
  </div>
</template>

<style>
html.wayland-panel, html.wayland-panel body { background:transparent; overflow:hidden; }
</style>
<style scoped>
.surface { display:flex; flex-direction:column; height:100vh; box-sizing:border-box; border:1px solid #82663a; border-radius:7px; overflow:hidden; user-select:none; }
header { display:flex; gap:.4em; flex-wrap:wrap; justify-content:flex-end; align-items:center; background:#201b14; padding:.55em .75em; border-bottom:1px solid #58462a; }
header strong { margin-right:auto; color:#ecd6a6; letter-spacing:.015em; }
button { color:#ded3ba; background:#2c261f; font:inherit; cursor:pointer; font-size:.87em; border:1px solid #5b4c37; border-radius:4px; min-height:2.05em; padding:0 .56em; }
button:hover, .active { background:#164632; border-color:#44aa83; color:#d5ffed; }
.close { font-size:1.15em; min-height:1.56em; }
.close:hover { background:#742e25; color:#fff; border-color:#b66c61; }
.scroll { flex:1; overflow-y:auto; padding:.72em .85em; }
.scroll :deep(.item-head) { position:sticky; top:-.72em; background:#14110e; margin-top:-.72em; padding:.72em 0 .4em; z-index:2; }
.scroll :deep(.currency-bar) { position:sticky; top:.3em; align-self:flex-start; max-height:calc(100vh - 6em); overflow-y:auto; scrollbar-width:none; }
</style>
