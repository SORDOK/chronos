import { invoke } from "@tauri-apps/api/core";

export async function healthCheck(): Promise<string> {
  try {
    return await invoke<string>("health_check");
  } catch {
    return "preview";
  }
}
