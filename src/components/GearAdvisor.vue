<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, shallowRef, watch } from "vue";
import type { ParsedItem } from "../item/parser";
import { modData } from "../mod-data";
import {
  compareGear, emptyProfile, equipGear, gearSlots, slots, statLabels, toGearItem,
  type GearProfile, type GearSlot, type GearItem, type GearStat,
} from "../item/gear";
import {
  amount, deltaClass, getGearProfile, isResistance, minimums, onGearProfileChange, preview, profileDraft, priorityRows,
  saveGearProfile, setMeasurement, slotName, totals, weaponSets,
} from "../gear-profile";

const props = defineProps<{ item: ParsedItem | null; overlay?: boolean; showChances?: boolean }>();
const profile = shallowRef<GearProfile>(emptyProfile());
const ready = ref(false);
const loadError = ref("");
const busy = ref(false);
const message = ref("");
const saveError = ref("");
const inspecting = ref(false);
const inspectedSlot = ref<GearSlot>();
const draft = ref<GearProfile>();
const stale = ref(false);
const confirming = ref(false);
const expanded = ref(false);
const selection = ref<GearSlot>();

const allSlots = Object.keys(slots) as GearSlot[];
const weapons = { I: ["twoHand"], II: ["mainHand", "offHand"] } as const;
const hands = { twoHand: "2H", mainHand: "Main", offHand: "Off" };
const dashboardStats = [
  ["str", "Str"], ["dex", "Dex"], ["int", "Int"], ["spirit", "Spirit"],
  ["fire", "Fire"], ["cold", "Cold"], ["lightning", "Lightning"], ["chaos", "Chaos"],
] as const;
const saved = computed(() => allSlots.filter((key) => profile.value.equipped[key]));
const hasSnapshot = computed(() => saved.value.length > 0 ||
  weaponSets.some(set => totals.some(key => profile.value.totals[set][key] !== undefined)));
const candidate = computed(() => props.item && toGearItem(props.item, props.item.raw, modData));
const choices = computed(() => candidate.value ? gearSlots(candidate.value) : []);
const slot = computed(() => selection.value && choices.value.includes(selection.value) ? selection.value : choices.value[0]);
const current = computed(() => profile.value.equipped[slot.value]);
const report = computed(() => ready.value && slot.value && candidate.value
  ? compareGear(profile.value, candidate.value, slot.value, modData, !!props.showChances)
  : null);
const rows = computed(() => priorityRows(report.value?.rows ?? []));
const shownRows = computed(() => props.overlay && !expanded.value ? rows.value.slice(0, 4) : rows.value);
const craft = computed(() => report.value?.craft ?? []);
const shownCraft = computed(() => props.overlay && !expanded.value ? craft.value.slice(0, 2) : craft.value);
const detailsLabel = computed(() => {
  const changes = props.overlay && rows.value.length > 4;
  const rolls = props.overlay && craft.value.length > 2;
  if (rolls) return changes ? "All changes & rolls" : "Rolls & details";
  if (changes) return "All changes (" + rows.value.length + ")";
  return report.value?.notes.length ? "Details" : "";
});

function itemDetails(item: GearItem) {
  const parts: string[] = [];
  for (const key of Object.keys(item.stats) as GearStat[]) {
    parts.push(statLabels[key] + " " + amount(item.stats[key]));
  }
  if (item.requirements?.level) parts.push("Requires level " + item.requirements.level);
  for (const key of minimums) {
    if (item.requirements?.[key]) parts.push("Requires " + item.requirements[key] + " " + statLabels[key]);
  }
  return parts.join(" · ") || "No measured stats";
}

function clearAction() {
  confirming.value = false;
  message.value = "";
  saveError.value = "";
}

watch(() => props.item, () => {
  clearAction();
  expanded.value = false;
  if (props.overlay) inspecting.value = false;
});
watch(selection, clearAction);

