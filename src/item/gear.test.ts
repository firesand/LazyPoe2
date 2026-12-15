import { describe, expect, it } from "vitest";
import bundled from "../data/mod-data.json";
import boots from "./fixtures/rare-boots.txt?raw";
import gloves from "./fixtures/rare-gloves.txt?raw";
import sword from "./fixtures/magic-sword.txt?raw";
import crossbow from "./fixtures/rare-crossbow.txt?raw";
import flask from "./fixtures/normal-flask.txt?raw";
import { familyChances, familyKey, formatChance } from "./chances";
import { resolveFrench } from "./french";
import { compareGear, emptyProfile, equipGear, gearSlots, parseGear, toGearItem, validateProfile,
  type GearItem, type GearProfile, type GearSlot } from "./gear";
import { parseItem } from "./parser";
import { possibleMods, type ModData } from "./possible-mods";

const data = bundled as unknown as ModData;
const simple = (text: string) => text.replace(/\r/g, "").split("\n").filter(line => !line.startsWith("{")).join("\n");
const read = (text: string) => parseGear(text)!;
const ring = [
  "Item Class: Rings", "Rarity: Rare", "Test jewel", "Ruby Ring", "--------",
  "Requires: Level 12", "--------", "Item Level: 26", "--------",
  '+15(10-20)% to Fire Resistance (implicit)', "--------",
  "+18 to maximum Life", "+3 to all Attributes", "+6 to Strength and Dexterity",
  "+10% to Cold and Chaos Resistances", "+4% to all Elemental Resistances",
  "Adds 2 to 8 Physical Damage to Attacks",
].join("\n");
const oneHand = [
  "Item Class: One Hand Swords", "Rarity: Magic", "Polished Scimitar", "--------",
  "Physical Damage: 21-39 (augmented)", "Attacks per Second: 1.50", "--------",
  "Requires: Level 16, 16 Str, 21 Dex", "--------", "Item Level: 20", "--------",
  '{ Prefix Modifier "Polished" (Tier: 10) — Physical, Attack }',
  "Adds 7(5-8) to 16(12-16) Physical Damage",
].join("\n");
const item = (stats: GearItem["stats"], itemClass = "Boots"): GearItem => ({ stats, itemClass, name: "Sample" });
function profile(): GearProfile {
  const p = emptyProfile();
  p.level = 50;
  p.totals.I = { dex: 46, str: 52, int: 32, life: 610, cold: 74, lightning: 26, fire: 81, chaos: 0, spirit: 75 };
  p.totals.II = { ...p.totals.I, dex: 34 };
  p.minimums = { dex: 25, str: 35, int: 20, spirit: 60 };
  p.equipped = {
    twoHand: item({ physHit: 50, physDps: 75, aps: 1.5, dex: 12 }, "Two Hand Swords"),
    mainHand: item({ physHit: 40, physDps: 60, aps: 1.5 }, "One Hand Swords"),
    offHand: item({ physHit: 20, physDps: 30, aps: 1.5 }, "One Hand Swords"),
    boots: item({ dex: 10, life: 30, cold: 10 }),
    body: item({ spirit: 50 }, "Body Armours"),
    ring1: item({ str: 6, fire: 5 }, "Rings"),
    ring2: item({ str: 13, int: 12 }, "Rings"),
  };
  return p;
}

