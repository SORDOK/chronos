use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::Duration;

use chrono::Utc;
use rusqlite::{Connection, OptionalExtension, params};
use thiserror::Error;
use uuid::Uuid;

refinery::embed_migrations!("migrations");

#[derive(Debug, Error)]
pub enum DbError {
    #[error("sqlite: {0}")]
    Sqlite(#[from] rusqlite::Error),
    #[error("migration: {0}")]
    Migration(#[from] refinery::Error),
    #[error("io: {0}")]
    Io(#[from] std::io::Error),
    #[error("note not found: {0}")]
    NoteNotFound(String),
}

#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct Note {
    pub id: String,
    pub title: String,
    pub content: String,
    pub created_at: String,
    pub updated_at: String,
    pub pinned: bool,
    pub archived: bool,
}

pub struct Db {
    conn: Mutex<Connection>,
    path: PathBuf,
}

impl Db {
    pub fn open(path: &Path) -> Result<Self, DbError> {
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent)?;
        }

        let mut conn = Connection::open(path)?;
        configure(&conn)?;
        migrations::runner().run(&mut conn)?;

        Ok(Self {
            conn: Mutex::new(conn),
            path: path.to_path_buf(),
        })
    }

    #[cfg(test)]
    pub fn open_in_memory() -> Result<Self, DbError> {
        let mut conn = Connection::open_in_memory()?;
        configure(&conn)?;
        migrations::runner().run(&mut conn)?;

        Ok(Self {
            conn: Mutex::new(conn),
            path: PathBuf::from(":memory:"),
        })
    }

    pub fn path(&self) -> &Path {
        &self.path
    }

    pub fn create_note(&self, title: Option<String>) -> Result<Note, DbError> {
        let now = Utc::now().to_rfc3339();
        let note = Note {
            id: Uuid::new_v4().to_string(),
            title: title.unwrap_or_else(|| "Без названия".to_string()),
            content: String::new(),
            created_at: now.clone(),
            updated_at: now,
            pinned: false,
            archived: false,
        };

        let conn = self.conn.lock().expect("db mutex poisoned");
        conn.execute(
            "INSERT INTO notes (id, title, content, created_at, updated_at, pinned, archived)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            params![
                &note.id,
                &note.title,
                &note.content,
                &note.created_at,
                &note.updated_at,
                note.pinned as i64,
                note.archived as i64,
            ],
        )?;

        Ok(note)
    }

    pub fn list_notes(&self) -> Result<Vec<Note>, DbError> {
        let conn = self.conn.lock().expect("db mutex poisoned");
        let mut stmt = conn.prepare(
            "SELECT id, title, content, created_at, updated_at, pinned, archived
             FROM notes
             WHERE archived = 0
             ORDER BY pinned DESC, updated_at DESC",
        )?;

        let rows = stmt.query_map([], row_to_note)?;
        let mut notes = Vec::new();
        for row in rows {
            notes.push(row?);
        }
        Ok(notes)
    }

    pub fn get_note(&self, id: &str) -> Result<Note, DbError> {
        let conn = self.conn.lock().expect("db mutex poisoned");
        conn.query_row(
            "SELECT id, title, content, created_at, updated_at, pinned, archived
             FROM notes
             WHERE id = ?1",
            params![id],
            row_to_note,
        )
        .optional()?
        .ok_or_else(|| DbError::NoteNotFound(id.to_string()))
    }

    pub fn update_note(&self, id: &str, title: &str, content: &str) -> Result<Note, DbError> {
        let now = Utc::now().to_rfc3339();
        let conn = self.conn.lock().expect("db mutex poisoned");

        let changed = conn.execute(
            "UPDATE notes
             SET title = ?1, content = ?2, updated_at = ?3
             WHERE id = ?4",
            params![title, content, now, id],
        )?;

        if changed == 0 {
            return Err(DbError::NoteNotFound(id.to_string()));
        }

        conn.query_row(
            "SELECT id, title, content, created_at, updated_at, pinned, archived
             FROM notes
             WHERE id = ?1",
            params![id],
            row_to_note,
        )
        .optional()?
        .ok_or_else(|| DbError::NoteNotFound(id.to_string()))
    }

    pub fn delete_note(&self, id: &str) -> Result<(), DbError> {
        let conn = self.conn.lock().expect("db mutex poisoned");
        let changed = conn.execute("DELETE FROM notes WHERE id = ?1", params![id])?;

        if changed == 0 {
            return Err(DbError::NoteNotFound(id.to_string()));
        }

        Ok(())
    }

    pub fn table_names(&self) -> Result<Vec<String>, DbError> {
        let conn = self.conn.lock().expect("db mutex poisoned");
        let mut stmt = conn.prepare(
            "SELECT name
             FROM sqlite_master
             WHERE type = 'table'
               AND name NOT LIKE 'sqlite_%'
               AND name != 'refinery_schema_history'
             ORDER BY name",
        )?;

        let rows = stmt.query_map([], |row| row.get::<_, String>(0))?;
        let mut names = Vec::new();
        for row in rows {
            names.push(row?);
        }
        Ok(names)
    }
}

