use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::Duration;

use rusqlite::Connection;
use thiserror::Error;

refinery::embed_migrations!("migrations");

#[derive(Debug, Error)]
pub enum DbError {
    #[error("sqlite: {0}")]
    Sqlite(#[from] rusqlite::Error),
    #[error("migration: {0}")]
    Migration(#[from] refinery::Error),
    #[error("io: {0}")]
    Io(#[from] std::io::Error),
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
}