describe("equipment clipboard", () => {
  it("reads the printed hit and rate, without reapplying local affixes", () => {
    const parsed = read(oneHand);
    expect(parsed).toMatchObject({ stats: { physHit: 30, physDps: 45, aps: 1.5 }, partial: false,
      requirements: { str: 16, dex: 21, level: 16 } });
    expect(gearSlots(parsed)).toEqual(["mainHand", "offHand"]);
    const twoHand = read(sword);
    expect(gearSlots(twoHand)).toEqual(["twoHand"]);
    expect(twoHand.stats.physDps).toBeCloseTo(70.15);
    expect(twoHand.stats.meleeLevels).toBe(3);
    expect(twoHand.stats.physHit).toBe(61);
  });

  it.each([sword, boots, gloves, oneHand])("normal copy matches advanced stats (%#)", text => {
    const plain = read(simple(text).replace(/\n/g, "\r\n"));
    expect(plain.partial).toBe(false);
    expect(plain.stats).toEqual(read(text).stats);
    expect(toGearItem(parseItem(text)!)).toEqual(read(text));
  });

  it("counts runes, hybrid life and explicit modifiers just once", () => {
    expect(read(gloves).stats).toEqual({ evasion: 402, energyShield: 127, life: 36, lightning: 18, fire: 24 });
    expect(read(boots).stats).toEqual({ evasion: 245, energyShield: 76, fire: 18, life: 108, mana: 77, regen: 17.8, chaos: 23, int: 29 });
    expect(read(ring).stats).toEqual({ dex: 9, str: 9, int: 3, fire: 19, cold: 14, lightning: 4, chaos: 10, life: 18, flatPhysical: 5 });
  });

  it("does not add conditional, maximum-resistance or percentage bonuses as flat stats", () => {
    const x = read(ring + "\n+10% to maximum Fire Resistance\n+2 to Dexterity per Level\n" +
      "+60 to maximum Life while moving\n23% increased maximum Life\n-5% to Cold Resistance");
    expect(x.stats.fire).toBe(19);
    expect(x.stats.dex).toBe(9);
    expect(x.stats.life).toBe(18);
    expect(x.stats.cold).toBe(9);
  });

  it("handles resolved French copies and retains the local name", () => {
    const label = Object.keys(data.fr!.bases).find(k => data.fr!.bases[k] === "Laced Boots")!;
    const text = ["Classe d'objet : Bottes", "Rareté : Rare", "Exemple", label,
      "--------", "Score d'Évasion : 71 (augmenté)", "--------", "Prérequis : Niveau 18, 20 Dex",
      "--------", "Niveau de l'objet : 21", "--------", "+12% à la Résistance au froid (rune)",
      "--------", '+35(30-38) de Vie maximale', "+8 de Dextérité", "15% d'Augmentation de la Vitesse de déplacement",
    ].join("\n");
    const parsed = resolveFrench(parseItem(text)!, data);
    const a = toGearItem(parsed)!;
    expect(a.stats).toEqual({ life: 35, evasion: 71, cold: 12, dex: 8, movement: 15 });
    expect(a.name).toContain(label);
    expect(a.requirements).toEqual({ level: 18, dex: 20 });
    expect(a).toEqual(read(text));
    expect(gearSlots(a)).toEqual(["boots"]);
  });

  it("treats temporary charm effects separately and flags flask drains", () => {
    const mana = read(flask.replace("Rarity: Normal", "Rarity: Magic") +
      "\n--------\nRemoves 15% of Mana Recovered from Life when used");
    expect(mana.stats).toEqual({ recovery: 270, charges: 10, lifePenalty: 15 });
    expect(compareGear(profile(), mana, "manaFlask").warnings.join()).toContain("removes Life");
    const charm = read(["Item Class: Charms", "Rarity: Normal", "Ruby Charm", "--------", "Item Level: 24",
      "--------", "+25% to Fire Resistance", "Used when you take Fire Damage from a Hit"].join("\n"));
    expect(charm.stats.fire).toBeUndefined();
  });

  it("does not treat unrelated text or an incompatible weapon as an upgrade", () => {
    expect(parseGear("other clipboard text")).toBeNull();
    expect(parseGear(crossbow)).toBeNull();
    expect(parseGear("Item Class: Rings\nRarity: Normal")).toBeNull();
    expect(parseGear(oneHand.replace("One Hand Swords", "One Hand Axes"))).toBeNull();
  });

  it.each([
    oneHand.split("Item Level")[0], oneHand.split("{ Prefix")[0],
    oneHand.split("\nAdds")[0], oneHand.replace("Attacks per Second", "Unknown"),
    oneHand.replace("21-39", "missing"), oneHand.replace("21 Dex", "?? Dex"),
    oneHand + "\n--------\nUnidentified (Tier 2)", oneHand + "\n--------\n{ Prefix Modifier",
    oneHand + "\n" + oneHand, oneHand.replace("Level 16, 16 Str, 21 Dex", ""),
    oneHand.split("{ Prefix")[0] + "16% increased Physical Damage (rune)",
  ])("incomplete or unidentified item cannot overwrite a good baseline (%#)", text => {
    const candidate = read(text);
    expect(candidate.partial).toBe(true);
    expect(compareGear(profile(), candidate, "mainHand").canSave).toBe(false);
    expect(() => equipGear(profile(), candidate, "mainHand")).toThrow();
  });
});