fn row_to_note(row: &rusqlite::Row<'_>) -> rusqlite::Result<Note> {
    Ok(Note {
        id: row.get(0)?,
        title: row.get(1)?,
        content: row.get(2)?,
        created_at: row.get(3)?,
        updated_at: row.get(4)?,
        pinned: row.get::<_, i64>(5)? != 0,
        archived: row.get::<_, i64>(6)? != 0,
    })
}

fn configure(conn: &Connection) -> Result<(), DbError> {
    conn.pragma_update(None, "foreign_keys", "ON")?;
    conn.busy_timeout(Duration::from_secs(5))?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn expected_tables() -> [&'static str; 6] {
        [
            "links",
            "note_tags",
            "notes",
            "revisions",
            "settings",
            "tags",
        ]
    }

    #[test]
    fn migrations_create_expected_tables() {
        let db = Db::open_in_memory().expect("in-memory db");
        let tables = db.table_names().expect("table list");

        for expected in expected_tables() {
            assert!(
                tables.iter().any(|table| table == expected),
                "missing table: {expected}"
            );
        }
    }

    #[test]
    fn migrations_are_idempotent() {
        let db = Db::open_in_memory().expect("in-memory db");
        let mut conn = db.conn.lock().expect("db mutex");

        migrations::runner()
            .run(&mut *conn)
            .expect("second migration run");

        let count: i64 = conn
            .query_row("SELECT COUNT(*) FROM refinery_schema_history", [], |row| {
                row.get(0)
            })
            .expect("history count");

        assert_eq!(count, 1);
    }

    #[test]
    fn note_tags_cascade_on_note_delete() {
        let db = Db::open_in_memory().expect("in-memory db");
        let conn = db.conn.lock().expect("db mutex");

        conn.execute(
            "INSERT INTO notes (id, title, content, created_at, updated_at)
             VALUES ('n1', 'Note', 'body', '2026-12-10T00:00:00Z', '2026-12-10T00:00:00Z')",
            [],
        )
        .expect("insert note");
        conn.execute("INSERT INTO tags (id, name) VALUES ('t1', 'tag')", [])
            .expect("insert tag");
        conn.execute(
            "INSERT INTO note_tags (note_id, tag_id) VALUES ('n1', 't1')",
            [],
        )
        .expect("insert note_tag");
        conn.execute("DELETE FROM notes WHERE id = 'n1'", [])
            .expect("delete note");

        let count: i64 = conn
            .query_row("SELECT COUNT(*) FROM note_tags", [], |row| row.get(0))
            .expect("note_tags count");

        assert_eq!(count, 0);
    }

    #[test]
    fn note_crud_roundtrip() {
        let db = Db::open_in_memory().expect("in-memory db");
        let note = db.create_note(Some("Первая".into())).expect("create");
        assert_eq!(note.title, "Первая");
        assert_eq!(note.content, "");
        assert!(!note.pinned);

        let list = db.list_notes().expect("list");
        assert_eq!(list.len(), 1);
        assert_eq!(list[0], note);

        let updated = db.update_note(&note.id, "Вторая", "текст").expect("update");
        assert_eq!(updated.title, "Вторая");
        assert_eq!(updated.content, "текст");
        assert_eq!(updated.created_at, note.created_at);

        let fetched = db.get_note(&note.id).expect("get");
        assert_eq!(fetched, updated);

        db.delete_note(&note.id).expect("delete");
        assert!(db.get_note(&note.id).is_err());
        assert!(db.list_notes().expect("list").is_empty());
    }

    #[test]
    fn update_missing_note_returns_error() {
        let db = Db::open_in_memory().expect("in-memory db");
        assert!(matches!(
            db.update_note("missing", "x", "y"),
            Err(DbError::NoteNotFound(_))
        ));
    }

    #[test]
    fn database_persists_across_reopen() {
        let dir = std::env::temp_dir().join(format!("chronos-test-{}", Uuid::new_v4()));
        std::fs::create_dir_all(&dir).expect("temp dir");
        let path = dir.join("chronos.db");

        {
            let db = Db::open(&path).expect("open db");
            let note = db.create_note(Some("Persisted".into())).expect("create");
            db.update_note(&note.id, "Persisted", "saved content")
                .expect("update");
        }

        {
            let db = Db::open(&path).expect("reopen db");
            let notes = db.list_notes().expect("list");
            assert_eq!(notes.len(), 1);
            assert_eq!(notes[0].title, "Persisted");
            assert_eq!(notes[0].content, "saved content");
        }

        std::fs::remove_dir_all(&dir).ok();
    }
}
