import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { MarkdownEditor } from "./components/MarkdownEditor";
import { renderMarkdown } from "./lib/markdown";
import { createNote, deleteNote, listNotes, updateNote, type Note } from "./lib/notes";
import {
  addTagToNote,
  createTag,
  deleteTag,
  listAllNoteTags,
  listTags,
  removeTagFromNote,
  renameTag,
  setTagColor,
  type NoteTag,
  type Tag,
} from "./lib/tags";
import { dbStatus, type DbStatus } from "./lib/tauri";
import "./App.css";

type SaveState = "idle" | "saving" | "saved" | "error";

const WELCOME_TITLE = "Добро пожаловать";
const WELCOME_CONTENT = [
  "# Добро пожаловать в «Хронос»",
  "",
  "Это первая заметка в локальной базе знаний.",
  "",
  "## Что уже работает",
  "- заметки создаются и удаляются;",
  "- текст сохраняется автоматически через 500 мс;",
  "- **Markdown** редактируется слева и рендерится справа.",
  "",
  "## Дальше",
  "Теги, wiki-ссылки, граф и полнотекстовый поиск.",
].join("\n");

function formatDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }

  return date.toLocaleString("ru-RU", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function preview(value: string) {
  const text = value.replace(/\s+/g, " ").trim();
  if (!text) {
    return "Пустая заметка";
  }
  return text.length > 72 ? `${text.slice(0, 72)}…` : text;
}

function groupNoteTags(links: NoteTag[]): Record<string, Tag[]> {
  const map: Record<string, Tag[]> = {};

  for (const link of links) {
    const list = (map[link.note_id] ??= []);
    list.push({
      id: link.tag_id,
      name: link.name,
      color: link.color,
      note_count: 0,
    });
  }

  return map;
}

const TAG_COLORS = ["#a78bfa", "#22d3ee", "#34d399", "#fbbf24", "#fb7185", "#f472b6"];

function nextTagColor(current: string | null): string | null {
  if (!current) {
    return TAG_COLORS[0];
  }

  const index = TAG_COLORS.indexOf(current.toLowerCase());
  if (index === -1 || index === TAG_COLORS.length - 1) {
    return null;
  }

  return TAG_COLORS[index + 1];
}

function tagChipStyle(color?: string | null): CSSProperties | undefined {
  if (!color) {
    return undefined;
  }

  return {
    borderColor: `${color}66`,
    backgroundColor: `${color}1f`,
    color,
  };
}

async function seedWelcomeTags(noteId: string) {
  try {
    const existing = await listTags();
    const welcomeTags: Array<[string, string]> = [
      ["заметки", "#a78bfa"],
      ["markdown", "#22d3ee"],
    ];

    for (const [name, color] of welcomeTags) {
      const tag =
        existing.find((item) => item.name.toLowerCase() === name) ?? (await createTag(name, color));
      await addTagToNote(noteId, tag.id);
    }
  } catch {
    // Теги не критичны для приветственной заметки.
  }
}

function App() {
  const [notes, setNotes] = useState<Note[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState({ title: "", content: "" });
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [filter, setFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [db, setDb] = useState<DbStatus | null | undefined>(undefined);
  const [allTags, setAllTags] = useState<Tag[]>([]);
  const [noteTagMap, setNoteTagMap] = useState<Record<string, Tag[]>>({});
  const [tagInput, setTagInput] = useState("");
  const [tagError, setTagError] = useState<string | null>(null);
  const [activeTagIds, setActiveTagIds] = useState<string[]>([]);
  const saveTimer = useRef<number | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        let loaded = await listNotes();

        if (loaded.length === 0) {
          const welcome = await createNote(WELCOME_TITLE);
          const withContent = await updateNote(welcome.id, WELCOME_TITLE, WELCOME_CONTENT);
          await seedWelcomeTags(withContent.id);
          loaded = [withContent];
        }

        if (!cancelled) {
          setNotes(loaded);
          setSelectedId(loaded[0].id);
          setDraft({ title: loaded[0].title, content: loaded[0].content });
          setSaveState("saved");
        }

        try {
          const [tags, links] = await Promise.all([listTags(), listAllNoteTags()]);
          if (!cancelled) {
            setAllTags(tags);
            setNoteTagMap(groupNoteTags(links));
            setActiveTagIds((prev) => prev.filter((id) => tags.some((tag) => tag.id === id)));
          }
        } catch {
          // В браузерном превью теги недоступны.
        }
      } catch {
        if (!cancelled) {
          setError("Не удалось загрузить заметки. Запустите приложение через Tauri.");
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    load();

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;

    dbStatus().then((result) => {
      if (!cancelled) {
        setDb(result);
      }
    });

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(
    () => () => {
      if (saveTimer.current !== null) {
        window.clearTimeout(saveTimer.current);
      }
    },
    [],
  );

  const selectedNote = notes.find((note) => note.id === selectedId) ?? null;
  const selectedTags = selectedId ? (noteTagMap[selectedId] ?? []) : [];
  const previewHtml = useMemo(() => renderMarkdown(draft.content), [draft.content]);

  const normalizedFilter = filter.trim().toLowerCase();
  const tagFilteredNotes =
    activeTagIds.length === 0
      ? notes
      : notes.filter((note) => {
          const noteTagIds = (noteTagMap[note.id] ?? []).map((tag) => tag.id);
          return activeTagIds.every((id) => noteTagIds.includes(id));
        });

  const visibleNotes = normalizedFilter
    ? tagFilteredNotes.filter((note) =>
        `${note.title}\n${note.content}`.toLowerCase().includes(normalizedFilter),
      )
    : tagFilteredNotes;

  const trimmedContent = draft.content.trim();
  const wordCount = trimmedContent ? trimmedContent.split(/\s+/).length : 0;
  const charCount = draft.content.length;

  function selectNote(note: Note) {
    setSelectedId(note.id);
    setDraft({ title: note.title, content: note.content });
    setSaveState("saved");
  }

  async function persist(id: string, title: string, content: string) {
    try {
      const updated = await updateNote(id, title, content);
      setNotes((prev) => prev.map((note) => (note.id === updated.id ? updated : note)));
      setSaveState("saved");
    } catch {
      setSaveState("error");
    }
  }

  function scheduleSave(id: string, title: string, content: string) {
    setSaveState("saving");

    if (saveTimer.current !== null) {
      window.clearTimeout(saveTimer.current);
    }

    saveTimer.current = window.setTimeout(() => {
      void persist(id, title, content);
    }, 500);
  }

  function saveNow() {
    if (!selectedId) {
      return;
    }

    if (saveTimer.current !== null) {
      window.clearTimeout(saveTimer.current);
      saveTimer.current = null;
    }

    setSaveState("saving");
    void persist(selectedId, draft.title, draft.content);
  }

  function changeTitle(value: string) {
    if (!selectedId) {
      return;
    }

    const next = { ...draft, title: value };
    setDraft(next);
    scheduleSave(selectedId, next.title, next.content);
  }

  function changeContent(value: string) {
    if (!selectedId) {
      return;
    }

    const next = { ...draft, content: value };
    setDraft(next);
    scheduleSave(selectedId, next.title, next.content);
  }

  async function createNew() {
    try {
      const note = await createNote();
      setNotes((prev) => [note, ...prev]);
      setFilter("");
      setActiveTagIds([]);
      setSelectedId(note.id);
      setDraft({ title: note.title, content: note.content });
      setSaveState("saved");
      setError(null);
    } catch {
      setSaveState("error");
    }
  }

  async function removeSelected() {
    if (!selectedId) {
      return;
    }

    if (!window.confirm("Удалить заметку?")) {
      return;
    }

    if (saveTimer.current !== null) {
      window.clearTimeout(saveTimer.current);
      saveTimer.current = null;
    }

    try {
      await deleteNote(selectedId);
      const next = notes.filter((note) => note.id !== selectedId);
      const nextSelected = next[0] ?? null;

      setNotes(next);
      setSelectedId(nextSelected?.id ?? null);
      setDraft(
        nextSelected
          ? { title: nextSelected.title, content: nextSelected.content }
          : { title: "", content: "" },
      );
      setSaveState("saved");
    } catch {
      setSaveState("error");
    }
  }

  async function refreshTags() {
    try {
      const [tags, links] = await Promise.all([listTags(), listAllNoteTags()]);
      setAllTags(tags);
      setNoteTagMap(groupNoteTags(links));
      setActiveTagIds((prev) => prev.filter((id) => tags.some((tag) => tag.id === id)));
    } catch {
      // В браузерном превью теги недоступны.
    }
  }

  function toggleTagFilter(tagId: string) {
    setActiveTagIds((prev) =>
      prev.includes(tagId) ? prev.filter((id) => id !== tagId) : [...prev, tagId],
    );
  }

  async function cycleTagColor(tag: Tag) {
    setTagError(null);
    try {
      await setTagColor(tag.id, nextTagColor(tag.color));
      await refreshTags();
    } catch (error) {
      setTagError(typeof error === "string" ? error : "Не удалось изменить цвет тега");
    }
  }

  async function addTagFromInput() {
    const name = tagInput.trim();
    if (!name || !selectedId) {
      return;
    }

    setTagError(null);
    try {
      const existing = allTags.find((tag) => tag.name.toLowerCase() === name.toLowerCase());
      const tag = existing ?? (await createTag(name));
      await addTagToNote(selectedId, tag.id);
      setTagInput("");
      await refreshTags();
    } catch (error) {
      setTagError(typeof error === "string" ? error : "Не удалось добавить тег");
    }
  }

  async function removeTag(tagId: string) {
    if (!selectedId) {
      return;
    }

    setTagError(null);
    try {
      await removeTagFromNote(selectedId, tagId);
      await refreshTags();
    } catch {
      setTagError("Не удалось снять тег");
    }
  }

  async function renameTagGlobally(tag: Tag) {
    const nextName = window.prompt("Новое имя тега", tag.name)?.trim();
    if (!nextName || nextName === tag.name) {
      return;
    }

    setTagError(null);
    try {
      await renameTag(tag.id, nextName);
      await refreshTags();
    } catch (error) {
      setTagError(typeof error === "string" ? error : "Не удалось переименовать тег");
    }
  }

  async function deleteTagGlobally(tag: Tag) {
    if (!window.confirm(`Удалить тег «${tag.name}» у всех заметок?`)) {
      return;
    }

    setTagError(null);
    try {
      await deleteTag(tag.id);
      setActiveTagIds((prev) => prev.filter((id) => id !== tag.id));
      await refreshTags();
    } catch {
      setTagError("Не удалось удалить тег");
    }
  }

  const createNewRef = useRef(createNew);

  useEffect(() => {
    createNewRef.current = createNew;
  });

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "n") {
        event.preventDefault();
        createNewRef.current();
      }
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const saveLabel: Record<SaveState, string> = {
    idle: "Автосохранение",
    saving: "Сохранение…",
    saved: "Сохранено",
    error: "Ошибка сохранения",
  };

  const dbLabel = db
    ? `SQLite: ${db.tables.length} таблиц`
    : db === null
      ? "SQLite: только в приложении"
      : "SQLite: проверка…";

  return (
    <div className="app">
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-mark">Х</span>
          <div className="brand-text">
            <strong>Хронос</strong>
            <span>local-first notes</span>
          </div>
        </div>

        <button className="new-note" type="button" onClick={createNew}>
          + Новая заметка
        </button>

        <input
          className="filter-input"
          value={filter}
          onChange={(event) => setFilter(event.currentTarget.value)}
          placeholder="Фильтр по заметкам"
          aria-label="Фильтр по заметкам"
        />

        {activeTagIds.length > 0 && (
          <div className="active-filters">
            <span>Фильтр по тегам: {activeTagIds.length}</span>
            <button type="button" onClick={() => setActiveTagIds([])}>
              Сбросить
            </button>
          </div>
        )}

        <div className="note-list" aria-label="Список заметок">
          {loading && <p className="list-hint">Загрузка…</p>}
          {!loading && notes.length === 0 && <p className="list-hint">Пока нет заметок</p>}
          {!loading && notes.length > 0 && visibleNotes.length === 0 && (
            <p className="list-hint">Ничего не найдено</p>
          )}
          {visibleNotes.map((note) => (
            <button
              key={note.id}
              className={`note-item ${note.id === selectedId ? "active" : ""}`}
              type="button"
              onClick={() => selectNote(note)}
            >
              <strong>{note.title.trim() || "Без названия"}</strong>
              <span className="note-preview">{preview(note.content)}</span>
              {(noteTagMap[note.id] ?? []).length > 0 && (
                <span className="note-tags">
                  {(noteTagMap[note.id] ?? []).slice(0, 3).map((tag) => (
                    <span
                      className="tag-chip tag-chip-mini"
                      key={tag.id}
                      style={tagChipStyle(tag.color)}
                    >
                      {tag.name}
                    </span>
                  ))}
                  {(noteTagMap[note.id] ?? []).length > 3 && (
                    <span className="tag-more">+{(noteTagMap[note.id] ?? []).length - 3}</span>
                  )}
                </span>
              )}
              <time>{formatDate(note.updated_at)}</time>
            </button>
          ))}
        </div>

        <section className="tag-panel" aria-label="Все теги">
          <div className="tag-panel-head">
            <span>Теги</span>
            <span>{allTags.length}</span>
          </div>
          <div className="tag-panel-list">
            {allTags.length === 0 && <span className="list-hint">Пока нет тегов</span>}
            {allTags.map((tag) => {
              const isActive = activeTagIds.includes(tag.id);
              return (
                <span
                  className={`tag-chip tag-chip-small ${isActive ? "tag-chip-active" : ""}`}
                  key={tag.id}
                  style={tagChipStyle(tag.color)}
                >
                  <button
                    type="button"
                    className="tag-filter-button"
                    onClick={() => toggleTagFilter(tag.id)}
                    aria-label={`Фильтр по тегу ${tag.name}`}
                    aria-pressed={isActive}
                    title="Фильтровать по тегу"
                  >
                    {tag.name}
                    <em>{tag.note_count}</em>
                  </button>
                  <button
                    type="button"
                    className="tag-color-button"
                    style={{
                      backgroundColor: tag.color ?? "transparent",
                      borderColor: tag.color ?? "#64748b",
                    }}
                    onClick={() => void cycleTagColor(tag)}
                    aria-label={`Сменить цвет тега ${tag.name}`}
                    title="Сменить цвет"
                  />
                  <button
                    type="button"
                    onClick={() => void renameTagGlobally(tag)}
                    aria-label={`Переименовать тег ${tag.name}`}
                    title="Переименовать"
                  >
                    ✎
                  </button>
                  <button
                    type="button"
                    onClick={() => void deleteTagGlobally(tag)}
                    aria-label={`Удалить тег ${tag.name}`}
                    title="Удалить"
                  >
                    ×
                  </button>
                </span>
              );
            })}
          </div>
        </section>

        <nav className="nav" aria-label="Разделы">
          <button className="nav-item active" type="button">
            Заметки
          </button>
          <button className="nav-item" type="button" disabled>
            Граф
          </button>
          <button className="nav-item" type="button" disabled>
            Поиск
          </button>
          <button className="nav-item" type="button" disabled>
            Настройки
          </button>
        </nav>

        <div className="sidebar-foot">
          <span>v0.2.0</span>
          <span>вечер 7 / 50</span>
        </div>
      </aside>

      <main className="main">
        <header className="topbar">
          <span className="crumb">
            Рабочее пространство <span>/</span> <strong>Заметки</strong>
          </span>
          <span className={`save-pill save-${saveState}`}>{saveLabel[saveState]}</span>
        </header>

        {error && <div className="error-banner">{error}</div>}

        {selectedNote ? (
          <section className="editor">
            <div className="editor-head">
              <input
                className="title-input"
                value={draft.title}
                onChange={(event) => changeTitle(event.currentTarget.value)}
                placeholder="Заголовок"
                aria-label="Заголовок заметки"
              />
              <button className="danger" type="button" onClick={removeSelected}>
                Удалить
              </button>
            </div>

            <div className="tag-bar">
              <div className="tag-chips">
                {selectedTags.length === 0 && <span className="tag-empty">Без тегов</span>}
                {selectedTags.map((tag) => (
                  <span className="tag-chip" key={tag.id} style={tagChipStyle(tag.color)}>
                    {tag.name}
                    <button
                      type="button"
                      onClick={() => void removeTag(tag.id)}
                      aria-label={`Снять тег ${tag.name}`}
                      title="Снять тег"
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
              <div className="tag-add">
                <input
                  value={tagInput}
                  onChange={(event) => setTagInput(event.currentTarget.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      void addTagFromInput();
                    }
                  }}
                  placeholder="Добавить тег…"
                  aria-label="Добавить тег"
                />
                <button
                  type="button"
                  onClick={() => void addTagFromInput()}
                  aria-label="Применить тег"
                  title="Применить тег"
                >
                  +
                </button>
              </div>
              {tagError && <span className="tag-error">{tagError}</span>}
            </div>

            <div className="editor-body">
              <div className="editor-pane">
                <MarkdownEditor value={draft.content} onChange={changeContent} onSave={saveNow} />
              </div>
              <div className="preview-pane">
                {draft.content.trim() ? (
                  <article
                    className="preview"
                    // HTML уже очищен DOMPurify внутри renderMarkdown.
                    dangerouslySetInnerHTML={{ __html: previewHtml }}
                  />
                ) : (
                  <p className="preview-empty">Превью появится, когда вы начнёте писать.</p>
                )}
              </div>
            </div>

            <footer className="editor-foot">
              <span>Обновлено: {formatDate(selectedNote.updated_at)}</span>
              <span>
                {wordCount} слов · {charCount} символов
              </span>
              <span>{dbLabel}</span>
            </footer>
          </section>
        ) : (
          <section className="empty-state">
            <p className="eyebrow">50 вечеров · 10 циклов · по 2 часа</p>
            <h1>{loading ? "Загружаем заметки…" : "Заметок пока нет"}</h1>
            <p>Создайте первую заметку — дальше «Хронос» будет сохранять её автоматически.</p>
            {!loading && (
              <button className="primary" type="button" onClick={createNew}>
                Создать заметку
              </button>
            )}
          </section>
        )}
      </main>
    </div>
  );
}

export default App;
