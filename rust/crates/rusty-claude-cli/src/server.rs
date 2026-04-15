use axum::{
    extract::{Json, Path, State},
    response::sse::{Event, Sse},
    response::IntoResponse,
    routing::{get, post},
    Router,
};
use serde::{Deserialize, Serialize};
use std::net::SocketAddr;
use std::sync::{Arc, Mutex};
use std::convert::Infallible;
use runtime::session_control::{SessionStore, ManagedSessionSummary};
use tower_http::cors::CorsLayer;
use tokio_stream::StreamExt as _;

use crate::{AllowedToolSet, LiveCli};
use runtime::PermissionMode;

pub struct AppState {
    pub cli: Arc<Mutex<Option<LiveCli>>>,
}

#[derive(Serialize)]
pub struct HealthResponse {
    pub status: String,
}

#[derive(Deserialize)]
pub struct ChatRequest {
    pub message: String,
}

pub async fn run_server(
    port: u16,
    model: String,
    allowed_tools: Option<AllowedToolSet>,
    permission_mode: PermissionMode,
    base_commit: Option<String>,
    reasoning_effort: Option<String>,
    allow_broad_cwd: bool,
) -> Result<(), Box<dyn std::error::Error>> {
    println!("Initializing LiveCli backend for the agent...");

    // We instantiate LiveCli here. Normally it is not Send/Sync natively if it holds
    // non-Send things, but we wrap it in a Mutex so that endpoints can request it.
    let mut cli = LiveCli::new(model, true, allowed_tools, permission_mode)?;
    if let Some(effort) = reasoning_effort {
        cli.set_reasoning_effort(Some(effort));
    }

    let shared_state = Arc::new(AppState {
        cli: Arc::new(Mutex::new(Some(cli))),
    });

    let app = Router::new()
        .route("/api/health", get(health_handler))
        .route("/api/sessions", get(sessions_handler))
        .route("/api/sessions/:id", get(session_handler))
        .route("/api/chat", post(chat_handler))
        .layer(CorsLayer::permissive())
        .with_state(shared_state);

    let addr = SocketAddr::from(([127, 0, 0, 1], port));
    println!("Dashboard Backend serving on http://{addr}");

    let listener = tokio::net::TcpListener::bind(addr).await?;
    axum::serve(listener, app).await?;

    Ok(())
}

async fn health_handler() -> impl IntoResponse {
    Json(HealthResponse {
        status: "ok".to_string(),
    })
}

// In real app, we would add the /api/chat route to run commands against the shared LiveCli instance
// For the structural scaffolding, we've set up the server instance and the shared LiveCli

async fn chat_handler(
    State(state): State<Arc<AppState>>,
    Json(req): Json<ChatRequest>,
) -> impl IntoResponse {
    let (tx, rx) = tokio::sync::mpsc::channel::<String>(128);

    let cli_state = state.cli.clone();
    let input = req.message.clone();

    // Run the turn in a blocking task so we don't block the async executor
    tokio::task::spawn_blocking(move || {
        let mut cli_guard = cli_state.lock().unwrap();
        if let Some(cli) = cli_guard.as_mut() {
            if let Some(requested_session_id) = req.session_id {
                if cli.session_id() != requested_session_id {
                    let _ = cli.resume_session(Some(requested_session_id));
                }
            }
            let _ = cli.run_turn_sse(&input, tx);
        }
    });

    let stream = tokio_stream::wrappers::ReceiverStream::new(rx)
        .map(|msg| Ok::<_, Infallible>(Event::default().data(msg)));

    Sse::new(stream)
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::http::StatusCode;
    use axum_test::TestServer;

    #[tokio::test]
    async fn health_check_returns_ok() {
        let app = Router::new()
            .route("/api/health", get(health_handler));
        .route("/api/sessions", get(sessions_handler))
        .route("/api/sessions/:id", get(session_handler))

        let server = TestServer::new(app).unwrap();
        let response = server.get("/api/health").await;

        assert_eq!(response.status_code(), StatusCode::OK);
        response.assert_json(&HealthResponse {
            status: "ok".to_string(),
        });
    }
}

#[derive(Serialize)]
pub struct SessionsResponse {
    pub sessions: Vec<SessionInfo>,
}

#[derive(Serialize)]
pub struct SessionInfo {
    pub id: String,
    pub path: String,
    pub updated_at_ms: u64,
    pub modified_epoch_millis: u128,
    pub message_count: usize,
    pub parent_session_id: Option<String>,
    pub branch_name: Option<String>,
}

async fn sessions_handler() -> impl IntoResponse {
    let mut sessions = Vec::new();

    if let Ok(cwd) = std::env::current_dir() {
        if let Ok(store) = SessionStore::from_cwd(cwd) {
            if let Ok(managed) = store.list_sessions() {
                for m in managed {
                    sessions.push(SessionInfo {
                        id: m.id,
                        path: m.path.display().to_string(),
                        updated_at_ms: m.updated_at_ms,
                        modified_epoch_millis: m.modified_epoch_millis,
                        message_count: m.message_count,
                        parent_session_id: m.parent_session_id,
                        branch_name: m.branch_name,
                    });
                }
            }
        }
    }

    Json(SessionsResponse { sessions })
}

async fn session_handler(Path(id): Path<String>) -> impl IntoResponse {
    if let Ok(cwd) = std::env::current_dir() {
        if let Ok(store) = SessionStore::from_cwd(cwd) {
            if let Ok(loaded) = store.load_session(&id) {
                if let Ok(json) = loaded.session.to_json() {
                    return axum::response::Response::builder()
                        .header("Content-Type", "application/json")
                        .body(json.render())
                        .unwrap();
                }
            }
        }
    }
    axum::response::Response::builder().status(404).body("Not found".to_string()).unwrap()
}
