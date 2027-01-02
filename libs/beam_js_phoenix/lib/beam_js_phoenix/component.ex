defmodule BeamJS.Phoenix.Component do
  @moduledoc """
  Unified `Phoenix.Component` extension supporting co-located `defserver`
  (Next.js `"use server"` style compile-time RPC split) and `defclient`
  (compiled to tree-shaken ESTree AST and hydrated via LiveView-style
  `handle_event/3` + fine-grained DOM slot diffing in the browser BEAM VM).

  Example:

      defmodule ArticleWeb.Components.LikeButton do
        use BeamJS.Phoenix.Component

        attr :slug, :string, required: true
        attr :initial_count, :integer, default: 0

        defserver increment(slug) do
          Article.Store.increment_likes(slug)
        end

        defclient handle_event("like", _params, state) do
          case increment(map_get(state, :slug, "")) do
            {:ok, count} -> map_put(state, :count, count)
            {:error, _} -> state
          end
        end

        def like_button(assigns) do
          ~H\"\"\"
          <.beam_island module={__MODULE__} id={"like-\#{@slug}"} state={%{slug: @slug, count: @initial_count}}>
            <button beam-click="like">👍 <span beam-text="count"><%= @initial_count %></span></button>
          </.beam_island>
          \"\"\"
        end
      end
  """

  defmacro __using__(_opts) do
    quote do
      use Phoenix.Component
      import BeamJS.Phoenix.Components, only: [beam_island: 1]
      import BeamJS.Phoenix.Component, only: [defserver: 2, defserver: 3, defclient: 2]

      Module.register_attribute(__MODULE__, :beam_server_actions, accumulate: true)
      Module.register_attribute(__MODULE__, :beam_client_defs, accumulate: true)
      @before_compile BeamJS.Phoenix.Component
    end
  end

  defmacro defserver(call, do: body) do
    build_defserver(call, [], body, __CALLER__.module)
  end

  defmacro defserver(call, opts, do: body) do
    build_defserver(call, opts, body, __CALLER__.module)
  end

  defp build_defserver(call, opts, body, mod) do
    {fun_name, args} = extract_call(call)
    arity = length(args)
    auth = Keyword.get(opts, :auth, :public)

    param_vars =
      if arity == 0 do
        []
      else
        Enum.map(0..(arity - 1), &Macro.var(:"arg#{&1}", nil))
      end

    mod_str = Atom.to_string(mod)
    fun_str = Atom.to_string(fun_name)

    stub_ast =
      quote do
        def unquote(fun_name)(unquote_splicing(param_vars)) do
          :beam_js_server.call(unquote(mod_str), unquote(fun_str), [unquote_splicing(param_vars)])
        end
      end

    quote do
      @beam_server_actions {unquote(fun_name), unquote(arity), unquote(auth)}
      @beam_client_defs unquote(Macro.escape(stub_ast))
      def unquote(call), do: unquote(body)
    end
  end

  defmacro defclient(call, do: body) do
    client_fn_ast =
      quote do
        def unquote(call), do: unquote(body)
      end

    quote do
      @beam_client_defs unquote(Macro.escape(client_fn_ast))
    end
  end

  defmacro __before_compile__(env) do
    mod = env.module
    server_actions = Module.get_attribute(mod, :beam_server_actions) |> Enum.reverse()
    client_defs = Module.get_attribute(mod, :beam_client_defs) |> Enum.reverse()

    has_mount =
      Enum.any?(client_defs, fn
        {:def, _, [{:mount, _, args}, _]} when is_list(args) and length(args) == 2 -> true
        _ -> false
      end)

    has_handle_event =
      Enum.any?(client_defs, fn
        {:def, _, [{:handle_event, _, args}, _]} when is_list(args) and length(args) == 3 -> true
        _ -> false
      end)

    auto_mount_defs =
      if not has_mount and has_handle_event do
        [
          quote do
            def __island_loop__(root, state, cleanup_handle) do
              receive do
                {:beam_event, event, params} ->
                  next_state = handle_event(event, params, state)
                  BeamJS.DOM.patch_slots(root, next_state)
                  __island_loop__(root, next_state, cleanup_handle)

                :unmount ->
                  BeamJS.DOM.cleanup(cleanup_handle)
                  :ok
              end
            end
          end,
          quote do
            def mount(root, initial_state) do
              spawn(fn ->
                cleanup_handle = BeamJS.DOM.bind_island(root, self())
                BeamJS.DOM.patch_slots(root, initial_state)
                __island_loop__(root, initial_state, cleanup_handle)
              end)
            end
          end
        ]
      else
        []
      end

    client_mod = Module.concat(mod, Client)

    client_block =
      {:__block__, [],
       [
         quote(do: @compile({:no_warn_undefined, :beam_js_server})),
         quote(do: alias(BeamJS.DOM)),
         quote(do: alias(BeamJS.JS))
       ] ++ client_defs ++ auto_mount_defs}

    quote do
      def __beam_server_actions__, do: unquote(Macro.escape(server_actions))
      def __beam_client_module__, do: unquote(client_mod)

      def __beam_ast_json__(runtime_import \\ "/assets/beam-js-runtime.js") do
        cache_key = {__MODULE__, :beam_ast_json, runtime_import}

        case :persistent_term.get(cache_key, :miss) do
          :miss ->
            json =
              BeamJS.compile_quoted(
                unquote(Macro.escape(client_block)),
                module: unquote(client_mod),
                entry: {:mount, 2},
                extra_modules: [BeamJS.JS, BeamJS.DOM],
                runtime_import: runtime_import,
                format: :json
              )

            :persistent_term.put(cache_key, json)
            json

          cached ->
            cached
        end
      end
    end
  end

  defp extract_call({:when, _, [call, _guard]}), do: extract_call(call)
  defp extract_call({name, _, args}) when is_atom(name) and is_list(args), do: {name, args}
  defp extract_call({name, _, nil}) when is_atom(name), do: {name, []}
end
