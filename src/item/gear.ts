// Offline, item-by-item comparisons for a physical sword build. No clipboard or
// persistence here. Only the current candidate needs the original parsed item.
import bundled from "../data/mod-data.json";
import { familyChances, familyKey, formatChance } from "./chances";
import { resolveFrench, statKey } from "./french";
import { affixSlots, canBeRare, isSimpleCopy, parseItem, type ParsedItem } from "./parser";
import { currentModTiers, possibleMods, weightsEstimated, type ModData, type ModFamily } from "./possible-mods";
import { weaponDps } from "./weapon";

const defaultData = bundled as unknown as ModData;

export const slots = {
  twoHand: "I · Two-handed sword",
  mainHand: "II · Main-hand sword",
  offHand: "II · Off-hand sword",
  helmet: "Helmet",
  body: "Body armour",
  gloves: "Gloves",
  boots: "Boots",
  belt: "Belt",
  amulet: "Amulet",
  ring1: "Left ring",
  ring2: "Right ring",
  lifeFlask: "Life flask",
  manaFlask: "Mana flask",
  charm: "Charm",
};

export const statLabels = {
  physHit: "Average physical hit",
  physDps: "Physical DPS",
  aps: "Attacks per second",
  meleeLevels: "Melee skill levels",
  flatPhysical: "Added physical per hit",
  attackSpeed: "Attack speed (%)",
  life: "Life",
  fire: "Fire resistance (%)",
  cold: "Cold resistance (%)",
  lightning: "Lightning resistance (%)",
  chaos: "Chaos resistance (%)",
  str: "Strength",
  dex: "Dexterity",
  int: "Intelligence",
  spirit: "Spirit",
  movement: "Movement speed (%)",
  armour: "Armour",
  evasion: "Evasion",
  energyShield: "Energy shield",
  mana: "Added mana",
  regen: "Life regen per second",
  recovery: "Flask recovery",
  charges: "Charges used",
  lifePenalty: "Recovery removed from life (%)",
  manaPenalty: "Recovery removed from mana (%)",
};

export type GearSlot = keyof typeof slots;
export type GearStat = keyof typeof statLabels;
export type GearStats = Partial<Record<GearStat, number>>;
export type GearRequirements = Partial<Record<"level" | "str" | "dex" | "int" | "spirit", number>>;
type SetId = "I" | "II";

export interface GearItem {
  name: string;
  itemClass?: string;
  stats: GearStats;
  /** Omitted item stats are unknown on partial items, otherwise zero. */
  partial?: boolean;
  requirements?: GearRequirements;
  notes?: string;
  /** Ephemeral, never copied into the saved profile. */
  parsed?: ParsedItem;
}

export interface GearProfile {
  version: 1;
  name?: string;
  notes?: string;
  level?: number;
  /** Character sheet values (uncapped resistances). Missing totals stay unknown. */
  totals: Record<SetId, GearStats>;
  /** Minimum attributes for skills/supports, plus reserved Spirit. */
  minimums: GearRequirements;
  equipped: Partial<Record<GearSlot, GearItem>>;
}

export interface GearRow {
  label: string;
  before?: number;
  after?: number;
  delta?: number;
}

export interface GearReport {
  verdict: "Upgrade" | "Downgrade" | "Trade-off" | "Blocked" | "Check" | "Similar";
  summary: string;
  warnings: string[];
  notes: string[];
  rows: GearRow[];
  craft: string[];
  canSave: boolean;
}

export function emptyProfile(): GearProfile {
  return { version: 1, totals: { I: {}, II: {} }, minimums: {}, equipped: {} };
}

const attributes = ["str", "dex", "int"] as const;
const globalStats = [...attributes, "life", "spirit", "fire", "cold", "lightning", "chaos"] as const;
const requirements = ["level", ...attributes, "spirit"] as const;
const statKeys = Object.keys(statLabels) as GearStat[];
const record = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
const numeric = (v: unknown, keys: readonly string[], minimum = -1000000) =>
  record(v) && Object.entries(v).every(([k, n]) =>
    keys.includes(k) && typeof n === "number" && Number.isFinite(n) && n >= minimum && n <= 1000000);
