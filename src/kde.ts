import { invoke } from "@tauri-apps/api/core";

export const linux = new URLSearchParams(window.location.search).get("platform") === "linux";

export interface KdeSettings {
  watch: "game" | "manual" | "always";
  monitor: number | null;
  rightSide: boolean;
}

export interface LayerStatus {
  available: boolean;
  monitors: string[];
}

export const layerStatus = () => invoke<LayerStatus>("layer_status");
