'use client';

import React, { useState, useEffect } from 'react';
import axios from 'axios';

type Message = {
  role: 'user' | 'assistant';
  content: string;
};

type ToolExecution = {
  name: string;
  status: 'running' | 'completed' | 'error';
  input?: string;
  output?: string;
};

type SessionInfo = {
  id: string;
  updated_at_ms: number;
  message_count: number;
};

export default function Home() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [toolExecutions, setToolExecutions] = useState<ToolExecution[]>([]);
  const [sessions, setSessions] = useState<SessionInfo[]>([]);
  const [input, setInput] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [healthStatus, setHealthStatus] = useState('Checking...');

  useEffect(() => {
    axios.get('http://localhost:3000/api/health')
      .then(res => setHealthStatus(res.data.status === 'ok' ? 'Online' : 'Error'))
      .catch(() => setHealthStatus('Offline'));

    axios.get('http://localhost:3000/api/sessions')
      .then(res => setSessions(res.data.sessions || []))
      .catch(console.error);
  }, []);

  const handleSessionClick = async (id: string) => {
    setActiveSessionId(id);
    try {
      const res = await axios.get(`http://localhost:3000/api/sessions/${id}`);
      const sessionData = res.data;
      if (sessionData && sessionData.messages) {
        const loadedMessages: Message[] = sessionData.messages.map((m: Record<string, unknown>) => {
          let content = '';
          if (m.blocks && Array.isArray(m.blocks)) {
            content = m.blocks.map((b: Record<string, unknown>) => {
              if (b.type === 'Text' || b.Text) {
                return b.text || (b.Text as Record<string, unknown>)?.text || '';
              } else if (b.type === 'ToolUse' || b.ToolUse) {
                const toolName = b.name || (b.ToolUse as Record<string, unknown>)?.name;
                return `\n*[Using tool: ${toolName}]*\n`;
              } else if (b.type === 'ToolResult' || b.ToolResult) {
                return ''; // We don't display raw tool results in the chat by default
              }
              return '';
            }).join('');
          }

          let role = m.role as string;
          if (role === 'System') role = 'assistant';
          if (role === 'User') role = 'user';
          if (role === 'Assistant') role = 'assistant';
          if (role === 'Tool') role = 'assistant';

          return { role: role.toLowerCase() as 'user' | 'assistant', content };
        });
        setMessages(loadedMessages);
        setToolExecutions([]); // Clear tool executions on switch
      }
    } catch (e) {
      console.error("Failed to load session details", e);
    }
  };

  const handleSend = async () => {
    if (!input.trim() || isSending) return;
    setIsSending(true);

    // Optimistically add user message
    const newMessages: Message[] = [...messages, { role: 'user', content: input }];
    setMessages(newMessages);
    setInput('');

    try {
      const response = await fetch('http://localhost:3000/api/chat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ message: input, session_id: activeSessionId }),
      });

      if (!response.body) {
        throw new Error('No readable stream returned');
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder('utf-8');

      let assistantContent = '';

      // Push an empty assistant message we'll update in-place
      setMessages((prev) => [...prev, { role: 'assistant', content: '' }]);

      let buffer = '';

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;

        const chunk = decoder.decode(value, { stream: true });
        buffer += chunk;

        let boundary = buffer.indexOf('\n\n');
        while (boundary !== -1) {
          const sseEvent = buffer.slice(0, boundary).trim();
          buffer = buffer.slice(boundary + 2);

          if (sseEvent.startsWith('event: ')) {
            const lines = sseEvent.split('\n');
            const eventType = lines[0].slice(7).trim();
            const dataLine = lines.find((l: string) => l.startsWith('data: '));

            if (dataLine) {
              const dataStr = dataLine.slice(6).trim();
              if (dataStr && dataStr !== '{}') {
                try {
                  const payload = JSON.parse(dataStr);

                  if (eventType === 'TextDelta' && typeof payload === 'string') {
                    assistantContent += payload;
                    setMessages((prev) => {
                      const last = prev[prev.length - 1];
                      const newPrev = prev.slice(0, prev.length - 1);
                      return [...newPrev, { ...last, content: assistantContent }];
                    });
                  } else if (eventType === 'ToolStart') {
                    setToolExecutions(prev => [...prev, {
                      name: payload.name,
                      status: 'running',
                      input: payload.input
                    }]);
                  } else if (eventType === 'ToolComplete') {
                    setToolExecutions(prev => prev.map((tool, i) => {
                      if (i === prev.length - 1 && tool.name === payload.name) {
                        return {
                          ...tool,
                          status: payload.is_error ? 'error' : 'completed',
                          output: payload.result
                        };
                      }
                      return tool;
                    }));
                  } else if (eventType === 'ToolUse' && payload && typeof payload === 'object' && payload.name) {
                    assistantContent += `\n*[Using tool: ${payload.name}]*\n`;
                    setMessages((prev) => {
                      const last = prev[prev.length - 1];
                      const newPrev = prev.slice(0, prev.length - 1);
                      return [...newPrev, { ...last, content: assistantContent }];
                    });
                  }
                } catch (e) {
                  console.error('Failed to parse SSE payload', dataStr, e);
                }
              }
            }
          }
          boundary = buffer.indexOf('\n\n');
        }
      }
    } catch (err) {
      console.error('Failed to stream response:', err);
      setMessages((prev) => [...prev, { role: 'assistant', content: '\n*[Error: Could not connect to API]*' }]);
    } finally {
      setIsSending(false);

      // Refresh sessions
      axios.get('http://localhost:3000/api/sessions')
        .then(res => setSessions(res.data.sessions || []))
        .catch(console.error);
    }
  };

  return (
    <main className="flex h-screen w-screen bg-gray-950 text-white font-sans overflow-hidden">
      {/* Sidebar for sessions */}
      <aside className="w-64 bg-gray-900 border-r border-gray-800 flex flex-col p-4">
        <h1 className="text-xl font-bold mb-6 flex items-center gap-2">
          <span className="text-orange-500">Claw</span>
          <span>Cowork</span>
        </h1>
        <div className="flex-1 overflow-y-auto">
          <div className="text-sm text-gray-400 uppercase tracking-wider mb-3 flex justify-between">
            <span>Sessions</span>
            <span className={`text-xs px-2 py-0.5 rounded-full ${healthStatus === 'Online' ? 'bg-green-900 text-green-300' : 'bg-red-900 text-red-300'}`}>
              {healthStatus}
            </span>
          </div>
          <ul className="space-y-2">
            <li
              onClick={() => { setActiveSessionId(null); setMessages([]); setToolExecutions([]); }}
              className={`px-3 py-2 rounded-md text-sm cursor-pointer transition ${!activeSessionId ? 'bg-gray-800 border-l-2 border-orange-500' : 'text-gray-400 hover:bg-gray-800'}`}
            >
              Current Session
            </li>
            {sessions.map(s => (
              <li key={s.id} onClick={() => handleSessionClick(s.id)}
                className={`px-3 py-2 rounded-md text-sm cursor-pointer transition ${activeSessionId === s.id ? 'bg-gray-800 border-l-2 border-orange-500 text-white' : 'text-gray-400 hover:bg-gray-800'}`}>
                <div className="truncate font-medium">{s.id.substring(0, 8)}...</div>
                <div className="text-xs text-gray-500">{new Date(s.updated_at_ms).toLocaleString()} - {s.message_count} msgs</div>
              </li>
            ))}
          </ul>
        </div>
      </aside>

      {/* Main chat area */}
      <section className="flex-1 flex flex-col">
        <header className="h-14 border-b border-gray-800 flex items-center px-6">
          <h2 className="text-lg font-medium">Dashboard Chat</h2>
        </header>

        <div className="flex-1 overflow-y-auto p-6 flex flex-col gap-6">
          {messages.length === 0 ? (
            <div className="flex-1 flex items-center justify-center text-gray-500">
              Send a message to start a new session.
            </div>
          ) : (
            messages.map((msg, i) => (
              <div key={i} className={`flex gap-4 ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                {msg.role === 'assistant' && (
                  <div className="w-8 h-8 rounded-full bg-orange-500 flex items-center justify-center font-bold shrink-0">C</div>
                )}
                <div className={`rounded-lg p-4 max-w-2xl ${msg.role === 'user' ? 'bg-blue-600 text-white' : 'bg-gray-800 text-gray-200'} whitespace-pre-wrap`}>
                  {msg.content}
                </div>
                {msg.role === 'user' && (
                  <div className="w-8 h-8 rounded-full bg-blue-500 flex items-center justify-center font-bold shrink-0">U</div>
                )}
              </div>
            ))
          )}
        </div>

        <div className="p-4 border-t border-gray-800">
          <div className="max-w-4xl mx-auto relative flex gap-2">
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleSend()}
              className="flex-1 bg-gray-800 border border-gray-700 rounded-lg px-4 py-3 text-white focus:outline-none focus:border-orange-500 transition"
              placeholder="Ask Claw agent anything..."
            />
            <button
              onClick={handleSend}
              disabled={isSending}
              className={`text-white px-6 py-3 rounded-lg font-medium transition ${isSending ? 'bg-orange-500/50 cursor-not-allowed' : 'bg-orange-500 hover:bg-orange-600'}`}
            >
              Send
            </button>
          </div>
        </div>
      </section>

      {/* Inspector pane for tool executions */}
      <aside className="w-80 bg-gray-900 border-l border-gray-800 p-4 flex flex-col">
        <h3 className="text-sm font-semibold uppercase tracking-wider text-gray-400 mb-4">Activity Inspector</h3>
        <div className="flex-1 space-y-4 overflow-y-auto">
          {toolExecutions.length === 0 ? (
            <div className="text-sm text-gray-500 italic">No tool calls active.</div>
          ) : (
            toolExecutions.map((tool, i) => (
              <div key={i} className="bg-gray-800 rounded-lg p-3 border border-gray-700">
                <div className="flex justify-between items-center mb-2">
                  <span className="font-medium text-sm text-orange-400">{tool.name}</span>
                  <span className={`text-xs px-2 py-0.5 rounded-full ${
                    tool.status === 'running' ? 'bg-blue-900 text-blue-300' :
                    tool.status === 'completed' ? 'bg-green-900 text-green-300' :
                    'bg-red-900 text-red-300'
                  }`}>
                    {tool.status}
                  </span>
                </div>
                {tool.output && (
                  <div className="mt-2 text-xs text-gray-300 font-mono bg-gray-950 p-2 rounded max-h-32 overflow-y-auto break-all">
                    {tool.output.length > 500 ? tool.output.substring(0, 500) + '...' : tool.output}
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      </aside>
    </main>
  );
}