const textField = (v: unknown) => v === undefined || typeof v === "string";
const validNeeds = (v: unknown) => numeric(v, requirements, 0);
const validStats = (v: unknown) => numeric(v, statKeys);

export function validateProfile(v: unknown): v is GearProfile {
  if (!record(v) || v.version !== 1 || !textField(v.name) || !textField(v.notes) ||
      (v.level !== undefined && !(typeof v.level === "number" && Number.isInteger(v.level) && v.level >= 1 && v.level <= 100)) ||
      !record(v.totals) || !validStats(v.totals.I) || !validStats(v.totals.II) ||
      !validNeeds(v.minimums) || !record(v.equipped)) return false;
  return Object.entries(v.equipped).every(([slot, item]) =>
    Object.prototype.hasOwnProperty.call(slots, slot) && record(item) && typeof item.name === "string" &&
    !!item.name.trim() && textField(item.notes) && textField(item.itemClass) && validStats(item.stats) &&
    (item.partial === undefined || typeof item.partial === "boolean") &&
    (item.requirements === undefined || validNeeds(item.requirements)) && item.parsed === undefined &&
    (item.itemClass === undefined || gearSlots(item as unknown as GearItem).includes(slot as GearSlot)));
}

export function gearSlots(item: GearItem): GearSlot[] {
  // resolveFrench pluralises already-plural base classes such as Gloves.
  switch (item.itemClass?.toLowerCase().replace(/s+$/, "")) {
    case "two hand sword": return ["twoHand"];
    case "one hand sword": return ["mainHand", "offHand"];
    case "ring": return ["ring1", "ring2"];
    case "amulet": return ["amulet"];
    case "belt": return ["belt"];
    case "body armour": return ["body"];
    case "helmet": return ["helmet"];
    case "glove": return ["gloves"];
    case "boot": return ["boots"];
    case "life flask": return ["lifeFlask"];
    case "mana flask": return ["manaFlask"];
    case "charm": return ["charm"];
    default: return [];
  }
}

function setsFor(slot: GearSlot): SetId[] {
  if (slot === "twoHand") return ["I"];
  if (slot === "mainHand" || slot === "offHand") return ["II"];
  return ["I", "II"];
}

const clean = (line: string) => line.trim().toLowerCase()
  .replace(/[’]/g, "'").replace(/−/g, "-").replace(/(\d),(\d)/g, "$1.$2")
  .replace(/(\d)\([+\-\d. –—]+\)/g, "$1")
  .replace(/\s*\((?:augmented|augmenté|implicit|implicite|rune|enchant|crafted|fractured|desecrated)\)$/i, "");

