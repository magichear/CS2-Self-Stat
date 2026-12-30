// SPDX-License-Identifier: LicenseRef-MITNC-1.1
// Rights-Reserved: TDM reserved under EU 2019/790 Art. 4(3), subject to LICENSE
use std::{
    path::{Path, PathBuf},
    sync::{
        Arc,
        atomic::{AtomicBool, Ordering},
    },
    thread::{self, JoinHandle},
    time::Duration,
};

use rust_embed::RustEmbed;
use serde_json::{Value, json};
use tiny_http::{Header, Method, Request, Response, Server, StatusCode};

use crate::api;

#[derive(RustEmbed)]
#[folder = "../CS2SSFrontend/dist/"]
struct Frontend;

pub struct Service {
    pub url: String,
    stop: Arc<AtomicBool>,
    thread: Option<JoinHandle<()>>,
}

impl Service {
    pub fn start(db_path: PathBuf, config_path: PathBuf) -> Result<Self, String> {
        if !db_path.is_file() {
            return Err(format!("找不到数据库：{}", db_path.display()));
        }
        if !config_path.is_file() {
            return Err(format!("找不到配置文件：{}", config_path.display()));
        }
        let server = Server::http("127.0.0.1:0").map_err(|error| error.to_string())?;
        let url = format!("http://{}", server.server_addr());
        let stop = Arc::new(AtomicBool::new(false));
        let thread_stop = Arc::clone(&stop);
        let thread = thread::spawn(move || {
            while !thread_stop.load(Ordering::Relaxed) {
                match server.recv_timeout(Duration::from_millis(200)) {
                    Ok(Some(request)) => {
                        let request_db = db_path.clone();
                        let request_config = config_path.clone();
                        thread::spawn(move || handle(request, &request_db, &request_config));
                    }
                    Ok(None) => {}
                    Err(_) => break,
                }
            }
        });
        Ok(Self {
            url,
            stop,
            thread: Some(thread),
        })
    }

    pub fn stop(&mut self) {
        self.stop.store(true, Ordering::Relaxed);
        if let Some(thread) = self.thread.take() {
            let _ = thread.join();
        }
    }
}

impl Drop for Service {
    fn drop(&mut self) {
        self.stop();
    }
}

fn header(name: &'static str, value: &str) -> Header {
    Header::from_bytes(name, value).expect("valid HTTP header")
}

fn json_response(value: Value, status: u16) -> Response<std::io::Cursor<Vec<u8>>> {
    Response::from_data(serde_json::to_vec(&value).unwrap_or_else(|_| b"{}".to_vec()))
        .with_status_code(StatusCode(status))
        .with_header(header("Content-Type", "application/json; charset=utf-8"))
        .with_header(header("Cache-Control", "no-store"))
}

fn parse_match_ids(body: &str) -> Result<Vec<i64>, String> {
    let value: Value =
        serde_json::from_str(body).map_err(|_| "Invalid JSON body".to_string())?;
    let ids = value
        .get("matchIds")
        .and_then(Value::as_array)
        .ok_or_else(|| "No match IDs provided for deletion".to_string())?;
    if ids.is_empty() {
        return Err("No match IDs provided for deletion".into());
    }
    let mut parsed = Vec::with_capacity(ids.len());
    for id in ids {
        let id = id
            .as_i64()
            .ok_or_else(|| "Invalid match IDs".to_string())?;
        if id <= 0 {
            return Err("Invalid match IDs".into());
        }
        parsed.push(id);
    }
    Ok(parsed)
}

fn query_param(query: &str, key: &str) -> Option<String> {
    query.split('&').find_map(|pair| {
        let (name, value) = pair.split_once('=').unwrap_or((pair, ""));
        (name == key).then(|| value.to_string())
    })
}

fn handle(mut request: Request, db_path: &Path, config_path: &Path) {
    let raw_url = request.url().to_string();
    let (path, query) = raw_url.split_once('?').unwrap_or((raw_url.as_str(), ""));
    if request.method() == &Method::Delete && path == "/api/matches" {
        let mut body = String::new();
        let response = match request.as_reader().read_to_string(&mut body) {
            Ok(_) => match parse_match_ids(&body) {
                Ok(ids) => match api::delete_matches(db_path, ids) {
                    Ok(deleted) => json_response(json!({ "deleted": deleted }), 200),
                    Err(error) => json_response(json!({ "error": error }), 500),
                },
                Err(error) => json_response(json!({ "error": error }), 400),
            },
            Err(error) => json_response(json!({ "error": error.to_string() }), 400),
        };
        let _ = request.respond(response);
        return;
    }
    if request.method() != &Method::Get {
        let _ = request.respond(json_response(json!({ "error": "Method not allowed" }), 405));
        return;
    }
    if path == "/config.json" {
        let response = match std::fs::read(config_path) {
            Ok(data) => Response::from_data(data)
                .with_header(header("Content-Type", "application/json; charset=utf-8"))
                .with_header(header("Cache-Control", "no-store")),
            Err(error) => json_response(json!({ "error": error.to_string() }), 500),
        };
        let _ = request.respond(response);
        return;
    }
    if path.starts_with("/api/") {
        let result = route_api(path, query, db_path);
        let response = match result {
            Ok(value) => json_response(value, 200),
            Err(error) => {
                let status = if matches!(
                    error.as_str(),
                    "Match not found" | "Player not found" | "API not found" | "Invalid match id"
                ) {
                    404
                } else if error == "Invalid steam id" {
                    400
                } else {
                    500
                };
                json_response(json!({ "error": error }), status)
            }
        };
        let _ = request.respond(response);
        return;
    }
    let requested_path = if path == "/" {
        "index.html"
    } else {
        &path[1..]
    };
    let (asset, content_path) = match Frontend::get(requested_path) {
        Some(asset) => (Some(asset), requested_path),
        None => (Frontend::get("index.html"), "index.html"),
    };
    let response = match asset {
        Some(asset) => Response::from_data(asset.data.into_owned()).with_header(header(
            "Content-Type",
            mime_guess::from_path(content_path)
                .first_or_octet_stream()
                .as_ref(),
        )),
        None => Response::from_string("Frontend assets are missing").with_status_code(500),
    };
    let _ = request.respond(response);
}

fn route_api(path: &str, query: &str, db_path: &Path) -> Result<Value, String> {
    if path == "/api/overview" {
        return api::overview(db_path);
    }
    if path == "/api/matches" {
        return api::matches(db_path);
    }
    if path == "/api/matches-with-stats" {
        let steam_id = query_param(query, "steamId");
        if let Some(id) = steam_id.as_deref()
            && (id.is_empty() || !id.chars().all(|character| character.is_ascii_digit()))
        {
            return Err("Invalid steam id".into());
        }
        return api::matches_with_stats(db_path, steam_id.as_deref());
    }
    if let Some(id) = path.strip_prefix("/api/matches/") {
        return api::match_detail(
            db_path,
            id.parse().map_err(|_| "Invalid match id".to_string())?,
        );
    }
    if let Some(rest) = path.strip_prefix("/api/players/")
        && let Some(steam_id) = rest.strip_suffix("/deathmatch")
    {
        if steam_id.is_empty() || !steam_id.chars().all(|character| character.is_ascii_digit()) {
            return Err("Invalid steam id".into());
        }
        return api::dm_overview(db_path, steam_id);
    }
    if let Some(steam_id) = path.strip_prefix("/api/players/")
        && steam_id.chars().all(|character| character.is_ascii_digit())
    {
        return api::player_detail(db_path, steam_id);
    }
    Err("API not found".into())
}
