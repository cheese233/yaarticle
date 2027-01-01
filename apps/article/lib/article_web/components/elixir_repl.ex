defmodule ArticleWeb.Components.ElixirRepl do
  @moduledoc """
  Embeddable interactive Elixir REPL component (`<.elixir_repl initial_code="..." />`)
  running `Code.eval_string/2` in the browser BEAM VM with persistent bindings
  and `try/catch` error safety.
  """

  use BeamJS.Phoenix.Component

  defclient handle_event("update_code", params, state) do
    map_put(state, :code, map_get(params, :value, ""))
  end

  defclient handle_event("run", _params, state) do
    code = str_trim(map_get(state, :code, ""))

    if code == "" do
      state
    else
      step = map_get(state, :step, 1)
      bindings = map_get(state, :bindings, [])
      prev_out = map_get(state, :output, "")

      try do
        {result, next_bindings} = Code.eval_string(code, bindings)
        entry = "iex(" <> to_string(step) <> ")> " <> code <> "\n=> " <> inspect(result) <> "\n"

        state
        |> map_put(:step, step + 1)
        |> map_put(:bindings, next_bindings)
        |> map_put(:bindings_text, inspect(next_bindings))
        |> map_put(:output, prev_out <> entry)
        |> map_put(:code, "")
      catch
        _kind, reason ->
          err_line = "iex(" <> to_string(step) <> ")> " <> code <> "\n** Error: " <> inspect(reason) <> "\n"
          map_put(state, :output, prev_out <> err_line)
      end
    end
  end

  defclient handle_event("reset", _params, state) do
    state
    |> map_put(:step, 1)
    |> map_put(:bindings, [])
    |> map_put(:bindings_text, "[]")
    |> map_put(:output, "")
    |> map_put(:code, "")
  end

  attr :id, :string, default: nil
  attr :initial_code, :string, default: "1 + 2"

  def elixir_repl(assigns) do
    island_id = assigns.id || "repl-#{:erlang.phash2(assigns.initial_code)}"
    assigns = assign(assigns, :island_id, island_id)

    ~H"""
    <.beam_island
      id={@island_id}
      module={__MODULE__}
      state={%{code: @initial_code, step: 1, bindings: [], bindings_text: "[]", output: ""}}
      class="my-5 block"
    >
      <div class="mat-well rounded-xl p-4">
        <div class="mb-2 flex items-center justify-between text-xs text-on-surface-variant">
          <span class="font-semibold text-primary">✦ Elixir Live REPL (BeamJS)</span>
          <span>Bindings: <code beam-text="bindings_text" class="font-mono">[]</code></span>
        </div>
        <textarea
          beam-input="update_code"
          beam-value="code"
          rows="3"
          class="fluent-input mb-2.5 w-full rounded-lg p-2.5 font-mono text-sm"
          placeholder="输入 Elixir 表达式..."
        ><%= @initial_code %></textarea>
        <div class="flex items-center gap-2">
          <button
            type="button"
            beam-click="run"
            class="fluent-btn rounded-lg bg-primary px-3.5 py-1.5 text-xs font-semibold text-on-primary"
          >
            ▶ Run Eval
          </button>
          <button
            type="button"
            beam-click="reset"
            class="fluent-btn rounded-lg bg-surface-container-high px-3 py-1.5 text-xs text-on-surface"
          >
            Reset
          </button>
        </div>
        <pre
          beam-text="output"
          class="mt-3 max-h-48 min-h-14 overflow-y-auto whitespace-pre-wrap rounded-lg bg-surface-container-lowest p-3 font-mono text-xs text-on-surface"
        ></pre>
      </div>
    </.beam_island>
    """
  end
end
