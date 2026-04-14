# Phase 4 Handoff: State Management & Persistence

## Context & Current Progress
We have completed **Phase 3: Tool Execution Visualization** by successfully emitting `ToolStart` and `ToolComplete` events through the Axum SSE stream in `rust/crates/rusty-claude-cli/src/server.rs`. The Next.js dashboard now tracks these tool commands and renders them dynamically in the Inspector Pane.

We have partially begun **Phase 4** by adding the structural boilerplate:
1. Created a new GET `/api/sessions` REST endpoint in `server.rs` that exposes the SQLite/JSON Session metadata natively derived from `runtime::session_control::SessionStore`.
2. Built a React `useEffect` inside `dashboard/src/app/page.tsx` that hits the `/api/sessions` endpoint.
3. Created a basic mapping layer on the frontend sidebar to display the IDs and update timestamps of past sessions.

## Next Steps for Full Phase 4 Implementation
To complete the implementation of Phase 4 (State Management & Persistence) as defined in `DASHBOARD_ROADMAP.md`, you'll need to accomplish the following objectives:

### 1. Backend: Load Existing Session Contents
- **Endpoint Update**: We currently have a list of all existing sessions via `SessionStore::list_sessions()`. We need a new endpoint (e.g., `GET /api/sessions/:id`) that actually retrieves a specific session payload (i.e., using `SessionStore::load_session(&store, &id)`).
- **Format the Response**: The returned payload should include the list of specific user and assistant messages for that session, converted into a friendly JSON format for the Next.js frontend to parse (`role`, `content`, `blocks`).

### 2. Backend: Allow Resuming Sessions in `/api/chat`
- **Session Switching Context**: Currently, the `AppState` spawns `LiveCli` with a completely fresh session (or an opaque continuous state). To support restoring state, the `/api/chat` endpoint might need a `session_id` parameter to know which session context to append to.
- **Update LiveCli State**: Implement logic on the Axum endpoint to ensure that when a user switches to an old session in the UI, `LiveCli` is restarted or re-targeted to use that session state before `run_turn_sse` fires. This means replacing the active session in `LiveCli` with the deserialized context from `SessionStore`.

### 3. Frontend: Interactive Session UI
- **Sidebar Integration**: Make the `<li key={s.id}>` items in the `dashboard/src/app/page.tsx` Sidebar fully clickable.
- **Content Loading**: When clicked, fetch the session details from the new `GET /api/sessions/:id` endpoint and overwrite the `messages` and `toolExecutions` state arrays.
- **Payload adjustments**: Update the `handleSend` payload to include the active session ID, ensuring messages are appended chronologically and successfully written back to the disk database.

## Relevant Code Locations
- `rust/crates/rusty-claude-cli/src/server.rs`: Location of Axum routes (`chat_handler`, `sessions_handler`).
- `rust/crates/runtime/src/session_control.rs`: Contains the `SessionStore` logic for listing and loading the SQLite/JSON session logs.
- `dashboard/src/app/page.tsx`: Contains the central React states (`messages`, `sessions`, `toolExecutions`) to expand.

Please review these next steps and continue the integration into Phase 4!
