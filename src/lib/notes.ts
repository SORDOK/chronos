import { invoke } from "@tauri-apps/api/core";

export type Note = {
  id: string;
  title: string;
  content: string;
  created_at: string;
  updated_at: string;
  pinned: boolean;
  archived: boolean;
};

export async function listNotes(): Promise<Note[]> {
  return invoke<Note[]>("list_notes");
}

export async function createNote(title?: string): Promise<Note> {
  return invoke<Note>("create_note", { title: title ?? null });
}

export async function getNote(id: string): Promise<Note> {
  return invoke<Note>("get_note", { id });
}

export async function updateNote(id: string, title: string, content: string): Promise<Note> {
  return invoke<Note>("update_note", { id, title, content });
}

export async function deleteNote(id: string): Promise<void> {
  await invoke("delete_note", { id });
}
