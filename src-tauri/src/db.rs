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
    #[error("tag not found: {0}")]
    TagNotFound(String),
    #[error("tag already exists: {0}")]
    TagAlreadyExists(String),
    #[error("tag name is empty")]
    InvalidTagName,
    #[error("tag color must be #RRGGBB or empty")]
    InvalidTagColor,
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

#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct Tag {
    pub id: String,
    pub name: String,
    pub color: Option<String>,
    pub note_count: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct NoteTag {
    pub note_id: String,
    pub tag_id: String,
    pub name: String,
    pub color: Option<String>,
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

    pub fn list_tags(&self) -> Result<Vec<Tag>, DbError> {
        let conn = self.conn.lock().expect("db mutex poisoned");
        let mut stmt = conn.prepare(
            "SELECT t.id, t.name, t.color, COUNT(nt.note_id) AS note_count
             FROM tags t
             LEFT JOIN note_tags nt ON nt.tag_id = t.id
             GROUP BY t.id
             ORDER BY t.name COLLATE NOCASE",
        )?;

        let rows = stmt.query_map([], row_to_tag)?;
        let mut tags = Vec::new();
        for row in rows {
            tags.push(row?);
        }
        Ok(tags)
    }

    pub fn create_tag(&self, name: &str, color: Option<&str>) -> Result<Tag, DbError> {
        let name = name.trim();
        if name.is_empty() {
            return Err(DbError::InvalidTagName);
        }
        let color = normalize_color(color)?;

        let conn = self.conn.lock().expect("db mutex poisoned");
        let existing: Option<String> = conn
            .query_row(
                "SELECT id FROM tags WHERE name = ?1 COLLATE NOCASE",
                params![name],
                |row| row.get(0),
            )
            .optional()?;

        if existing.is_some() {
            return Err(DbError::TagAlreadyExists(name.to_string()));
        }

        let tag = Tag {
            id: Uuid::new_v4().to_string(),
            name: name.to_string(),
            color,
            note_count: 0,
        };

        conn.execute(
            "INSERT INTO tags (id, name, color) VALUES (?1, ?2, ?3)",
            params![&tag.id, &tag.name, &tag.color],
        )?;

        Ok(tag)
    }

    pub fn rename_tag(&self, id: &str, name: &str) -> Result<Tag, DbError> {
        let name = name.trim();
        if name.is_empty() {
            return Err(DbError::InvalidTagName);
        }

        let conn = self.conn.lock().expect("db mutex poisoned");
        let existing: Option<String> = conn
            .query_row(
                "SELECT id FROM tags WHERE name = ?1 COLLATE NOCASE AND id != ?2",
                params![name, id],
                |row| row.get(0),
            )
            .optional()?;

        if existing.is_some() {
            return Err(DbError::TagAlreadyExists(name.to_string()));
        }

        let changed = conn.execute("UPDATE tags SET name = ?1 WHERE id = ?2", params![name, id])?;

        if changed == 0 {
            return Err(DbError::TagNotFound(id.to_string()));
        }

        get_tag_with_count(&conn, id)
    }

    pub fn set_tag_color(&self, id: &str, color: Option<&str>) -> Result<Tag, DbError> {
        let color = normalize_color(color)?;
        let conn = self.conn.lock().expect("db mutex poisoned");
        let changed = conn.execute(
            "UPDATE tags SET color = ?1 WHERE id = ?2",
            params![color, id],
        )?;

        if changed == 0 {
            return Err(DbError::TagNotFound(id.to_string()));
        }

        get_tag_with_count(&conn, id)
    }

    pub fn delete_tag(&self, id: &str) -> Result<(), DbError> {
        let conn = self.conn.lock().expect("db mutex poisoned");
        let changed = conn.execute("DELETE FROM tags WHERE id = ?1", params![id])?;

        if changed == 0 {
            return Err(DbError::TagNotFound(id.to_string()));
        }

        Ok(())
    }

    pub fn list_note_tags(&self, note_id: &str) -> Result<Vec<Tag>, DbError> {
        let conn = self.conn.lock().expect("db mutex poisoned");
        let mut stmt = conn.prepare(
            "SELECT t.id, t.name, t.color,
                    (SELECT COUNT(*) FROM note_tags x WHERE x.tag_id = t.id) AS note_count
             FROM tags t
             JOIN note_tags nt ON nt.tag_id = t.id
             WHERE nt.note_id = ?1
             ORDER BY t.name COLLATE NOCASE",
        )?;

        let rows = stmt.query_map(params![note_id], row_to_tag)?;
        let mut tags = Vec::new();
        for row in rows {
            tags.push(row?);
        }
        Ok(tags)
    }

    pub fn list_all_note_tags(&self) -> Result<Vec<NoteTag>, DbError> {
        let conn = self.conn.lock().expect("db mutex poisoned");
        let mut stmt = conn.prepare(
            "SELECT nt.note_id, nt.tag_id, t.name, t.color
             FROM note_tags nt
             JOIN tags t ON t.id = nt.tag_id
             ORDER BY t.name COLLATE NOCASE",
        )?;

        let rows = stmt.query_map([], |row| {
            Ok(NoteTag {
                note_id: row.get(0)?,
                tag_id: row.get(1)?,
                name: row.get(2)?,
                color: row.get(3)?,
            })
        })?;

        let mut links = Vec::new();
        for row in rows {
            links.push(row?);
        }
        Ok(links)
    }

    pub fn add_tag_to_note(&self, note_id: &str, tag_id: &str) -> Result<(), DbError> {
        let conn = self.conn.lock().expect("db mutex poisoned");

        let note_exists: i64 = conn.query_row(
            "SELECT COUNT(*) FROM notes WHERE id = ?1",
            params![note_id],
            |row| row.get(0),
        )?;
        if note_exists == 0 {
            return Err(DbError::NoteNotFound(note_id.to_string()));
        }

        let tag_exists: i64 = conn.query_row(
            "SELECT COUNT(*) FROM tags WHERE id = ?1",
            params![tag_id],
            |row| row.get(0),
        )?;
        if tag_exists == 0 {
            return Err(DbError::TagNotFound(tag_id.to_string()));
        }

        conn.execute(
            "INSERT OR IGNORE INTO note_tags (note_id, tag_id) VALUES (?1, ?2)",
            params![note_id, tag_id],
        )?;

        Ok(())
    }

    pub fn remove_tag_from_note(&self, note_id: &str, tag_id: &str) -> Result<(), DbError> {
        let conn = self.conn.lock().expect("db mutex poisoned");
        conn.execute(
            "DELETE FROM note_tags WHERE note_id = ?1 AND tag_id = ?2",
            params![note_id, tag_id],
        )?;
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

fn row_to_tag(row: &rusqlite::Row<'_>) -> rusqlite::Result<Tag> {
    Ok(Tag {
        id: row.get(0)?,
        name: row.get(1)?,
        color: row.get(2)?,
        note_count: row.get(3)?,
    })
}

fn get_tag_with_count(conn: &Connection, id: &str) -> Result<Tag, DbError> {
    conn.query_row(
        "SELECT t.id, t.name, t.color, COUNT(nt.note_id) AS note_count
         FROM tags t
         LEFT JOIN note_tags nt ON nt.tag_id = t.id
         WHERE t.id = ?1
         GROUP BY t.id",
        params![id],
        row_to_tag,
    )
    .optional()?
    .ok_or_else(|| DbError::TagNotFound(id.to_string()))
}

fn normalize_color(color: Option<&str>) -> Result<Option<String>, DbError> {
    let Some(value) = color else {
        return Ok(None);
    };
    let value = value.trim();
    if value.is_empty() {
        return Ok(None);
    }
    if value.len() != 7
        || !value.starts_with('#')
        || !value.as_bytes()[1..].iter().all(|b| b.is_ascii_hexdigit())
    {
        return Err(DbError::InvalidTagColor);
    }
    Ok(Some(value.to_string()))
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

    #[test]
    fn tag_crud_and_note_assignment() {
        let db = Db::open_in_memory().expect("in-memory db");
        let note = db.create_note(Some("Note".into())).expect("note");
        let tag = db.create_tag("Rust", None).expect("tag");
        assert_eq!(tag.name, "Rust");
        assert_eq!(tag.note_count, 0);

        let tags = db.list_tags().expect("tags");
        assert_eq!(tags.len(), 1);
        assert_eq!(tags[0], tag);

        db.add_tag_to_note(&note.id, &tag.id).expect("add");
        db.add_tag_to_note(&note.id, &tag.id).expect("add again");

        let note_tags = db.list_note_tags(&note.id).expect("note tags");
        assert_eq!(note_tags.len(), 1);
        assert_eq!(note_tags[0].note_count, 1);

        let links = db.list_all_note_tags().expect("links");
        assert_eq!(links.len(), 1);
        assert_eq!(links[0].note_id, note.id);
        assert_eq!(links[0].name, "Rust");

        let renamed = db.rename_tag(&tag.id, "Rustlang").expect("rename");
        assert_eq!(renamed.name, "Rustlang");
        assert_eq!(renamed.note_count, 1);

        db.remove_tag_from_note(&note.id, &tag.id).expect("remove");
        assert!(db.list_note_tags(&note.id).expect("note tags").is_empty());

        db.add_tag_to_note(&note.id, &tag.id).expect("add again");
        db.delete_tag(&tag.id).expect("delete tag");
        assert!(db.list_tags().expect("tags").is_empty());
        assert!(db.list_all_note_tags().expect("links").is_empty());
    }

    #[test]
    fn tag_names_are_validated_and_unique() {
        let db = Db::open_in_memory().expect("in-memory db");
        assert!(matches!(
            db.create_tag("   ", None),
            Err(DbError::InvalidTagName)
        ));

        let first = db.create_tag("Rust", None).expect("first");
        assert!(matches!(
            db.create_tag(" rust ", None),
            Err(DbError::TagAlreadyExists(_))
        ));

        let second = db.create_tag("Notes", None).expect("second");
        assert!(matches!(
            db.rename_tag(&second.id, "RUST"),
            Err(DbError::TagAlreadyExists(_))
        ));
        assert!(matches!(
            db.rename_tag(&second.id, ""),
            Err(DbError::InvalidTagName)
        ));

        let renamed = db.rename_tag(&first.id, "rust-lang").expect("rename");
        assert_eq!(renamed.name, "rust-lang");
    }

    #[test]
    fn tag_colors_are_validated() {
        let db = Db::open_in_memory().expect("in-memory db");
        let colored = db.create_tag("Colored", Some("#22d3ee")).expect("colored");
        assert_eq!(colored.color.as_deref(), Some("#22d3ee"));

        let recolored = db
            .set_tag_color(&colored.id, Some("#f472b6"))
            .expect("recolor");
        assert_eq!(recolored.color.as_deref(), Some("#f472b6"));

        let cleared = db.set_tag_color(&colored.id, None).expect("clear");
        assert_eq!(cleared.color, None);

        assert!(matches!(
            db.set_tag_color(&colored.id, Some("red")),
            Err(DbError::InvalidTagColor)
        ));
        assert!(matches!(
            db.create_tag("Bad", Some("#12345")),
            Err(DbError::InvalidTagColor)
        ));
    }
}
