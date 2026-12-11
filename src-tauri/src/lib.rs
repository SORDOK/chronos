mod db;

use tauri::Manager;

#[derive(serde::Serialize)]
struct DbStatus {
    ok: bool,
    tables: Vec<String>,
    path: String,
}

#[tauri::command]
fn health_check() -> &'static str {
    "ok"
}

#[tauri::command]
fn db_status(db: tauri::State<'_, db::Db>) -> Result<DbStatus, String> {
    let tables = db.table_names().map_err(|error| error.to_string())?;

    Ok(DbStatus {
        ok: true,
        tables,
        path: db.path().display().to_string(),
    })
}

#[tauri::command]
fn list_notes(db: tauri::State<'_, db::Db>) -> Result<Vec<db::Note>, String> {
    db.list_notes().map_err(|error| error.to_string())
}

#[tauri::command]
fn create_note(db: tauri::State<'_, db::Db>, title: Option<String>) -> Result<db::Note, String> {
    db.create_note(title).map_err(|error| error.to_string())
}

#[tauri::command]
fn get_note(db: tauri::State<'_, db::Db>, id: String) -> Result<db::Note, String> {
    db.get_note(&id).map_err(|error| error.to_string())
}

#[tauri::command]
fn update_note(
    db: tauri::State<'_, db::Db>,
    id: String,
    title: String,
    content: String,
) -> Result<db::Note, String> {
    db.update_note(&id, &title, &content)
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn delete_note(db: tauri::State<'_, db::Db>, id: String) -> Result<(), String> {
    db.delete_note(&id).map_err(|error| error.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            let data_dir = app.path().app_data_dir()?;
            let database = db::Db::open(&data_dir.join("chronos.db"))?;
            app.manage(database);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            health_check,
            db_status,
            list_notes,
            create_note,
            get_note,
            update_note,
            delete_note
        ])
        .run(tauri::generate_context!())
        .expect("error while running chronos");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn health_check_returns_ok() {
        assert_eq!(health_check(), "ok");
    }
}
