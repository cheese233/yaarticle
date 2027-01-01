defmodule BeamJS.Phoenix.Channel do
  @moduledoc """
  Phoenix Channel that compiles Elixir expressions remotely for browser-side
  `Code.eval_string/1,2` execution on `@beam-js/runtime`.

  Topic: `"beam_js:eval"` (or any `"beam_js:*"`).

  Optional configuration:
      config :beam_js_phoenix,
        authorize: fn _topic, _payload, _socket -> :ok end,
        eval_aliases: [BeamJS.JS, BeamJS.DOM]
  """

  use Phoenix.Channel

  @impl true
  def join(topic, payload, socket) do
    case authorize(topic, payload, socket) do
      :ok -> {:ok, socket}
      {:ok, socket} -> {:ok, socket}
      {:error, reason} -> {:error, %{reason: to_string(reason)}}
    end
  end

  @impl true
  def handle_in("ping", _payload, socket) do
    {:reply, {:ok, %{"status" => "pong"}}, socket}
  end

  def handle_in("eval", %{"code" => code} = params, socket) when is_binary(code) do
    vars = Map.get(params, "vars", [])
    aliases = resolve_aliases(Map.get(params, "aliases"))
    runtime_import = Map.get(params, "runtime_import", "@beam-js/runtime")

    case BeamJS.Eval.compile_string(code,
           vars: vars,
           aliases: aliases,
           runtime_import: runtime_import
         ) do
      {:ok, %{module: mod_name, ast: ast}} ->
        # Encode/decode through :json -> Jason-safe terms (maps with string keys & JSON values)
        ast_map = ast |> BeamJS.to_json() |> Jason.decode!()
        {:reply, {:ok, %{"module" => mod_name, "ast" => ast_map}}, socket}

      {:error, reason} ->
        {:reply, {:error, %{"reason" => reason}}, socket}
    end
  end

  def handle_in("eval", _params, socket) do
    {:reply, {:error, %{"reason" => "missing \"code\" binary parameter"}}, socket}
  end

  defp authorize(topic, payload, socket) do
    case Application.get_env(:beam_js_phoenix, :authorize) do
      nil -> :ok
      fun when is_function(fun, 3) -> fun.(topic, payload, socket)
    end
  end

  defp resolve_aliases(nil) do
    Application.get_env(:beam_js_phoenix, :eval_aliases, [])
  end

  defp resolve_aliases(requested) when is_list(requested) do
    allowed =
      Application.get_env(:beam_js_phoenix, :allowed_aliases, [BeamJS.JS, BeamJS.DOM])
      |> MapSet.new(&Atom.to_string/1)

    requested
    |> Enum.filter(fn name ->
      is_binary(name) and (MapSet.member?(allowed, name) or MapSet.member?(allowed, "Elixir." <> name))
    end)
    |> Enum.map(fn name ->
      full = if String.starts_with?(name, "Elixir."), do: name, else: "Elixir." <> name
      String.to_existing_atom(full)
    end)
  end
end
