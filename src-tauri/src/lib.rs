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

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            let data_dir = app.path().app_data_dir()?;
            let database = db::Db::open(&data_dir.join("chronos.db"))?;
            app.manage(database);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![health_check, db_status])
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
