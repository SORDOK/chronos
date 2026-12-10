import { useEffect, useState } from "react";
import { dbStatus, healthCheck, type DbStatus } from "./lib/tauri";
import "./App.css";

type CoreStatus = "idle" | "checking" | "ok" | "preview";

const done = [
  "Каркас Tauri 2 + React 19 + TypeScript",
  "ESLint, Prettier, Vitest и Testing Library",
  "CI для Windows: lint, test, build, clippy",
  "ADR-001: почему Tauri и SQLite",
  "Схема SQLite: заметки, теги, ссылки, ревизии, настройки",
];

const statusText: Record<CoreStatus, string> = {
  idle: "Ядро ещё не проверено",
  checking: "Стучусь в Tauri…",
  ok: "Tauri отвечает: ok",
  preview: "Режим браузера: Tauri недоступен",
};

function App() {
  const [status, setStatus] = useState<CoreStatus>("idle");
  const [db, setDb] = useState<DbStatus | null | undefined>(undefined);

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

  const dbState = db ? "готово" : db === null ? "браузер" : "проверка";
  const dbRole = db ? `${db.tables.length} таблиц` : "данные и поиск";
  const stack = [
    { name: "Tauri 2", role: "нативная оболочка", state: "готово" },
    { name: "React 19", role: "интерфейс", state: "готово" },
    { name: "TypeScript", role: "типы и строгость", state: "готово" },
    { name: "SQLite + FTS5", role: dbRole, state: dbState },
  ];

  async function check() {
    setStatus("checking");
    const result = await healthCheck();
    setStatus(result === "ok" ? "ok" : "preview");
  }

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

        <nav className="nav" aria-label="Основная навигация">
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
          <span>v0.1.0</span>
          <span>вечер 2 / 50</span>
        </div>
      </aside>

      <main className="main">
        <header className="topbar">
          <span className="crumb">
            Рабочее пространство <span>/</span> <strong>Заметки</strong>
          </span>
          <span className="badge">схема</span>
        </header>

        <section className="hero">
          <p className="eyebrow">50 вечеров · 10 циклов · по 2 часа</p>
          <h1>Каркас готов. База заложена.</h1>
          <p className="lede">
            «Хронос» — локальная база знаний с Markdown, графом связей и полнотекстовым поиском.
            Второй вечер — схема SQLite и миграции: заметки, теги, ссылки, ревизии и настройки.
          </p>

          <div className="actions">
            <button
              className="primary"
              type="button"
              onClick={check}
              disabled={status === "checking"}
            >
              {status === "checking" ? "Проверяю…" : "Проверить ядро"}
            </button>
            <span className={`status status-${status}`}>{statusText[status]}</span>
            <span
              className={`status ${
                db ? "status-ok" : db === null ? "status-preview" : "status-checking"
              }`}
            >
              {db
                ? `SQLite: ${db.tables.length} таблиц`
                : db === null
                  ? "SQLite: только в приложении"
                  : "SQLite: проверка…"}
            </span>
          </div>
        </section>

        <section className="cards" aria-label="Стек">
          {stack.map((item) => (
            <article className="card" key={item.name}>
              <div className="card-top">
                <h2>{item.name}</h2>
                <span className={item.state === "готово" ? "pill done" : "pill"}>{item.state}</span>
              </div>
              <p>{item.role}</p>
            </article>
          ))}
        </section>

        <section className="panel">
          <div className="panel-head">
            <h2>Что уже сделано</h2>
            <span>Д2 · вечер 2/5</span>
          </div>
          <ul className="checklist">
            {done.map((item) => (
              <li key={item}>
                <span className="check" aria-hidden="true">
                  ✓
                </span>
                {item}
              </li>
            ))}
          </ul>
        </section>

        <section className="next">
          <h2>Следующие шаги</h2>
          <ol>
            <li>CRUD заметок и автосохранение</li>
            <li>CodeMirror 6 и Markdown-превью</li>
            <li>Теги и полнотекстовый поиск</li>
          </ol>
        </section>
      </main>
    </div>
  );
}

export default App;
