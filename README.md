# Хронос

**Локальная база знаний с Markdown, графом связей и полнотекстовым поиском.**

> Статус: вечер 7 из 50 · `v0.2.0`. Теги с цветами, фильтр по тегам и мультивыбор работают.

«Хронос» — десктопное приложение для Windows, которое хранит заметки только на вашем компьютере. Без облака, без подписки и без отправки текста на чужие серверы.

![Экран «Хроноса»](docs/screenshots/latest.png)

## Стек

- **Tauri 2** — нативная оболочка и доступ к системе.
- **Rust** — команды, работа с SQLite и файлами.
- **React 19 + TypeScript** — интерфейс.
- **SQLite + FTS5** — хранение и полнотекстовый поиск.
- **CodeMirror 6** — Markdown-редактор.
- **marked + DOMPurify** — превью Markdown.
- **Vitest + Testing Library** — тесты интерфейса.

## Быстрый старт

### Что нужно

- Windows 10/11 с WebView2.
- Node.js 22 или новее.
- Rust stable.
- Visual Studio Build Tools с компонентом «Desktop development with C++» и Windows SDK.

### Запуск

```bash
npm install
npm run tauri dev
```

Только интерфейс в браузере:

```bash
npm run dev
```

## Скрипты

| Команда                 | Что делает                             |
| ----------------------- | -------------------------------------- |
| `npm run dev`           | Vite-сервер для интерфейса             |
| `npm run build`         | TypeScript + production-сборка         |
| `npm run tauri dev`     | Запуск десктопного приложения          |
| `npm run lint`          | ESLint                                 |
| `npm run format`        | Prettier                               |
| `npm run test`          | Vitest                                 |
| `npm run test:coverage` | Покрытие тестами                       |
| `npm run screenshot`    | Обновить `docs/screenshots/latest.png` |
| `npm run check`         | lint + test + build                    |
| `npm run rust:fmt`      | Проверка форматирования Rust           |
| `npm run rust:clippy`   | Clippy с `-D warnings`                 |
| `npm run rust:test`     | Тесты Rust                             |

## Скриншоты

```bash
npm run screenshot
```

Команда запускает приложение, делает снимок окна и перезаписывает `docs/screenshots/latest.png`. Если `chronos.exe` ещё не собран, скрипт соберёт debug-версию сам.

## Структура

```text
chronos/
├── src/                 # React-интерфейс
│   ├── components/      # MarkdownEditor и UI-компоненты
│   ├── lib/             # обёртки над Tauri API
│   └── test/            # настройка Vitest
├── src-tauri/           # Rust-часть и конфигурация Tauri
│   ├── src/             # команды, db.rs и точка входа
│   ├── migrations/      # SQL-миграции
│   └── capabilities/    # разрешения окна
├── docs/
│   ├── adr/             # архитектурные решения
│   ├── devlog/          # ежедневные записи
└── .github/workflows/   # CI
```

## Документация

- [CHANGELOG](CHANGELOG.md)
- [ADR-001: Tauri 2, Rust и SQLite](docs/adr/0001-tauri-sqlite.md)
- [Devlog: день 1](docs/devlog/2026-12-09.md)
- [Devlog: день 2](docs/devlog/2026-12-10.md)
- [Devlog: день 3](docs/devlog/2026-12-11.md)
- [Devlog: день 4](docs/devlog/2026-12-14.md)
- [Devlog: день 5](docs/devlog/2026-12-15.md)
- [Devlog: день 6](docs/devlog/2026-12-17.md)
- [Devlog: день 7](docs/devlog/2026-12-18.md)

## Roadmap

- [x] Каркас Tauri + React + TypeScript
- [x] Линтеры, тесты, CI
- [x] ADR-001
- [x] Схема SQLite и миграции
- [x] CRUD заметок и автосохранение
- [x] Markdown-редактор и превью
- [x] Теги
- [ ] Поиск
- [ ] Wiki-ссылки и backlinks
- [ ] Граф заметок
- [ ] Ежедневные заметки и шаблоны
- [ ] Ревизии и diff
- [ ] Экспорт и импорт Obsidian
- [ ] Установщик и v1.0

## Принципы

- Local-first: данные принадлежат пользователю.
- Один вечер — один вертикальный срез.
- Каждый рабочий вечер заканчивается тестом, devlog, свежим скриншотом и коммитом.
- `npm run screenshot` перезаписывает `docs/screenshots/latest.png`; файл всегда отражает текущее состояние.
- Выходные — без коммитов.
