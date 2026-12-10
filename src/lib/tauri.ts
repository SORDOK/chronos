import { invoke } from "@tauri-apps/api/core";

export async function healthCheck(): Promise<string> {
  try {
    return await invoke<string>("health_check");
  } catch {
    return "preview";
  }
}

export type DbStatus = {
  ok: boolean;
  tables: string[];
  path: string;
};

export async function dbStatus(): Promise<DbStatus | null> {
  try {
    return await invoke<DbStatus>("db_status");
  } catch {
    return null;
  }
}
