import { invoke } from "@tauri-apps/api/core";

export type Tag = {
  id: string;
  name: string;
  color: string | null;
  note_count: number;
};

export type NoteTag = {
  note_id: string;
  tag_id: string;
  name: string;
  color: string | null;
};

export async function listTags(): Promise<Tag[]> {
  return invoke<Tag[]>("list_tags");
}

export async function createTag(name: string, color?: string | null): Promise<Tag> {
  return invoke<Tag>("create_tag", { name, color: color ?? null });
}

export async function setTagColor(id: string, color: string | null): Promise<Tag> {
  return invoke<Tag>("set_tag_color", { id, color });
}

export async function renameTag(id: string, name: string): Promise<Tag> {
  return invoke<Tag>("rename_tag", { id, name });
}

export async function deleteTag(id: string): Promise<void> {
  await invoke("delete_tag", { id });
}

export async function listNoteTags(note: string): Promise<Tag[]> {
  return invoke<Tag[]>("list_note_tags", { note });
}

export async function listAllNoteTags(): Promise<NoteTag[]> {
  return invoke<NoteTag[]>("list_all_note_tags");
}

export async function addTagToNote(note: string, tag: string): Promise<void> {
  await invoke("add_tag_to_note", { note, tag });
}

export async function removeTagFromNote(note: string, tag: string): Promise<void> {
  await invoke("remove_tag_from_note", { note, tag });
}
