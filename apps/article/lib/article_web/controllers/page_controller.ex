defmodule ArticleWeb.PageController do
  use Phoenix.Controller, formats: [:html]

  def home(conn, _params) do
    scheme = if conn.scheme == :https, do: "https", else: "http"
    port = if conn.port in [80, 443], do: "", else: ":#{conn.port}"
    runtime_url = "#{scheme}://#{conn.host}#{port}/assets/beam-js-runtime.js"
    ast_json = ArticleWeb.BeamApp.ast_json(runtime_url)

    html(conn, """
    <!doctype html>
    <html lang="en">
      <head>
        <meta charset="UTF-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1.0" />
        <title>Article — BeamJS + Phoenix REPL</title>
        <style>
          body { font-family: system-ui, -apple-system, sans-serif; max-width: 760px; margin: 2rem auto; padding: 0 1rem; background: #0f172a; color: #e2e8f0; }
          .card { background: #1e293b; border: 1px solid #334155; border-radius: 10px; padding: 1.25rem; margin-bottom: 1rem; }
          h1 { color: #a78bfa; margin-top: 0; }
          button { background: #7c3aed; color: #fff; border: none; border-radius: 6px; padding: 0.5rem 0.9rem; cursor: pointer; margin-right: 0.5rem; font-weight: 600; }
          button:hover { background: #6d28d9; }
          button.secondary { background: #334155; }
          input, textarea { background: #0f172a; color: #f8fafc; border: 1px solid #475569; border-radius: 6px; padding: 0.5rem; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
          input { margin-right: 0.5rem; width: 240px; }
          textarea { width: 100%; box-sizing: border-box; min-height: 70px; margin-bottom: 0.6rem; resize: vertical; }
          pre { background: #020617; border: 1px solid #334155; border-radius: 6px; padding: 0.75rem; min-height: 80px; max-height: 220px; overflow-y: auto; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 0.9rem; white-space: pre-wrap; margin-top: 0.75rem; }
          .badge { display: inline-block; background: #065f46; color: #a7f3d0; padding: 0.25rem 0.6rem; border-radius: 999px; font-size: 0.85rem; }
          .muted { color: #94a3b8; font-size: 0.85rem; }
          ul { padding-left: 1.25rem; }
        </style>
      </head>
      <body>
        <h1>Article — BeamJS + Phoenix</h1>
        <p>
          Status: <span id="vm-status" class="badge">Connecting to Phoenix Channel...</span> |
          BEAM Ticker (receive after 250ms): <strong id="beam-ticks">0</strong>
        </p>

        <div id="beam-root" data-beam-socket="/beam_js/socket" data-beam-topic="beam_js:eval" data-beam-runtime="#{runtime_url}">
          <script type="application/beam-ast+json">#{ast_json}</script>

          <div class="card">
            <h2>1. Elixir Interactive REPL (<code>Code.eval_string/2</code> via Phoenix Channel)</h2>
            <p class="muted">Bindings: <code id="repl-bindings">[]</code></p>
            <textarea id="repl-input" placeholder="Try: x = 10&#10;Then: a = x + 1; a * 2&#10;Or: DOM.set_text(DOM.get_element_by_id(&quot;counter-value&quot;), &quot;99&quot;)"></textarea>
            <div>
              <button id="repl-run">Run Eval</button>
              <button id="repl-reset" class="secondary">Reset Bindings</button>
            </div>
            <pre id="repl-output"></pre>
          </div>

          <div class="card">
            <h2>2. Elixir Counter Actor</h2>
            <p>Value: <strong id="counter-value">0</strong></p>
            <button id="btn-inc-1">+1</button>
            <button id="btn-inc-5">+5</button>
            <button id="btn-reset">Reset</button>
          </div>

          <div class="card">
            <h2>3. Elixir Todo Actor (<span id="todo-count">0</span>)</h2>
            <div>
              <input id="todo-input" type="text" placeholder="Enter a todo item..." />
              <button id="todo-add">Add Todo</button>
            </div>
            <ul id="todo-list"></ul>
          </div>

          <div class="card">
            <h2>4. BEAM Actor Message Log</h2>
            <ul id="event-log"></ul>
          </div>
        </div>

        <script type="module" src="/assets/main.js"></script>
      </body>
    </html>
    """)
  end
end
