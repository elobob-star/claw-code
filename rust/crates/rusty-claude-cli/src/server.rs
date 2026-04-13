use axum::{
    extract::{Json, State},
    response::sse::{Event, Sse},
    response::IntoResponse,
    routing::{get, post},
    Router,
};
use serde::{Deserialize, Serialize};
use std::net::SocketAddr;
use std::sync::{Arc, Mutex};
use std::convert::Infallible;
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

        let server = TestServer::new(app).unwrap();
        let response = server.get("/api/health").await;

        assert_eq!(response.status_code(), StatusCode::OK);
        response.assert_json(&HealthResponse {
            status: "ok".to_string(),
        });
    }
}
