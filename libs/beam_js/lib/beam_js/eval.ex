defmodule BeamJS.Eval do
  @moduledoc """
  Compiles an Elixir expression string (as passed to `Code.eval_string/1,2`)
  into a minimal `.beam` -> ESTree AST module that accepts a `binding` map
  and returns `{result, updated_binding_map}`.

  Designed for remote compilation (e.g. via `BeamJS.Phoenix.Channel`):
  only the variable *names* are sent to the server, while the actual BEAM
  values (including `Pid`, `JsRef`, `Fun`, etc.) stay inside the browser VM.
  """

  @forbidden_forms [:import, :require, :use, :defmodule, :defmacro, :defmacrop, :defprotocol, :defimpl]

  @doc """
  Parses and compiles `code` into an ESTree `Program` AST containing only the
  generated eval module (assuming `BeamJS.Kernel` is already loaded on the target VM).

  Options:
    * `:vars` - list of variable names (atoms or strings) present in the input binding (default: `[]`)
    * `:aliases` - list of module atoms to `alias` inside the eval scope (default: `[]`)
    * `:module` - explicit module atom (default: unique generated module name)
    * `:runtime_import` - runtime import specifier (default: `"@beam-vm/runtime"`)
  """
  def compile_string(code, opts \\ []) when is_binary(code) do
    vars =
      opts
      |> Keyword.get(:vars, [])
      |> Enum.map(&normalize_var_name/1)
      |> Enum.uniq()

    aliases = Keyword.get(opts, :aliases, [])
    runtime_import = Keyword.get(opts, :runtime_import, "@beam-vm/runtime")

    mod_name =
      Keyword.get_lazy(opts, :module, fn ->
        :"Elixir.BeamJS.Eval.M#{System.unique_integer([:positive, :monotonic])}"
      end)

    with {:ok, quoted} <- parse_code(code),
         :ok <- validate_ast(quoted) do
      assigned_vars = extract_top_level_assigned_vars(quoted)
      out_vars = Enum.uniq(vars ++ assigned_vars)

      binding_param = Macro.var(:beam_js_binding, __MODULE__)
      result_var = Macro.var(:beam_js_result, __MODULE__)

      unpack_stmts =
        Enum.map(vars, fn v ->
          quote do
            unquote(Macro.var(v, nil)) = :maps.get(unquote(v), unquote(binding_param))
          end
        end)

      alias_stmts =
        Enum.map(aliases, fn mod ->
          quote do
            alias unquote(mod)
          end
        end)

      out_map_pairs =
        Enum.map(out_vars, fn v ->
          {v, Macro.var(v, nil)}
        end)

      out_map_ast = {:%{}, [], out_map_pairs}

      body_exprs = unwrap_block(quoted)

      {init_exprs, last_expr} =
        case body_exprs do
          [] -> {[], nil}
          list -> Enum.split(list, -1) |> then(fn {init, [last]} -> {init, last} end)
        end

      module_ast =
        quote do
          defmodule unquote(mod_name) do
            @compile {:no_warn_undefined,
                      [
                        :beam_js_kernel_access,
                        :beam_js_kernel_core,
                        :beam_js_kernel_inspect,
                        :beam_js_kernel_regex,
                        :beam_js_kernel_struct,
                        :beam_js_kernel_slice,
                        :beam_js_kernel_convert,
                        :beam_js_kernel_timeout,
                        :beam_js_kernel_exception,
                        :beam_js_kernel_membership
                      ]}
            import Kernel, only: []
            import BeamJS.Kernel
            unquote_splicing(alias_stmts)

            def __eval__(unquote(binding_param)) do
              unquote_splicing(unpack_stmts)
              unquote_splicing(init_exprs)
              unquote(result_var) = unquote(last_expr)
              {unquote(result_var), unquote(out_map_ast)}
            end
          end
        end

      prev_ignore = Code.get_compiler_option(:ignore_module_conflict)
      Code.put_compiler_option(:ignore_module_conflict, true)

      try do
        compiled = Code.compile_quoted(module_ast)

        # Include candidate stdlib/alias modules so DCE bundles ONLY the exact
        # Kernel/JS/DOM functions reachable from this eval expression!
        candidate_mods =
          ([BeamJS.Kernel] ++ aliases)
          |> Enum.uniq()
          |> Enum.flat_map(fn mod ->
            case :code.get_object_code(mod) do
              {^mod, bin, _} -> [{mod, bin}]
              :error -> []
            end
          end)

        ast =
          BeamJS.AOT.compile_modules(
            candidate_mods ++ compiled,
            runtime_import: runtime_import,
            entry: {mod_name, :__eval__, 1},
            tree_shake: true
          )

        {:ok, %{module: Atom.to_string(mod_name), ast: ast}}
      rescue
        e -> {:error, Exception.message(e)}
      after
        Code.put_compiler_option(:ignore_module_conflict, prev_ignore)
        :code.purge(mod_name)
        :code.delete(mod_name)
      end
    end
  end

  defp parse_code(code) do
    case Code.string_to_quoted(code) do
      {:ok, quoted} ->
        {:ok, quoted}

      {:error, {meta, msg, token}} ->
        line = Keyword.get(meta, :line, 1)
        {:error, "syntax error on line #{line}: #{IO.iodata_to_binary(msg)}#{token}"}
    end
  end

  defp validate_ast(ast) do
    found =
      Macro.prewalk(ast, nil, fn
        {form, _, _} = node, nil when form in @forbidden_forms ->
          {node, form}

        node, acc ->
          {node, acc}
      end)
      |> elem(1)

    case found do
      nil -> :ok
      form -> {:error, "disallowed form in remote eval: #{form}"}
    end
  end

  defp unwrap_block({:__block__, _, exprs}), do: exprs
  defp unwrap_block(expr), do: [expr]

  defp extract_top_level_assigned_vars(quoted) do
    quoted
    |> unwrap_block()
    |> Enum.flat_map(fn
      {:=, _, [lhs, _rhs]} -> extract_pattern_vars(lhs)
      _ -> []
    end)
    |> Enum.uniq()
  end

  defp extract_pattern_vars(lhs) do
    {_ast, vars} =
      Macro.prewalk(lhs, [], fn
        {:^, _, [_]} = node, acc ->
          {node, acc}

        {name, _, ctx} = node, acc when is_atom(name) and is_atom(ctx) ->
          str = Atom.to_string(name)

          if String.starts_with?(str, "_") or name in [:__MODULE__, :__ENV__, :__DIR__, :__CALLER__] do
            {node, acc}
          else
            {node, [name | acc]}
          end

        node, acc ->
          {node, acc}
      end)

    Enum.reverse(vars)
  end

  defp normalize_var_name(v) when is_atom(v), do: v
  defp normalize_var_name(v) when is_binary(v), do: String.to_atom(v)
end
