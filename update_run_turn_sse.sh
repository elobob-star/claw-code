sed -i '/if let Some(runtime_inner) = runtime.runtime.as_mut() {/c\        if let Some(runtime_inner) = runtime.runtime.as_mut() {\n            runtime_inner.sse_tx = Some(tx);' rust/crates/rusty-claude-cli/src/main.rs
sed -i '/\*runtime_inner = std::mem::take(runtime_inner).with_sse_tx(Some(tx));/d' rust/crates/rusty-claude-cli/src/main.rs