let unlisten: (() => void) | undefined;
let disposed = false;
let revision = 0;
async function connect() {
  loadError.value = "";
  try {
    if (!unlisten) {
      unlisten = await onGearProfileChange((next) => {
        revision++;
        profile.value = next;
        ready.value = true;
        loadError.value = "";
        if (!busy.value) {
          clearAction();
          if (draft.value) stale.value = true;
        }
      });
      if (disposed) return unlisten();
    }
    const start = revision;
    const result = await getGearProfile();
    if (start === revision) profile.value = result;
    ready.value = true;
  } catch (error) {
    if (!ready.value) loadError.value = String(error);
  }
}
onMounted(connect);
onUnmounted(() => { disposed = true; unlisten?.(); });

function edit() {
  clearAction();
  inspecting.value = false;
  stale.value = false;
  draft.value = profileDraft(profile.value);
}

async function persist(next: GearProfile, success: string) {
  if (busy.value || !ready.value || stale.value) return;
  busy.value = true;
  clearAction();
  try {
    const start = revision;
    await saveGearProfile(next);
    // The native save can publish the updated profile before resolving.
    if (revision === start) profile.value = next;
    draft.value = undefined;
    message.value = success;
  } catch (error) {
    saveError.value = String(error);
  } finally {
    busy.value = false;
  }
}

function recordItem() {
  if (!confirming.value || !report.value?.canSave || !candidate.value || !slot.value || draft.value) return;
  try {
    const next = equipGear(profile.value, candidate.value, slot.value);
    return persist(next, "Saved to " + slotName(slot.value) + ". Check both sets’ totals in game.");
  } catch (error) {
    clearAction();
    saveError.value = String(error);
  }
}

function saveTotals() {
  if (!draft.value) return;
  const next = profileDraft(draft.value);
  next.name = next.name?.trim() || undefined;
  return persist(next, "Character totals saved.");
}

function inputValue(event: Event) {
  return (event.target as HTMLInputElement).value;
}
</script>

