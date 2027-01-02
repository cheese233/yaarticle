defmodule ArticleWeb.Components.ElixirRepl do
  @moduledoc """
  Embeddable interactive Elixir REPL component (`<.elixir_repl initial_code="..." />`)
  styled with Tokamak Well + Fluent UI 2 Input/Button primitives.
  """

  use BeamJS.Phoenix.Component
  import ArticleWeb.Components.UI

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
      class="my-4 block"
    >
      <div class="mat-well rounded-lg p-3.5 space-y-2.5">
        <div class="flex items-center justify-between text-xs text-on-surface-variant">
          <div class="inline-flex items-center gap-1.5 font-semibold text-on-surface">
            <.f_icon name="sparkle" class="h-3.5 w-3.5 text-primary" />
            <span>Elixir Live REPL</span>
            <.f_badge appearance="subtle" shape="rounded">BeamJS</.f_badge>
          </div>
          <span>Bindings: <code beam-text="bindings_text" class="font-mono text-primary">[]</code></span>
        </div>

        <.f_textarea
          name="repl_code"
          value={@initial_code}
          rows={3}
          placeholder="输入 Elixir 表达式..."
          input_class="font-mono text-xs"
          beam-input="update_code"
          beam-value="code"
        />

        <div class="flex items-center gap-2">
          <.f_button variant="primary" size="small" beam-click="run">
            <.f_icon name="play" class="h-3 w-3" />
            <span>运行求值</span>
          </.f_button>
          <.f_button variant="secondary" size="small" beam-click="reset">
            重置
          </.f_button>
        </div>

        <pre
          beam-text="output"
          class="!my-0 max-h-44 min-h-12 overflow-y-auto whitespace-pre-wrap rounded-md border border-outline-variant/40 bg-surface-container-lowest p-2.5 font-mono text-xs text-on-surface"
        ></pre>
      </div>
    </.beam_island>
    """
  end
end
