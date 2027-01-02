defmodule BeamJS.Kernel.GuardRewriter do
  @moduledoc """
  Rewrites unqualified Elixir `Kernel` guard-safe BIF calls inside `when`
  clauses into direct `:erlang.*` guard BIF calls so that `BeamJS.Kernel`
  can export real `def` functions (100% parity with `Kernel.__info__(:functions)`)
  while still supporting every Elixir guard expression.
  """

  @direct_erlang_guards MapSet.new([
                          {:+, 1},
                          {:+, 2},
                          {:-, 1},
                          {:-, 2},
                          {:*, 2},
                          {:/, 2},
                          {:div, 2},
                          {:rem, 2},
                          {:abs, 1},
                          {:ceil, 1},
                          {:floor, 1},
                          {:round, 1},
                          {:trunc, 1},
                          {:min, 2},
                          {:max, 2},
                          {:==, 2},
                          {:<, 2},
                          {:>, 2},
                          {:>=, 2},
                          {:not, 1},
                          {:is_atom, 1},
                          {:is_binary, 1},
                          {:is_bitstring, 1},
                          {:is_boolean, 1},
                          {:is_float, 1},
                          {:is_function, 1},
                          {:is_function, 2},
                          {:is_integer, 1},
                          {:is_list, 1},
                          {:is_map, 1},
                          {:is_map_key, 2},
                          {:is_number, 1},
                          {:is_pid, 1},
                          {:is_port, 1},
                          {:is_reference, 1},
                          {:is_tuple, 1},
                          {:hd, 1},
                          {:tl, 1},
                          {:length, 1},
                          {:tuple_size, 1},
                          {:map_size, 1},
                          {:byte_size, 1},
                          {:bit_size, 1},
                          {:binary_part, 3},
                          {:self, 0},
                          {:node, 0},
                          {:node, 1}
                        ])

  @renamed_erlang_guards %{
    {:!=, 2} => :"/=",
    {:===, 2} => :"=:=",
    {:!==, 2} => :"=/=",
    {:<=, 2} => :"=<"
  }

  @doc """
  Walks an Elixir AST and rewrites guard clauses inside `when` expressions
  (function heads, `case`, `fn`, `receive`, `try`, `with`, `for`).
  """
  def rewrite_ast(ast) do
    Macro.prewalk(ast, fn
      {:when, meta, args} when is_list(args) and length(args) >= 2 ->
        {init, [guard]} = Enum.split(args, -1)
        {:when, meta, init ++ [rewrite_guard(guard)]}

      other ->
        other
    end)
  end

  @doc """
  Rewrites a single guard expression AST so all Kernel guard calls become
  direct `:erlang.*` guard BIFs (and `elem/2` becomes `:erlang.element(i + 1, t)`).
  """
  def rewrite_guard(guard_ast) do
    Macro.prewalk(guard_ast, fn
      # Already remote call to Kernel or BeamJS.Kernel
      {{:., _, [mod, name]}, meta, args}
      when mod in [Kernel, BeamJS.Kernel] and is_atom(name) and is_list(args) ->
        rewrite_call(name, meta, args)

      # Unqualified call in guard
      {name, meta, args} when is_atom(name) and is_list(args) ->
        rewrite_call(name, meta, args)

      other ->
        other
    end)
  end

  defp rewrite_call(:elem, meta, [tuple_ast, index_ast]) do
    inc = {{:., meta, [:erlang, :+]}, meta, [index_ast, 1]}
    {{:., meta, [:erlang, :element]}, meta, [inc, tuple_ast]}
  end

  defp rewrite_call(:is_map_key, meta, [map_ast, key_ast]) do
    {{:., meta, [:erlang, :is_map_key]}, meta, [key_ast, map_ast]}
  end

  defp rewrite_call(name, meta, args) do
    key = {name, length(args)}

    cond do
      MapSet.member?(@direct_erlang_guards, key) ->
        {{:., meta, [:erlang, name]}, meta, args}

      Map.has_key?(@renamed_erlang_guards, key) ->
        erl_name = Map.fetch!(@renamed_erlang_guards, key)
        {{:., meta, [:erlang, erl_name]}, meta, args}

      true ->
        {name, meta, args}
    end
  end
end
