sed -i '/use std::convert::Infallible;/a\use runtime::session_control::{SessionStore, ManagedSessionSummary};' rust/crates/rusty-claude-cli/src/server.rs
sed -i '/.route("\/api\/health", get(health_handler))/a\        .route("/api/sessions", get(sessions_handler))' rust/crates/rusty-claude-cli/src/server.rs
cat << 'INNER_EOF' >> rust/crates/rusty-claude-cli/src/server.rs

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
INNER_EOF
