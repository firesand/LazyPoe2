import { beforeEach, describe, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { emptyProfile, statLabels, type GearProfile } from "./item/gear";
import {
  amount, deltaClass, getGearProfile, onGearProfileChange, priorityRows,
  profileDraft, saveGearProfile, setMeasurement, slotName,
} from "./gear-profile";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn() }));

beforeEach(() => { vi.clearAllMocks(); });

describe("local gear profile", () => {
  it("initializes a missing profile without writing over an unreadable one", async () => {
    vi.mocked(invoke).mockResolvedValueOnce(null).mockResolvedValueOnce({ version: 10 });
    expect(await getGearProfile()).toEqual(emptyProfile());
    await expect(getGearProfile()).rejects.toThrow("Invalid gear profile");
    expect(vi.mocked(invoke).mock.calls.map(([command]) => command)).toEqual(["get_gear_profile", "get_gear_profile"]);
  });

  it("keeps unsaved edits out of the comparison, including blank and zero values", () => {
    const original = emptyProfile();
    original.totals.I = { cold: 31, dex: 30 };
    original.totals.II = { cold: 23, str: 43 };
    original.minimums.dex = 25;
    original.equipped.ring1 = { name: "Test Ring", stats: { cold: 5 } };
    const edit = profileDraft(original);
    setMeasurement(edit.totals.I, "cold", "0");
    setMeasurement(edit.totals.II, "cold", "-14");
    setMeasurement(edit.totals.I, "dex", "");
    setMeasurement(edit.minimums, "dex", "30");
    setMeasurement(edit, "level", "22");
    expect(edit.totals).toEqual({ I: { cold: 0 }, II: { cold: -14, str: 43 } });
    expect(edit.level).toBe(22);
    expect(edit.minimums.dex).toBe(30);
    expect(edit.equipped.ring1).toEqual(original.equipped.ring1);
    expect(original.totals.I).toEqual({ cold: 31, dex: 30 });
    expect(original.totals.II).toEqual({ cold: 23, str: 43 });
    expect(original.minimums.dex).toBe(25);
  });

  it("rejects bad inputs before IPC and surfaces write failures", async () => {
    await expect(saveGearProfile({ ...emptyProfile(), level: 101 })).rejects.toThrow();
    expect(invoke).not.toHaveBeenCalled();
    const profile = emptyProfile();
    vi.mocked(invoke).mockRejectedValueOnce(new Error("Read-only filesystem"));
    await expect(saveGearProfile(profile)).rejects.toThrow("Read-only filesystem");
    expect(invoke).toHaveBeenCalledWith("save_gear_profile", { profile });
  });

  it("refreshes the other window only for valid events and returns the cleanup function", async () => {
    const unlisten = vi.fn();
    vi.mocked(listen).mockResolvedValueOnce(unlisten);
    const update = vi.fn<(p: GearProfile) => void>();
    const stop = await onGearProfileChange(update);
    const [event, handle] = vi.mocked(listen).mock.calls[0];
    expect(event).toBe("gear-profile-changed");
    handle({ id: 1, event, payload: {} });
    expect(update).not.toHaveBeenCalled();
    const profile = { ...emptyProfile(), level: 45 };
    handle({ id: 1, event, payload: profile });
    expect(update).toHaveBeenCalledWith(profile);
    stop();
    expect(unlisten).toHaveBeenCalledOnce();
  });
});

describe("gear overlay", () => {
  it("places hit, DPS, Dexterity and resistance losses inside the four-row preview", () => {
    const rows = [
      { label: statLabels.aps, delta: 0.2 },
      { label: statLabels.physDps, delta: 30 },
      { label: statLabels.physHit, delta: -15 },
      { label: "Cold resistance (%) · II", delta: -12 },
      { label: "Dexterity · II", delta: -5 },
    ];
    expect(priorityRows(rows)).toEqual([rows[1], rows[2], rows[4], rows[3], rows[0]]);
  });

  it("distinguishes weapon sets, ring sides, unknown numbers and harmful increases", () => {
    expect(slotName("twoHand")).toContain("Set I ·");
    expect(slotName("offHand")).toContain("Set II ·");
    expect(slotName("mainHand")).not.toEqual(slotName("offHand"));
    expect(slotName("ring1")).not.toEqual(slotName("ring2"));
    expect([amount(), amount(0), amount(0.116, true), amount(-5, true)]).toEqual(["—", "0", "+0.12", "−5"]);
    expect(deltaClass({ label: statLabels.lifePenalty, delta: 12 })).toBe("loss");
    expect(deltaClass({ label: statLabels.charges, delta: -2 })).toBe("positive");
    expect(deltaClass({ label: statLabels.physHit, delta: -2 })).toBe("loss");
  });
});