function englishStat(line: string, data: ModData): string {
  const template = data.fr?.toEnglish[statKey(line)];
  if (!template) return line;
  const numbers = line.match(/[+-]?\d+(?:\.\d+)?/g) ?? [];
  return template.replace(/#/g, () => numbers.shift() ?? "#");
}

/** A requirement belongs to the equipment, not to its Item Level or a modifier. */
function readRequirements(lines: string[]): GearRequirements | null {
  const result: GearRequirements = {};
  const labels = [
    ["level", "level|niveau"], ["str", "strength|str|force|for"],
    ["dex", "dexterity|dextérité|dex"], ["int", "intelligence|int"],
  ] as const;
  let inBlock = false;
  let found = false;
  for (const line of lines) {
    if (line === "--------") inBlock = false;
    const header = /^(?:requires|requirements|prérequis)\s*:\s*/.exec(line);
    if (header) found = inBlock = true;
    if (!inBlock) continue;
    let rest = line.slice(header?.[0].length ?? 0);
    for (const [key, label] of labels) {
      const pattern = new RegExp(`(?:${label})\\s*:?\\s*(\\d+)|(\\d+)\\s*(?:${label})`, "i");
      const match = pattern.exec(rest);
      if (match) {
        result[key] = Number(match[1] ?? match[2]);
        rest = rest.replace(match[0], "");
      }
    }
    if (rest.replace(/[,\s]/g, "")) return null;
  }
  return found && !Object.keys(result).length ? null : result;
}

const add = (stats: GearStats, key: GearStat, value: number) => {
  stats[key] = (stats[key] ?? 0) + value;
};

// Only unconditional, flat bonuses. Local defence and weapon modifiers have
// already been included by the game in the properties at the top of the copy.
function readBonus(line: string, stats: GearStats, isWeapon: boolean) {
  const match = /^([+-]?\d+(?:\.\d+)?)(%?) (.+)$/.exec(line);
  if (match) {
    const n = Number(match[1]);
    const effect = match[3];
    if (!match[2]) {
      if (effect === "to maximum life") add(stats, "life", n);
      if (effect === "to maximum mana") add(stats, "mana", n);
      if (effect === "to spirit") add(stats, "spirit", n);
      if (effect === "life regeneration per second") add(stats, "regen", n);
      if (effect === "to level of all melee skills") add(stats, "meleeLevels", n);
      if (effect === "to all attributes") attributes.forEach(k => add(stats, k, n));
      if (/^to (strength|dexterity|intelligence)( and (strength|dexterity|intelligence))?$/.test(effect)) {
        for (const k of attributes) if (effect.includes(statLabels[k].toLowerCase())) add(stats, k, n);
      }
    } else {
      if (effect === "increased movement speed") add(stats, "movement", n);
      if (effect === "reduced movement speed") add(stats, "movement", -n);
      if (effect === "increased attack speed" && !isWeapon) add(stats, "attackSpeed", n);
      if (/^to (?:all (?:elemental )?|(?:fire|cold|lightning|chaos)(?: and (?:fire|cold|lightning|chaos))? )resistances?$/.test(effect)) {
        for (const k of ["fire", "cold", "lightning", "chaos"] as const) {
          if (effect.includes(k) || effect.includes("all resistances") || (k !== "chaos" && effect.includes("all elemental"))) add(stats, k, n);
        }
      }
    }
  }
  const flat = /^adds (\d+) to (\d+) physical damage to attacks$/.exec(line);
  if (flat) add(stats, "flatPhysical", (Number(flat[1]) + Number(flat[2])) / 2);
}

function readProperties(line: string, stats: GearStats) {
  const match = /^(armour|armure|evasion rating|score d'évasion|energy shield|bouclier d'énergie)\s*:\s*(\d+)$/.exec(line);
  if (match) {
    const key = match[1].startsWith("arm") ? "armour" : /energy|énergie/.test(match[1]) ? "energyShield" : "evasion";
    stats[key] = Number(match[2]);
  }
}

function readConsumable(line: string, stats: GearStats) {
  const recovery = /^(?:recovers|récupère) (\d+) (?:de )?(?:life|mana|vie) (?:over|en) /.exec(line);
  if (recovery) stats.recovery = Number(recovery[1]);
  const cost = /^(?:consumes|consomme) (\d+) (?:of|sur) /.exec(line);
  if (cost) stats.charges = Number(cost[1]);
  const drain = /^removes (\d+)% of (?:life|mana) recovered from (life|mana) when used$/.exec(line);
  if (drain) stats[drain[2] === "life" ? "lifePenalty" : "manaPenalty"] = Number(drain[1]);
}

export function parseGear(text: string, data = defaultData): GearItem | null {
  const item = parseItem(text);
  return item && toGearItem(item, text, data);
}

export function toGearItem(source: ParsedItem, text = source.raw, data = defaultData): GearItem | null {
  const item = source.language === "fr" && !source.baseLabel
    ? resolveFrench({ ...source, mods: source.mods.map(mod => ({ ...mod })) }, data) : source;
  const name = [item.name, item.baseLabel ?? item.baseType].filter(Boolean).join(" ");
  const stats: GearStats = {};
  const gear: GearItem = { name, itemClass: item.itemClass, stats, parsed: item };
  const [slot] = gearSlots(gear);
  if (!slot || !name.trim() || !["Normal", "Magic", "Rare", "Unique"].includes(item.rarity)) return null;
  const isWeapon = setsFor(slot).length === 1;
  const consumable = slot === "lifeFlask" || slot === "manaFlask" || slot === "charm";
  const rawLines = text ? text.split(/\r?\n/).map(l => l.trim()).filter(Boolean) :
    [...item.mods.flatMap(m => m.lines), ...item.runes, ...item.enchants];
  const lines = rawLines.map(clean);
  const needs = readRequirements(lines);
  gear.requirements = needs ?? {};
  const levelIndex = lines.findIndex(l => /^(?:item level|niveau de l'objet)\s*:/.test(l));
  const mods = lines.slice(levelIndex + 1);
  const explicit = item.mods.filter(m => m.kind === "prefix" || m.kind === "suffix");
  const simpleStats = rawLines.slice(levelIndex + 1).some(l => /\d/.test(l) && !l.startsWith("{") &&
    !/\((?:implicit|implicite|enchant|rune)\)$/i.test(l));
  gear.partial = !text || !needs || item.unidentified || !item.itemLevel || levelIndex < 0 ||
    lines[lines.length - 1] === "--------" || lines.filter(l => l.startsWith("{")).length !== item.mods.length ||
    lines.filter(l => /^(?:item class|classe d'objet)\s*:/.test(l)).length !== 1 ||
    (item.rarity === "Unique" && !mods.length) ||
    item.mods.some(m => !m.lines.length) ||
    ((item.rarity === "Rare" || item.rarity === "Magic") && !(item.isAdvancedCopy ? explicit.length : simpleStats));
  if (item.unidentified) return gear;
  for (const l of lines.slice(0, levelIndex)) {
    if (consumable) readConsumable(l, stats);
    else readProperties(l, stats);
  }
  for (const raw of mods) {
    if (raw === "--------" || raw.startsWith("{")) continue;
    const line = item.language === "fr" ? englishStat(raw, data) : raw;
    if (consumable) readConsumable(line, stats);
    else readBonus(line, stats, isWeapon);
  }
  if (isWeapon) {
    const w = item.weapon;
    const dps = weaponDps(item);
    if (w?.physical && dps && w.physical[1] >= w.physical[0] && Number.isFinite(dps.physical)) {
      stats.physHit = (w.physical[0] + w.physical[1]) / 2;
      stats.physDps = dps.physical;
      stats.aps = w.attacksPerSecond;
    } else gear.partial = true;
  }
  return gear;
}

// A conservative campaign rule, not a currency price or resale estimate.
function spendingAdvice(verdict: GearReport["verdict"], delta: GearStats, orb: string, cheap: boolean): string {
  if (verdict === "Blocked") return "Defer spending until the equipment and skill requirements are met.";
  if (verdict === "Check") return "Defer spending until you verify the baseline and item effects.";
  if ((delta.physHit ?? 0) < 0 && (delta.physDps ?? 0) < 0) {
    return "Skip this craft. Both physical hit and physical DPS trail the equipped sword.";
  }
  if (verdict === "Downgrade" || verdict === "Similar") return "Save your currency. No measured upgrade yet.";
  if (cheap) return `Try one ${orb} if you can use the result. Compare again after the roll.`;
  if (verdict === "Trade-off") return `Hold the ${orb}. Check the losses before investing in this item.`;
  return `Already an upgrade. Consider one ${orb} only if you plan to keep it.`;
}

// Rank only families that can actually roll. Odds use every eligible tier,
// including less desirable rolls, without assuming an omen or a higher grade.
function craftAdvice(gear: GearItem, slot: GearSlot, totals: GearStats, data: ModData,
                     verdict: GearReport["verdict"], delta: GearStats, showChances: boolean): string[] {
  const item = gear.parsed;
  if (!item) return ["Copy the item in advanced mode to inspect possible crafts."];
  if (item.unidentified) return ["Identify this item before comparing or spending currency."];
  if (item.corrupted || item.mirrored || item.sanctified) return ["Locked item. Skip crafting."];
  if (item.rarity === "Unique") return ["Unique item. Ordinary prefix and suffix crafting does not apply."];
  if (gear.partial) return ["Incomplete copy. Capture the entire item before crafting."];
  if (isSimpleCopy(item)) return ["Defer spending. Use an advanced copy (Ctrl+Alt+C) to check open affixes."];
  const { prefixes: p, suffixes: s } = affixSlots(item);
  const normal = item.rarity === "Normal";
  const full = p.used >= p.max && s.used >= s.max;
  const room = `${p.max - p.used} prefix, ${s.max - s.used} suffix slots free.`;
  if (p.used > p.max || s.used > s.max) return ["Unexpected affix count. Verify the copy in game."];
  if (!normal && full && (item.rarity === "Rare" || !canBeRare(item))) {
    return [room, "No open affixes. Keep the item or replace it instead of risking a reroll."];
  }
  const regal = !normal && full;
  const orb = normal ? "Orb of Transmutation" : regal ? "Regal Orb" :
    item.rarity === "Magic" ? "Orb of Augmentation" : "Exalted Orb";
  const base = possibleMods(item, data);
  if (!base || !["item", "flask"].includes(data.bases[base.baseName]?.domain)) {
    return ["Base unavailable in local data. Skip speculative crafting."];
  }
  const tiers = currentModTiers(item, data);
  if (item.mods.some((mod, i) => (mod.kind === "prefix" || mod.kind === "suffix") && !tiers[i])) {
    return [room, "Unknown affix family. Verify the modifier groups before spending currency."];
  }
  const eligible = [
    ...(normal || regal || p.used < p.max ? base.prefixes : []),
    ...(normal || regal || s.used < s.max ? base.suffixes : []),
  ];
  const resistances = (["cold", "lightning", "fire"] as const).slice()
    .sort((a, b) => (totals[a] ?? 75) - (totals[b] ?? 75))
    .filter(k => (totals[k] ?? 0) < 75)
    .map(k => statLabels[k].split(" ")[0] + "Resistance");
  const priorities = setsFor(slot).length === 1
    ? ["LocalPhysicalDamage", "LocalPhysicalDamagePercent", "LocalIncreasedPhysicalDamagePercentAndAccuracyRating",
       "GlobalIncreaseMeleeSkillGemLevel", "LocalIncreasedAttackSpeed", "LifeLeechLocalPermyriad", "Dexterity", "Strength"]
    : ["MovementVelocity", "IncreasedLife", ...resistances, "AllResistances", "PhysicalDamage", "IncreasedAttackSpeed",
       "Dexterity", "Strength", "AllAttributes", "ChaosResistance", "LifeRegeneration", "FlaskPartialInstantRecovery",
       "FlaskIncreasedRecoveryAmount", "FlaskChargesUsed", "FlaskGainChargePerMinute", "FlaskIncreasedChargesAdded"];
  const target = priorities.map(t => eligible.find(f => f.type === t))
    .filter((f): f is ModFamily => !!f).slice(0, 3);
  if (!target.length) return [...(normal ? [] : [room]), "No priority modifier in the known pool. Save your currency."];
  const cheap = normal || (item.rarity === "Magic" && !regal);
  const advice = [spendingAdvice(verdict, delta, orb, cheap)];
  const odds = showChances ? familyChances(eligible) : null;
  const choices = target.map(f => {
    const roll = odds?.families.get(familyKey(f));
    const name = f.tiers[0].text.replace(/\n/g, " and ");
    if (!odds) return name;
    if (roll?.chance === undefined) return name + " (?)";
    return `${name} (${roll.partial ? "≥ " : "~"}${formatChance(roll.chance)})`;
  });
  advice.push(`${normal ? "" : room + " "}${orb} adds one random modifier${regal ? " and upgrades to Rare" : ""}.`);
  advice.push(`Target rolls at the best available tiers — ${choices.join(" · ")}.`);
  if (showChances) {
    const source = weightsEstimated(base.baseName, data) ? " using weights from other bases" : "";
    const caveat = odds?.incomplete ? "Shares of known weights only. Missing tiers may skew estimates." : "No guaranteed roll.";
    advice.push(odds ? `Approximate chance for any tier of each family${source}. ${caveat}` : "Missing weights. Odds unknown.");
  }
  return advice;
}

const value = (item: GearItem | undefined, key: GearStat) =>
  item?.stats[key] ?? (item && !item.partial ? 0 : undefined);
const difference = (a?: number, b?: number) =>
  a === undefined || b === undefined ? undefined : Math.round((b - a) * 1e6) / 1e6;

function changes(old: GearItem | undefined, current: GearItem) {
  const delta: GearStats = {};
  for (const k of statKeys) delta[k] = difference(value(old, k), value(current, k));
  // Standard Strength benefit before any character-specific multipliers.
  if (delta.str === undefined) delete delta.life;
  else if (delta.life !== undefined) delta.life += 2 * delta.str;
  return delta;
}

function nextTotals(profile: GearProfile, delta: GearStats, slot: GearSlot) {
  const totals = { I: { ...profile.totals.I }, II: { ...profile.totals.II } };
  if (!profile.equipped[slot]) return totals; // First save records gear already worn.
  for (const set of setsFor(slot)) {
    for (const k of globalStats) {
      const n = totals[set][k];
      const d = delta[k];
      if (n === undefined || d === undefined) delete totals[set][k];
      else totals[set][k] = n + d;
    }
  }
  return totals;
}

function checkNeeds(profile: GearProfile, gear: GearItem, slot: GearSlot, totals: GearProfile["totals"]) {
  const blocked: string[] = [];
  const unknown = new Set<string>();
  const level = Math.max(profile.minimums.level ?? 0, gear.requirements?.level ?? 0);
  if (level && !profile.level) unknown.add("level");
  else if (level > (profile.level ?? 0)) blocked.push(`Requires level ${level}. Your level is ${profile.level}.`);
  for (const set of setsFor(slot)) {
    for (const key of [...attributes, "spirit"] as const) {
      const label = statLabels[key];
      const available = totals[set][key];
      const own = gear.requirements?.[key] ?? 0;
      const check = (need: number, have: number | undefined, source: string) => {
        if (!need) return;
        if (have === undefined) unknown.add(`${set} ${label}`);
        else if (have < need) blocked.push(`Set ${set} needs ${need} ${label} for ${source}. Only ${have} available.`);
      };
      // An incoming item's own affix cannot qualify it for initial equip.
      check(own, available === undefined ? undefined : available - (gear.stats[key] ?? 0), "this item");
      check(profile.minimums[key] ?? 0, available, key === "spirit" ? "reservations" : "skills and supports");
      for (const other of Object.keys(profile.equipped) as GearSlot[]) {
        if (slot === other || !setsFor(other).includes(set)) continue;
        const worn = profile.equipped[other];
        check(worn?.requirements?.[key] ?? 0, available, slots[other]);
      }
    }
  }
  return { blocked, unknown: [...unknown] };
}

function comparisonRows(profile: GearProfile, gear: GearItem, slot: GearSlot, delta: GearStats): GearRow[] {
  const old = profile.equipped[slot];
  const sets = setsFor(slot);
  const rows: GearRow[] = [];
  for (const k of statKeys) {
    const d = delta[k];
    if (!old?.stats[k] && !gear.stats[k] && !d) continue;
    const label = statLabels[k];
    if (old && globalStats.some(stat => stat === k) && sets.some(set => profile.totals[set][k] !== undefined)) {
      const shared = sets.length === 2 && profile.totals.I[k] === profile.totals.II[k];
      for (const set of shared ? sets.slice(0, 1) : sets) {
        const before = profile.totals[set][k];
        rows.push({ label: `${label} · ${shared ? "I + II" : set}`, before,
          after: before !== undefined && d !== undefined ? before + d : undefined, delta: d });
      }
    } else {
      const before = value(old, k);
      const after = value(gear, k);
      rows.push({ label: (k === "life" ? "Added life" : label), before, after, delta: difference(before, after) });
    }
  }
  return rows;
}

export function compareGear(profile: GearProfile, gear: GearItem, slot: GearSlot, data = defaultData, showChances = false): GearReport {
  const old = profile.equipped[slot];
  const delta = changes(old, gear);
  const totals = nextTotals(profile, delta, slot);
  const { blocked, unknown } = checkNeeds(profile, gear, slot, totals);
  const warnings: string[] = [];
  const notes: string[] = [];
  const mismatched = gear.itemClass && !gearSlots(gear).includes(slot);
  if (mismatched) blocked.unshift("This item does not fit the selected sword-build slot.");
  if (gear.partial) warnings.push(gear.parsed?.unidentified ? "Identify the item first." : "Incomplete item. Copy the full tooltip again.");
  if (!old) warnings.push("No baseline. Save the item already worn in this slot first.");
  else if (old.partial) warnings.push("Partial baseline. Saving clears totals that cannot be recalculated.");
  if (unknown.length) warnings.push(`Verify missing values — ${unknown.join(", ")}.`);
  if (gear.stats.lifePenalty) warnings.push("This flask removes Life on use.");
  if (gear.stats.manaPenalty) warnings.push("This flask removes Mana on use.");
  if (delta.str) notes.push("Life estimate includes 2 Life per Strength, before modifiers.");
  if (setsFor(slot).length === 1) notes.push("Physical hit and DPS are for this weapon alone. Bleed depends on the hit.");
  if (gear.parsed?.rarity === "Unique") notes.push("Verify unique effects separately.");
  if (old?.notes) notes.push(old.notes);
  const signs = statKeys.map(k =>
    (["charges", "lifePenalty", "manaPenalty"].includes(k) ? -1 : 1) * (delta[k] ?? 0));
  const gain = signs.some(n => n > 0);
  const loss = signs.some(n => n < 0);
  const verdict = blocked.length ? "Blocked" : warnings.length || gear.parsed?.rarity === "Unique" ? "Check" :
    gain && loss ? "Trade-off" : gain ? "Upgrade" : loss ? "Downgrade" : "Similar";
  const summary = {
    Blocked: "Resolve requirements before equipping.",
    Check: "Verify the missing or special effects in game.",
    Upgrade: "Improves tracked stats with no measured losses.",
    Downgrade: "Loses tracked stats with no measured gains.",
    "Trade-off": "Check the gains against what you lose.",
    Similar: "No difference in the tracked stats.",
  }[verdict];
  // Show the full resistance loss even when the compact table only has room
  // for damage, Dexterity and one defence. A loss alone still permits a swap.
  const drops = (["fire", "cold", "lightning", "chaos"] as const)
    .filter(k => (delta[k] ?? 0) < 0)
    .map(k => k + " −" + Math.abs(delta[k]!) + "%");
  if (drops.length) warnings.push("Resistance loss · " + drops.join(" · "));
  return {
    verdict, summary, warnings: [...blocked, ...warnings], notes,
    rows: mismatched ? [] : comparisonRows(profile, gear, slot, delta),
    craft: mismatched ? [] : craftAdvice(gear, slot, totals[setsFor(slot)[0]], data, verdict, delta, showChances),
    canSave: !blocked.length && !gear.partial,
  };
}

export function equipGear(profile: GearProfile, gear: GearItem, slot: GearSlot): GearProfile {
  const totals = nextTotals(profile, changes(profile.equipped[slot], gear), slot);
  if (gear.partial || (gear.itemClass && !gearSlots(gear).includes(slot)) || checkNeeds(profile, gear, slot, totals).blocked.length) {
    throw new Error("Resolve item requirements or copy the full item before saving.");
  }
  const { parsed: _parsed, ...snapshot } = gear;
  return { ...profile, totals, equipped: { ...profile.equipped, [slot]: { ...snapshot, stats: { ...gear.stats } } } };
}
