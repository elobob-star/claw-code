'use client';

import React, { useState, useEffect } from 'react';
import axios from 'axios';

type Message = {
  role: 'user' | 'assistant';
  content: string;
};

export default function Home() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const [healthStatus, setHealthStatus] = useState('Checking...');

  useEffect(() => {
    axios.get('http://localhost:3000/api/health')
      .then(res => setHealthStatus(res.data.status === 'ok' ? 'Online' : 'Error'))
      .catch(() => setHealthStatus('Offline'));
  }, []);

  const handleSend = async () => {
    if (!input.trim()) return;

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
        body: JSON.stringify({ message: input }),
      });

      if (!response.body) {
        throw new Error('No readable stream returned');
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder('utf-8');

      let assistantContent = '';

      // Push an empty assistant message we'll update in-place
      setMessages((prev) => [...prev, { role: 'assistant', content: '' }]);

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;

        const chunk = decoder.decode(value, { stream: true });
        // The chunk might contain multiple "data: {}\\n\\n" strings
        const lines = chunk.split('\n');

        for (const line of lines) {
          if (line.startsWith('data: ')) {
            const dataStr = line.slice(6).trim();
            if (!dataStr) continue;
            try {
              if (dataStr === '{}') continue; // Stop event empty payload
              const payload = JSON.parse(dataStr);
              // Simple heuristic: if it's a string, it's a text delta (because we sent JSON serialized string in Rust)
              if (typeof payload === 'string') {
                assistantContent += payload;
                setMessages((prev) => {
                  const last = prev[prev.length - 1];
                  const newPrev = prev.slice(0, prev.length - 1);
                  return [...newPrev, { ...last, content: assistantContent }];
                });
              } else if (payload && typeof payload === 'object' && payload.name) {
                // It's a tool use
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
    } catch (err) {
      console.error('Failed to stream response:', err);
      setMessages((prev) => [...prev, { role: 'assistant', content: '\n*[Error: Could not connect to API]*' }]);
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
            <li className="bg-gray-800 px-3 py-2 rounded-md text-sm cursor-pointer border-l-2 border-orange-500 transition">
              Current Session
            </li>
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
                <div className={`rounded-lg p-4 max-w-2xl ${msg.role === 'user' ? 'bg-blue-600 text-white' : 'bg-gray-800 text-gray-200'}`}>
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
              className="bg-orange-500 hover:bg-orange-600 text-white px-6 py-3 rounded-lg font-medium transition"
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
          <div className="text-sm text-gray-500 italic">No tool calls active.</div>
        </div>
      </aside>
    </main>
  );
}
