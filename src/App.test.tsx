import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createNote, deleteNote, listNotes, updateNote } from "./lib/notes";
import App from "./App";

vi.mock("./lib/notes", () => ({
  listNotes: vi.fn(),
  createNote: vi.fn(),
  getNote: vi.fn(),
  updateNote: vi.fn(),
  deleteNote: vi.fn(),
}));

vi.mock("./components/MarkdownEditor", () => ({
  MarkdownEditor: () => null,
}));

const firstNote = {
  id: "n1",
  title: "Первая заметка",
  content: "Текст заметки",
  created_at: "2026-12-11T10:00:00Z",
  updated_at: "2026-12-11T10:00:00Z",
  pinned: false,
  archived: false,
};

describe("App", () => {
  beforeEach(() => {
    vi.mocked(listNotes).mockReset();
    vi.mocked(createNote).mockReset();
    vi.mocked(updateNote).mockReset();
    vi.mocked(deleteNote).mockReset();
  });

  it("shows the loaded note in the editor", async () => {
    vi.mocked(listNotes).mockResolvedValue([firstNote]);

    render(<App />);

    expect(await screen.findByDisplayValue("Первая заметка")).toBeInTheDocument();
    expect(screen.getByText("Текст заметки", { selector: ".preview p" })).toBeInTheDocument();
    expect(screen.getByText("вечер 5 / 50")).toBeInTheDocument();
  });

  it("creates a new note", async () => {
    vi.mocked(listNotes).mockResolvedValue([firstNote]);
    vi.mocked(createNote).mockResolvedValue({
      ...firstNote,
      id: "n2",
      title: "Без названия",
      content: "",
    });
    const user = userEvent.setup();

    render(<App />);
    await screen.findByDisplayValue("Первая заметка");
    await user.click(screen.getByRole("button", { name: /новая заметка/i }));

    expect(createNote).toHaveBeenCalled();
    expect(await screen.findByDisplayValue("Без названия")).toBeInTheDocument();
  });

  it("autosaves title changes after debounce", async () => {
    vi.mocked(listNotes).mockResolvedValue([firstNote]);
    vi.mocked(updateNote).mockResolvedValue({ ...firstNote, title: "Новая" });

    render(<App />);
    const titleInput = await screen.findByDisplayValue("Первая заметка");

    vi.useFakeTimers();
    try {
      fireEvent.change(titleInput, { target: { value: "Новая" } });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(600);
      });

      expect(updateNote).toHaveBeenCalledWith("n1", "Новая", "Текст заметки");
    } finally {
      vi.useRealTimers();
    }
  });

  it("deletes the selected note", async () => {
    vi.mocked(listNotes).mockResolvedValue([firstNote]);
    vi.mocked(deleteNote).mockResolvedValue(undefined);
    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(true);
    const user = userEvent.setup();

    try {
      render(<App />);
      await screen.findByDisplayValue("Первая заметка");
      await user.click(screen.getByRole("button", { name: /удалить/i }));

      expect(deleteNote).toHaveBeenCalledWith("n1");
      expect(await screen.findByText("Заметок пока нет")).toBeInTheDocument();
    } finally {
      confirmSpy.mockRestore();
    }
  });
});