describe("comparisons and saved gear", () => {
  it("compares only the selected hand. Physical hit and DPS can disagree", () => {
    const p = profile();
    const a = read(oneHand);
    expect(compareGear(p, a, "mainHand").verdict).toBe("Downgrade");
    expect(compareGear(p, a, "offHand").verdict).toBe("Upgrade");
    expect(compareGear(p, a, "twoHand").verdict).toBe("Blocked");
    expect(compareGear(p, read(sword), "twoHand").verdict).toBe("Trade-off");
    expect(compareGear(p, read(sword), "twoHand").rows).toContainEqual({
      label: "Physical DPS", before: 75, after: expect.closeTo(70.15), delta: -4.85 });
    const updated = equipGear(p, a, "offHand");
    expect(updated.equipped.mainHand).toEqual(p.equipped.mainHand);
    expect(updated.equipped.offHand!.stats.physDps).toBe(45);
    expect(updated.equipped.offHand!.parsed).toBeUndefined();
    expect(updated.equipped).not.toBe(p.equipped);
    expect(p).toEqual(profile());
  });

  it("uses both sets for armour and refuses to disable even a single support", () => {
    const p = profile();
    const swap = item({ movement: 15, life: 50 });
    const report = compareGear(p, swap, "boots");
    expect(report.verdict).toBe("Blocked");
    expect(report.warnings.join()).toContain("Set II needs 25 Dexterity");
    expect(report.warnings.join()).not.toContain("Set I needs");
    expect(report.canSave).toBe(false);
    const changed = equipGear(p, item({ movement: 15, life: 50, dex: 1 }), "boots");
    expect(changed.totals.I).toMatchObject({ dex: 37, life: 630, cold: 64 });
    expect(changed.totals.II).toMatchObject({ dex: 25, life: 630, cold: 64 });
  });

  it("applies a weapon replacement exclusively to its own set", () => {
    const p = profile();
    const after = equipGear(p, read(sword), "twoHand");
    expect(after.totals.I.dex).toBe(34);
    expect(after.totals.II).toEqual(p.totals.II);
    const swap = item({ str: 4, dex: 6 }, "One Hand Swords");
    const dw = equipGear(p, swap, "mainHand");
    expect(dw.totals.I).toEqual(p.totals.I);
    expect(dw.totals.II).toMatchObject({ str: 56, life: 618, dex: 40 });
  });

  it("accounts for capped overflow and Strength's life bonus, and separates both rings", () => {
    const p = profile();
    const left = equipGear(p, read(ring), "ring1");
    const right = equipGear(p, read(ring), "ring2");
    expect(left.totals.I).toMatchObject({ str: 55, life: 634, fire: 95, cold: 88, int: 35 });
    expect(right.totals.II).toMatchObject({ str: 48, life: 620, fire: 100, int: 23 });
    expect(equipGear(left, read(ring), "ring1").totals).toEqual(left.totals);
  });

  it("checks level, another worn item's requirement, own requirements and reserved Spirit", () => {
    const p = profile();
    p.equipped.helmet = { ...item({}, "Helmets"), requirements: { dex: 32 } };
    expect(compareGear(p, item({ dex: 6 }), "boots").warnings.join()).toContain("Helmet");
    expect(compareGear(p, read(boots), "boots").warnings.join()).toContain("level 70");
    const tricky = { ...item({ dex: 12 }), requirements: { dex: 26 } };
    expect(compareGear(p, tricky, "boots").warnings.join()).toContain("this item");
    expect(compareGear(p, item({}, "Body Armours"), "body").warnings.join()).toContain("reservations");
    expect(compareGear(p, item({ int: -5 }, "Rings"), "ring2").warnings.join()).toContain("Intelligence");
  });

  it("first capture leaves totals intact, partial old stats remain unknown", () => {
    const p = profile();
    delete p.equipped.ring1;
    const first = compareGear(p, read(ring), "ring1");
    expect(first.verdict).toBe("Check");
    expect(first.canSave).toBe(true);
    expect(first.rows.every(r => r.delta === undefined)).toBe(true);
    expect(equipGear(p, read(ring), "ring1").totals).toEqual(p.totals);
    p.equipped.ring1 = { name: "Unknown", partial: true, stats: { fire: 6 } };
    const result = compareGear(p, read(ring), "ring1");
    expect(result.verdict).toBe("Check");
    expect(result.rows.find(r => r.label.includes("Strength"))?.after).toBeUndefined();
    expect(equipGear(p, read(ring), "ring1").totals.I).toEqual({ fire: 94 });
  });

  it("missing totals never become zeros", () => {
    const p = profile();
    delete p.totals.II.dex;
    const next = item({ dex: 11, life: 66 });
    expect(compareGear(p, next, "boots").warnings.join()).toContain("II Dexterity");
    expect(equipGear(p, next, "boots").totals.II.dex).toBeUndefined();
  });

  it("checks the schema, numeric values, matching classes and slot names", () => {
    expect(validateProfile(emptyProfile())).toBe(true);
    expect(validateProfile(profile())).toBe(true);
    expect(validateProfile(equipGear(profile(), read(ring), "ring1"))).toBe(true);
    for (const bad of [null, 0, [], {}, { ...profile(), level: 101 }, { ...profile(), minimums: { dex: -1 } },
      { ...profile(), totals: { I: {}, II: { life: NaN } } }, { ...profile(), equipped: { boots: { stats: {} } } },
      { ...profile(), equipped: { foo: item({}) } }, { ...profile(), equipped: { ring2: item({}) } },
      { ...profile(), equipped: { boots: read(boots) } }]) expect(validateProfile(bad)).toBe(false);
  });
});

