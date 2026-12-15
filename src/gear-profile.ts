import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { emptyProfile, slots, statLabels, validateProfile, type GearProfile, type GearRow, type GearSlot, type GearStat } from "./item/gear";

// The Vite preview has no native profile. Keep its sample changes in memory only.
export const preview = typeof window !== "undefined" && !("__TAURI_INTERNALS__" in window);
let previewProfile: GearProfile | undefined;

function checked(value: unknown): GearProfile {
  if (!validateProfile(value)) throw new Error("Invalid gear profile. Check the saved file and reload.");
  return value;
}

export async function getGearProfile(): Promise<GearProfile> {
  if (preview) return previewProfile ?? emptyProfile();
  const value = await invoke<unknown>("get_gear_profile");
  // An unreadable or invalid file must never silently become a writable blank profile.
  return value === null ? emptyProfile() : checked(value);
}

export async function saveGearProfile(profile: GearProfile) {
  if (!validateProfile(profile)) throw new Error("Check the character level, totals and minimums before saving.");
  if (preview) {
    previewProfile = profile;
    return;
  }
  await invoke("save_gear_profile", { profile });
}

export async function onGearProfileChange(update: (profile: GearProfile) => void): Promise<UnlistenFn> {
  if (preview) return () => {};
  return listen<unknown>("gear-profile-changed", ({ payload }) => {
    if (validateProfile(payload)) update(payload);
  });
}

export const weaponSets = ["I", "II"] as const;
export const totals = ["str", "dex", "int", "spirit", "life", "fire", "cold", "lightning", "chaos"] as const;
export const minimums = ["str", "dex", "int", "spirit"] as const;
export const isResistance = (key: GearStat) => ["fire", "cold", "lightning", "chaos"].includes(key);

/** Copy the editable fields only. Equipment changes always go through equipGear. */
export function profileDraft(profile: GearProfile): GearProfile {
  return {
    ...profile,
    totals: { I: { ...profile.totals.I }, II: { ...profile.totals.II } },
    minimums: { ...profile.minimums },
  };
}

/** A cleared measurement is unknown. In particular, zero resistance is a real measurement. */
export function setMeasurement<K extends string>(target: Partial<Record<K, number>>, key: K, value: string) {
  if (!value.trim()) delete target[key];
  else if (Number.isFinite(Number(value))) target[key] = Number(value);
}

export function slotName(slot: GearSlot) {
  switch (slot) {
    case "twoHand": return "Set I · Two-handed";
    case "mainHand": return "Set II · Main hand";
    case "offHand": return "Set II · Off hand";
    default: return slots[slot];
  }
}

export function amount(value?: number, signed = false) {
  if (value === undefined || !Number.isFinite(value)) return "—";
  const rounded = Math.round(value * 100) / 100;
  if (rounded === 0 && value !== 0) return value > 0 ? (signed ? "+<0.01" : "<0.01") : "−<0.01";
  return (signed && rounded > 0 ? "+" : "") + String(rounded).replace("-", "−");
}

// A flask consuming fewer charges or taking less life is an improvement.
export function deltaClass({ label, delta }: GearRow) {
  if (!delta) return "";
  const lowerIsBetter = [statLabels.charges, statLabels.lifePenalty, statLabels.manaPenalty].includes(label);
  return (delta > 0) !== lowerIsBetter ? "positive" : "loss";
}

/** Keep the important trade-offs visible in a four-row overlay, without dropping any details. */
export function priorityRows(rows: GearRow[]): GearRow[] {
  const rank = ({ label, delta }: GearRow) => {
    if (label === statLabels.physDps || label === statLabels.physHit) return 0;
    if (delta !== undefined && delta < 0 && label.startsWith(statLabels.dex)) return 1;
    if (delta !== undefined && delta < 0 && label.includes("resistance")) return 2;
    if (delta !== 0) return 3;
    return 4;
  };
  return [...rows].sort((a, b) => rank(a) - rank(b));
}