<template>
  <section class="advice" :class="{ compact: overlay }" aria-label="Gear comparison">
    <p v-if="loadError" class="caution" role="alert">
      Could not read the gear profile. {{ loadError }}
      <button type="button" @click="connect">Retry</button>
    </p>
    <p v-else-if="!ready" class="muted">Loading gear profile…</p>
    <template v-else>
      <div class="toolbar">
        <strong v-if="draft" class="gold">Character totals</strong>
        <strong v-else-if="inspecting" class="gold">Saved gear</strong>
        <strong v-else-if="report" class="verdict" :data-verdict="report.verdict">{{ report.verdict }}</strong>
        <strong v-else class="gold">Gear check</strong>
        <span class="identity">{{ profile.name || "Sword Duelist" }}<span v-if="profile.level"> · Lv {{ profile.level }}</span></span>
        <button v-if="!draft" type="button" :disabled="busy" :aria-expanded="inspecting"
          @click="inspecting = !inspecting; clearAction()">
          {{ inspecting ? "Close gear" : "Saved gear · " + saved.length }}
        </button>
        <button v-if="!overlay && !draft" type="button" :disabled="busy" @click="edit">Edit totals</button>
      </div>

      <p v-if="preview" class="muted">Browser preview · changes stay in this tab</p>
      <form v-if="draft" class="editor" @submit.prevent="saveTotals">
        <p class="muted">Enter character sheet totals with each set active. Use uncapped resistances where shown. Leave unknown values blank.</p>
        <fieldset :disabled="busy || stale">
          <div class="character">
            <label>Name <input v-model="draft.name" type="text" maxlength="64" placeholder="Character name" /></label>
            <label>Level <input type="number" min="1" max="100" :value="draft.level"
              @input="setMeasurement(draft, 'level', inputValue($event))" /></label>
          </div>
          <table class="measurements">
            <thead><tr><th>Stat</th><th>Set I</th><th>Set II</th><th>Minimum</th></tr></thead>
            <tbody>
              <tr v-for="key in totals" :key="key">
                <th scope="row">{{ statLabels[key].replace(" resistance", "") }}</th>
                <td v-for="set in weaponSets" :key="set">
                  <input type="number" :aria-label="'Set ' + set + ' ' + statLabels[key]" placeholder="—"
                    :min="isResistance(key) ? undefined : 0" :value="draft.totals[set][key]"
                    @input="setMeasurement(draft.totals[set], key, inputValue($event))" />
                </td>
                <td>
                  <input v-if="key === 'str' || key === 'dex' || key === 'int' || key === 'spirit'"
                    type="number" min="0" :aria-label="'Minimum ' + statLabels[key]" placeholder="—"
                    :value="draft.minimums[key]" @input="setMeasurement(draft.minimums, key, inputValue($event))" />
                </td>
              </tr>
            </tbody>
          </table>
          <p class="muted">Minimums protect gem requirements and reserved Spirit on both sets. Leave them blank if unsure.</p>
        </fieldset>
        <div class="toolbar">
          <template v-if="stale">
            <p class="caution" role="alert">Gear changed in another window. Reload the new totals before editing.</p>
            <button type="button" @click="edit">Reload totals</button>
          </template>
          <button v-else type="submit" class="primary" :disabled="busy">Save totals</button>
          <button type="button" :disabled="busy" @click="draft = undefined; stale = false; clearAction()">Cancel</button>
        </div>
      </form>

      <div v-if="inspecting" class="snapshot">
        <p class="muted">Set I uses a two-handed sword. Set II uses two one-handed swords.</p>
        <p v-if="profile.notes" class="note">{{ profile.notes }}</p>
        <ul class="equipment">
          <li v-for="key in allSlots" :key="key">
            <button type="button" :disabled="!profile.equipped[key]" :aria-expanded="inspectedSlot === key"
              @click="inspectedSlot = inspectedSlot === key ? undefined : key">
              <span>{{ slotName(key) }}</span>
              <span>{{ profile.equipped[key]?.name || "Not saved" }}<small v-if="profile.equipped[key]?.partial"> · partial</small></span>
              <span aria-hidden="true">{{ profile.equipped[key] ? (inspectedSlot === key ? "−" : "+") : "" }}</span>
            </button>
            <div v-if="inspectedSlot === key && profile.equipped[key]" class="item-detail">
              <p>{{ itemDetails(profile.equipped[key]!) }}</p>
              <p v-if="profile.equipped[key]?.notes" class="muted">{{ profile.equipped[key]?.notes }}</p>
            </div>
          </li>
        </ul>
      </div>

      <p v-if="saveError" class="caution" role="alert">Could not save. {{ saveError }}</p>
      <p v-if="message" class="positive" role="status">{{ message }}</p>
      <template v-if="!draft && !inspecting">
        <div v-if="!overlay && !item && hasSnapshot" class="sets">
          <section v-for="set in weaponSets" :key="set" :aria-label="'Saved weapon set ' + set">
            <div class="set-title">
              <b class="gold">Set {{ set }} · {{ set === "I" ? "Two-handed" : "Dual wield" }}</b>
              <span v-if="profile.totals[set].life !== undefined">Life {{ amount(profile.totals[set].life) }}</span>
            </div>
            <div v-for="key in weapons[set]" :key="key" class="weapon">
              <span class="muted">{{ hands[key] }}</span>
              <span>{{ profile.equipped[key]?.name || "Not saved" }}</span>
              <span v-if="profile.equipped[key]?.stats.physDps !== undefined" class="dps">
                {{ amount(profile.equipped[key]?.stats.physDps) }} phys DPS
              </span>
            </div>
            <dl>
              <div v-for="[key, label] in dashboardStats" :key="key">
                <dt class="muted" :title="statLabels[key]">{{ label }}</dt>
                <dd>{{ amount(profile.totals[set][key]) }}{{ isResistance(key) && profile.totals[set][key] !== undefined ? "%" : "" }}</dd>
              </div>
            </dl>
          </section>
        </div>
        <p v-if="!item" class="muted">
          {{ saved.length ? "Copy an item to compare it with your saved gear." : "Copy the items you wear and save each to its slot. Future copies compare against those items." }}
        </p>
        <p v-else-if="!report" class="muted">No gear comparison for this item. This profile uses swords, armour, jewellery, flasks and a charm.</p>
        <template v-else>
          <p v-if="!overlay" class="candidate">{{ candidate?.name }}</p>
          <div class="toolbar compare-to">
            <div v-if="choices.length > 1" class="choices" role="group" aria-label="Compare against">
              <button v-for="key in choices" :key="key" type="button" :aria-pressed="slot === key" :disabled="busy"
                @click="selection = key">{{ slotName(key) }}</button>
            </div>
            <span v-else class="gold">{{ slotName(slot) }}</span>
            <span v-if="current" class="muted">vs. <b>{{ current.name }}</b>{{ current.partial ? " · partial" : "" }}</span>
            <span v-else class="muted">No saved item</span>
          </div>
          <p class="summary">{{ report.summary }}</p>
          <p v-for="warning in report.warnings" :key="warning" class="caution">{{ warning }}</p>

          <table v-if="rows.length" class="comparison" aria-label="Effect of replacement">
            <thead><tr><th>Stat</th><th>Saved</th><th>New</th><th>Change</th></tr></thead>
            <tbody>
              <tr v-for="row in shownRows" :key="row.label">
                <th scope="row">{{ row.label }}</th>
                <td class="muted">{{ amount(row.before) }}</td>
                <td>{{ amount(row.after) }}</td>
                <td :class="deltaClass(row)">{{ amount(row.delta, true) }}</td>
              </tr>
            </tbody>
          </table>

          <div v-if="shownCraft.length" class="craft">
            <p v-for="(line, index) in shownCraft" :key="index"><b v-if="index === 0" class="gold">Crafting </b>{{ line }}</p>
          </div>
          <template v-if="expanded">
            <p v-for="line in report.notes" :key="line" class="muted">{{ line }}</p>
          </template>
          <div v-if="confirming" class="confirmation">
            <p>Record <b>{{ candidate?.name }}</b> in <b>{{ slotName(slot) }}</b>{{ current ? " in place of " + current.name : "" }}?</p>
            <p class="muted">{{ current ? "This updates estimated totals in your local profile only." : "Save the item already equipped. The first save leaves your totals unchanged." }}</p>
            <div class="toolbar">
              <button type="button" class="primary" :disabled="busy" @click="recordItem">Confirm save</button>
              <button type="button" @click="clearAction">Cancel</button>
            </div>
          </div>
          <div v-else class="toolbar controls">
            <button v-if="detailsLabel" type="button" :aria-expanded="expanded" @click="expanded = !expanded">
              {{ expanded ? "Show less" : detailsLabel }}
            </button>
            <button v-if="report.canSave" type="button" class="primary" :disabled="busy"
              @click="clearAction(); confirming = true">{{ busy ? "Saving…" : "Save as equipped" }}</button>
          </div>
        </template>
      </template>
    </template>
  </section>