describe("craft recommendations", () => {
  function craft(text: string, slot: GearSlot = "mainHand", mods: ModData = data) {
    return compareGear(profile(), read(text), slot, mods, true).craft.join(" ");
  }
  it("restricts an Augment to the vacant side and includes approximate family odds", () => {
    const result = craft(oneHand);
    expect(result).toContain("Orb of Augmentation");
    expect(result).toContain("0 prefix, 1 suffix");
    expect(result).not.toContain("increased Physical Damage");
    expect(result).toContain("Attack Speed");
    expect(result).toMatch(/~[\d<]/);
    expect(result).toBe(craft(oneHand));
  });
  it("distinguishes a promising test from a weak base and a blocked item", () => {
    expect(craft(oneHand)).toContain("Skip this craft");
    expect(craft(oneHand, "offHand")).toContain("Try one Orb of Augmentation");
    const blocked = craft(oneHand.replace("Level 16,", "Level 62,"), "offHand");
    expect(blocked).toContain("Defer spending");
    expect(blocked).toContain("1 suffix");
    expect(blocked).not.toContain("Try one");
    expect(craft(oneHand.replace("21 Dex", "56 Dex"), "offHand")).toContain("Defer spending");
    const rare = oneHand.replace("Rarity: Magic\nPolished Scimitar", "Rarity: Rare\nTest\nScimitar");
    expect(craft(rare, "offHand")).toContain("only if you plan to keep it");
  });
  it("offers a Regal for full magic equipment and excludes existing families", () => {
    expect(craft(sword, "twoHand")).toContain("Regal Orb");
    expect(craft(sword, "twoHand")).not.toContain("Level of all Melee Skills");
    const rare = oneHand.replace("Rarity: Magic\nPolished Scimitar", "Rarity: Rare\nTest\nScimitar");
    expect(craft(rare)).toContain("Exalted Orb");
    expect(craft(rare)).not.toMatch(/Adds .* Physical Damage/);
    expect(craft(rare)).toContain("increased Physical Damage");
  });
  it("matches ItemView's known chances for a full magic sword with some missing weights", () => {
    const pool = possibleMods(parseItem(sword)!, data)!;
    const odds = familyChances([...pool.prefixes, ...pool.suffixes])!;
    const physical = pool.prefixes.find(f => f.type === "LocalPhysicalDamage")!;
    const chance = odds.families.get(familyKey(physical))!.chance!;
    const advice = craft(sword, "twoHand");
    expect(advice).toContain(formatChance(chance));
    expect(advice).toContain("weights from other bases");
    if (odds.incomplete) expect(advice).toContain("known weights only");
    expect(advice).not.toContain("Odds unknown");
  });
  it("hides experimental chances and their caveats by default and when disabled", () => {
    const gear = read(sword);
    const defaults = compareGear(profile(), gear, "twoHand").craft;
    expect(defaults).toEqual(compareGear(profile(), gear, "twoHand", data, false).craft);
    expect(defaults.join(" ")).toContain("Regal Orb");
    expect(defaults.join(" ")).toContain("Physical Damage");
    expect(defaults.join(" ")).not.toMatch(/~|≥|\(\?\)|odds|weights|chance/i);
  });
  it("respects rarity limits including no rare flasks", () => {
    expect(craft(flask, "manaFlask")).toContain("Orb of Transmutation");
    expect(craft(gloves, "gloves")).toContain("No open affixes");
    const full = flask.replace("Rarity: Normal", "Rarity: Magic") +
      '\n--------\n{ Prefix Modifier "Test" }\n10% increased Recovery rate\n{ Suffix Modifier "Test" }\n10% increased Charges gained';
    expect(craft(full, "manaFlask")).toContain("No open affixes");
  });
  it("does not invent weights or ignore missing data", () => {
    expect(craft(oneHand, "mainHand", { ...data, weights: undefined })).toContain("Odds unknown");
    expect(craft(oneHand.replace("Polished\"", "Unknown\""))).toContain("Unknown affix");
    expect(craft(oneHand.replace("Scimitar", "Missing Base"))).toContain("Base unavailable");
  });
  it.each(["Sanctified", "Mirrored", "Corrupted", "Unidentified"])("does not offer an orb on %s", status => {
    expect(craft(oneHand + "\n--------\n" + status)).not.toMatch(/Orb|~\d/);
  });
  it("does not guess affix slots on simple copies and uniques", () => {
    expect(craft(simple(oneHand))).toContain("advanced copy");
    expect(craft(oneHand.replace("Rarity: Magic", "Rarity: Unique"))).toContain("Unique item");
  });
});

it("flags every resistance loss without blocking a legal upgrade", () => {
  const p = profile();
  p.equipped.boots = item({ dex: 10, cold: 15, fire: 8, lightning: 11 });
  const report = compareGear(p, item({ dex: 10, life: 40, cold: 7, fire: 12 }), "boots");
  expect(report.warnings).toContain("Resistance loss · cold −8% · lightning −11%");
  expect(report.verdict).toBe("Trade-off");
  expect(report.canSave).toBe(true);
});
