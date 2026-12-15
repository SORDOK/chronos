import { useEffect, useMemo, useRef, useState } from "react";
import { MarkdownEditor } from "./components/MarkdownEditor";
import { renderMarkdown } from "./lib/markdown";
import { createNote, deleteNote, listNotes, updateNote, type Note } from "./lib/notes";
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

function App() {
  const [notes, setNotes] = useState<Note[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState({ title: "", content: "" });
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [filter, setFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [db, setDb] = useState<DbStatus | null | undefined>(undefined);
  const saveTimer = useRef<number | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        let loaded = await listNotes();

        if (loaded.length === 0) {
          const welcome = await createNote(WELCOME_TITLE);
          const withContent = await updateNote(welcome.id, WELCOME_TITLE, WELCOME_CONTENT);
          loaded = [withContent];
        }

        if (!cancelled) {
          setNotes(loaded);
          setSelectedId(loaded[0].id);
          setDraft({ title: loaded[0].title, content: loaded[0].content });
          setSaveState("saved");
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
  const previewHtml = useMemo(() => renderMarkdown(draft.content), [draft.content]);

  const normalizedFilter = filter.trim().toLowerCase();
  const visibleNotes = normalizedFilter
    ? notes.filter((note) =>
        `${note.title}\n${note.content}`.toLowerCase().includes(normalizedFilter),
      )
    : notes;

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
              <span>{preview(note.content)}</span>
              <time>{formatDate(note.updated_at)}</time>
            </button>
          ))}
        </div>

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
          <span>вечер 5 / 50</span>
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