</template>

<style scoped>
.advice {
  --line: #483f31;
  --paper: #e8e2d0;
  --muted: #bdb39f;
  --accent: #2fd6a6;
  --gold: #e2c182;
  border: 1px solid var(--line);
  border-radius: 5px;
  color: var(--paper);
  padding: 0.75em 0.9em;
  margin: 0.6em 0;
  line-height: 1.35;
  background: #1a1713;
  overflow-wrap: anywhere;
  text-align: left;
  font-variant-numeric: tabular-nums;
}
.advice.compact {
  font-size: 0.93em;
  margin: 0.4em 0;
  padding: 0.55em 0.65em;
}
.advice * { box-sizing: border-box; }
.advice p { margin: 0.35em 0 0; }
.toolbar { display: flex; flex-wrap: wrap; gap: 0.35em 0.55em; align-items: center; }
.identity { margin-right: auto; font-size: 0.93em; color: var(--muted); }
.verdict { color: var(--gold); font-size: 1.12em; font-weight: 650; }
.verdict[data-verdict="Upgrade"], .positive { color: #65e4b6; }
.verdict[data-verdict="Blocked"], .verdict[data-verdict="Downgrade"], .loss { color: #ff9a84; }
.caution { color: #ffc28a; border-left: 2px solid #d99357; padding-left: 0.55em; }
.muted { color: var(--muted); }
.gold { color: var(--gold); }
.sets {
  display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 19em), 1fr));
  gap: 0.65em; margin: 0.65em 0;
}
.sets section {
  display: flex; flex-direction: column;
  padding: 0.65em 0.75em; background: #130f0c; border: 1px solid #342e25; border-radius: 4px;
}
.set-title { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 0.25em 0.5em; }
.set-title span, .weapon { font-size: 0.93em; }
.weapon { display: grid; grid-template-columns: 2.4em 1fr auto; gap: 0.4em; margin-top: 0.35em; }
.weapon:last-of-type { margin-bottom: 0.55em; }
.dps { color: #79dbb9; }
.sets dl {
  margin: auto 0 0; border-top: 1px solid #342e25; padding-top: 0.4em;
  display: grid; grid-template-columns: 1fr 1fr 1.4fr 1fr; gap: 0.35em;
}
.sets dt { font-size: 0.85em; }
.sets dd { margin: 0; }
button, input {
  background: #241f19;
  border: 1px solid #625540;
  border-radius: 4px;
  color: var(--paper);
  font: inherit;
  min-width: 0;
}
button { cursor: pointer; padding: 0.28em 0.6em; font-size: 0.95em; }
button:disabled { cursor: default; opacity: 0.62; }
button:not(:disabled):hover { border-color: #bc9f70; background: #342d22; }
button:focus-visible, input:focus-visible { outline: 2px solid #ffe4ad; outline-offset: 2px; }
button.primary, button[aria-pressed="true"] { color: #77efc5; background: #12362d; border-color: #298268; }
button.primary:not(:disabled):hover, button[aria-pressed="true"]:hover { color: white; background: #195443; border-color: var(--accent); }
.candidate { font-weight: 600; }
.compare-to { margin-top: 0.35em; }
.compare-to b { color: var(--paper); font-weight: 500; }
.choices { display: flex; flex-wrap: wrap; gap: 0.3em; }
table { width: 100%; border-collapse: collapse; margin: 0.45em 0 0; }
th, td { padding: 0.16em 0.32em; border-top: 1px solid #342e25; text-align: right; }
th { font-weight: 400; }
thead th { color: var(--muted); font-size: 0.89em; padding-block: 0.25em; }
th:first-child { text-align: left; padding-left: 0; }
th:last-child, td:last-child { padding-right: 0; }
.comparison thead th, .comparison td { white-space: nowrap; }
.comparison td { width: 17%; }
.comparison td:last-child { font-weight: 600; }
.craft { border-top: 1px solid var(--line); margin-top: 0.45em; }
.craft b { margin-right: 0.3em; }
.craft p + p { margin-top: 0.2em; color: #d4cab5; }
.controls:not(:empty), .confirmation .toolbar, .editor .toolbar { margin-top: 0.55em; }
.controls .primary { margin-left: auto; }
.snapshot, .confirmation, .editor { border-top: 1px solid var(--line); margin-top: 0.55em; padding-top: 0.12em; }
.equipment { list-style: none; padding: 0; margin: 0.45em 0 0; }
.equipment li { border-top: 1px solid #342e25; }
.equipment button {
  display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.4fr) 1em; gap: 0.5em;
  width: 100%; text-align: left; background: none; border: 1px solid transparent;
  padding: 0.36em 0.2em;
}
.equipment button span:first-child { color: var(--muted); }
.equipment button span:last-child { color: var(--accent); text-align: center; }
.equipment small { color: var(--gold); font-size: 0.94em; }
.item-detail { margin: 0 0 0.45em; padding: 0.05em 0.45em 0.45em; background: #262119; }
.note { color: var(--gold); white-space: pre-line; }
fieldset { border: 0; margin: 0; min-width: 0; padding: 0; }
input { padding: 0.3em 0.45em; width: 100%; background: #130f0c; color-scheme: dark; }
.character { display: grid; grid-template-columns: minmax(0, 1fr) minmax(5em, 22%); gap: 0.65em; margin-top: 0.55em; }
.character input { margin-top: 0.2em; }
.measurements { table-layout: fixed; }
.measurements th:first-child { width: 34%; }
.measurements input { text-align: right; }
</style>
