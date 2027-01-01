defmodule BeamJS.Phoenix.Channel do
  @moduledoc """
  Phoenix Channel handling:
    1. `"eval"` — remote `Code.eval_string/1,2` compilation into ESTree AST JSON
    2. `"server_action"` — safe RPC dispatch for `defserver` actions declared in
       `BeamJS.Phoenix.Component` modules, with full server error + stacktrace
       passthrough to the browser console.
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
        ast_map = ast |> BeamJS.to_json() |> Jason.decode!()
        {:reply, {:ok, %{"module" => mod_name, "ast" => ast_map}}, socket}

      {:error, reason} ->
        {:reply, {:error, %{"reason" => reason}}, socket}
    end
  end

  def handle_in("eval", _params, socket) do
    {:reply, {:error, %{"reason" => "missing \"code\" binary parameter"}}, socket}
  end

  def handle_in(
        "server_action",
        %{"module" => mod_str, "action" => action_str, "args" => args},
        socket
      )
      when is_binary(mod_str) and is_binary(action_str) and is_list(args) do
    with {:ok, mod} <- resolve_existing_module(mod_str),
         {:ok, action, auth} <- lookup_server_action(mod, action_str, length(args)),
         :ok <- authorize_action(auth, socket) do
      try do
        result = apply(mod, action, args)
        {:reply, {:ok, %{"result" => result}}, socket}
      rescue
        e ->
          stack = Exception.format_stacktrace(__STACKTRACE__)

          {:reply,
           {:error,
            %{
              "type" => inspect(e.__struct__),
              "message" => Exception.message(e),
              "stacktrace" => stack
            }}, socket}
      catch
        kind, reason ->
          {:reply,
           {:error,
            %{
              "type" => to_string(kind),
              "message" => inspect(reason)
            }}, socket}
      end
    else
      {:error, reason} ->
        {:reply, {:error, %{"message" => reason, "reason" => reason}}, socket}
    end
  end

  def handle_in("server_action", _params, socket) do
    {:reply, {:error, %{"message" => "invalid server_action payload"}}, socket}
  end

  defp resolve_existing_module(mod_str) do
    try do
      mod = String.to_existing_atom(mod_str)

      if function_exported?(mod, :__beam_server_actions__, 0) do
        {:ok, mod}
      else
        {:error, "module #{mod_str} has no registered defserver actions"}
      end
    rescue
      ArgumentError -> {:error, "unknown module #{mod_str}"}
    end
  end

  defp lookup_server_action(mod, action_str, arity) do
    actions = mod.__beam_server_actions__()

    case Enum.find(actions, fn {fun, a, _auth} ->
           Atom.to_string(fun) == action_str and a == arity
         end) do
      {fun, ^arity, auth} -> {:ok, fun, auth}
      nil -> {:error, "disallowed server action #{inspect(mod)}.#{action_str}/#{arity}"}
    end
  end

  defp authorize_action(:public, _socket), do: :ok

  defp authorize_action(:admin, socket) do
    if socket.assigns[:admin] == true do
      :ok
    else
      {:error, "unauthorized: admin required"}
    end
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
      is_binary(name) and
        (MapSet.member?(allowed, name) or MapSet.member?(allowed, "Elixir." <> name))
    end)
    |> Enum.map(fn name ->
      full = if String.starts_with?(name, "Elixir."), do: name, else: "Elixir." <> name
      String.to_existing_atom(full)
    end)
  end
end
