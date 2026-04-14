sed -i '/hook_progress_reporter: Option<Box<dyn HookProgressReporter>>,/i\    pub sse_tx: Option<tokio::sync::mpsc::Sender<String>>,' rust/crates/runtime/src/conversation.rs
sed -i '/hook_progress_reporter: None,/i\            sse_tx: None,' rust/crates/runtime/src/conversation.rs
