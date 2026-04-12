# Claw Code - Digital Platform Roadmap

## Phase 1: Structural Scaffolding & Architecture (Completed)
- **Backend Setup:** Integrated `axum`, `tokio-stream`, and `tower-http` into the `rusty-claude-cli` workspace.
- **Server Module:** Implemented `server.rs` to expose the agent's capabilities (`LiveCli`) via a local HTTP server (`/api/health`).
- **Send/Sync Fixes:** Patched `runtime::HookProgressReporter` to require `Send + Sync` so the `LiveCli` can be safely shared across async Axum threads.
- **Frontend Scaffolding:** Initialized a Next.js 14 project inside `dashboard/` configured with React, TailwindCSS, and TypeScript.
- **UX/UI Skeleton:** Built the base dashboard layout featuring a Sidebar (session management), Main Chat Area (agent conversation), and an Inspector Pane (tool call tracking).
- **Client-Server Integration:** Wired the dashboard health indicator to the Axum backend via `axios`.

## Phase 2: Core Chat Integration & SSE Stream (Next Steps)
- Implement a `/api/chat` endpoint in `server.rs` that accepts a JSON message and streams responses using Server-Sent Events (SSE).
- Modify the `LiveCli::run_turn` logic to yield `AnthropicClient` streaming events into the Axum SSE channel instead of directly printing to stdout.
- On the Next.js frontend, utilize the native `EventSource` API or an SSE hook library to render text increments and tool call activity in real time.

## Phase 3: Tool Execution Visualization
- Expose an endpoint or extend the SSE stream to emit distinct `ToolStart`, `ToolStdout`, `ToolStderr`, and `ToolComplete` events.
- Update the Inspector Pane in Next.js to parse these events and build a dynamic visual tree of currently running and completed commands.

## Phase 4: State Management & Persistence
- Extract the SQLite/JSON `Session` state out of the standalone `LiveCli` loop and into an accessible struct that the Next.js app can query via REST (`GET /api/sessions`).
- Implement visual session switching inside the Dashboard sidebar.

## Future Extensibility
- **Plugins/MCP UI:** Visually configure, toggle, and view logs of MCP servers through the frontend dashboard, taking advantage of the `PluginManager` architecture in Rust.
- **Multi-Agent Flow:** Expand the UI to handle multi-agent handoffs with distinct avatars and reasoning paths.
