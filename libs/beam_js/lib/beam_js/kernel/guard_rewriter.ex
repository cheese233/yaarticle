defmodule BeamJS.Kernel.GuardRewriter do
  @moduledoc """
  Rewrites unqualified Elixir `Kernel` guard-safe BIF calls inside `when`
  clauses, match patterns (`++`, unary `+`/`-`, bitstring `size(...)`), and
  function heads into direct `:erlang.*` calls so that `BeamJS.Kernel` can
  export real `def` functions (100% parity with `Kernel.__info__(:functions)`)
  while supporting every Elixir guard and pattern form.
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
  Rewrites a function/macro head (`def foo(pat1, pat2) when guard`) so pattern
  arguments and guard expressions compile cleanly under `BeamJS.Kernel`.
  """
  def rewrite_head({:when, meta, args}) when is_list(args) and length(args) >= 2 do
    {init, [guard]} = Enum.split(args, -1)
    rewritten_init = Enum.map(init, &rewrite_head_call/1)
    {:when, meta, rewritten_init ++ [rewrite_guard(guard)]}
  end

  def rewrite_head(call), do: rewrite_head_call(call)

  defp rewrite_head_call({name, meta, args}) when is_atom(name) and is_list(args) do
    {name, meta, Enum.map(args, &rewrite_param/1)}
  end

  defp rewrite_head_call(other), do: other

  defp rewrite_param({:\\, meta, [pat, default_expr]}) do
    {:\\, meta, [rewrite_pattern(pat), rewrite_ast(default_expr)]}
  end

  defp rewrite_param(pat), do: rewrite_pattern(pat)

  @doc """
  Walks an Elixir AST and rewrites:
    * `when` guard expressions
    * match patterns on the LHS of `=`, `<-`, and `->` clauses
    * bitstring `size(...)` specifiers everywhere
  """
  def rewrite_ast(ast) do
    do_rewrite_ast(ast)
  end

  # Clause arrow: `pattern -> body` (and `pattern when guard -> body`, including 0-arg `fn () when g -> ... end`)
  defp do_rewrite_ast({:->, meta, [lhs_list, rhs]}) when is_list(lhs_list) do
    rewritten_lhs =
      Enum.map(lhs_list, fn
        {:when, wm, wargs} when is_list(wargs) and length(wargs) >= 1 ->
          {pats, [guard]} = Enum.split(wargs, -1)
          {:when, wm, Enum.map(pats, &rewrite_pattern/1) ++ [rewrite_guard(guard)]}

        pat ->
          rewrite_pattern(pat)
      end)

    {:->, meta, [rewritten_lhs, do_rewrite_ast(rhs)]}
  end

  # Standalone `when` (e.g. inside `defguard` or `match?/2` pattern)
  defp do_rewrite_ast({:when, meta, args}) when is_list(args) and length(args) >= 2 do
    {init, [guard]} = Enum.split(args, -1)
    {:when, meta, Enum.map(init, &rewrite_pattern/1) ++ [rewrite_guard(guard)]}
  end

  # Match expression `lhs = rhs`
  defp do_rewrite_ast({:=, meta, [lhs, rhs]}) do
    {:=, meta, [rewrite_pattern(lhs), do_rewrite_ast(rhs)]}
  end

  # Generator `lhs <- rhs` (used in `with` and `for`)
  defp do_rewrite_ast({:<-, meta, [lhs, rhs]}) do
    {:<-, meta, [rewrite_pattern(lhs), do_rewrite_ast(rhs)]}
  end

  # Bitstring construction/expression `<<...>>`
  defp do_rewrite_ast({:<<>>, meta, segs}) when is_list(segs) do
    {:<<>>, meta, Enum.map(segs, &rewrite_bitstring_expr_seg/1)}
  end

  defp do_rewrite_ast({form, meta, args}) when is_list(args) do
    {do_rewrite_ast(form), meta, Enum.map(args, &do_rewrite_ast/1)}
  end

  defp do_rewrite_ast({a, b}) do
    {do_rewrite_ast(a), do_rewrite_ast(b)}
  end

  defp do_rewrite_ast(list) when is_list(list) do
    Enum.map(list, &do_rewrite_ast/1)
  end

  defp do_rewrite_ast(other), do: other

  @doc """
  Rewrites a match pattern AST so `++`, unary `+`/`-`, and bitstring `size(...)`
  compile cleanly under `BeamJS.Kernel`.
  """
  def rewrite_pattern({:^, meta, [inner]}) do
    # Pinned expression is evaluated, not a pattern
    {:^, meta, [do_rewrite_ast(inner)]}
  end

  def rewrite_pattern({:++, meta, [left, right]}) do
    {{:., meta, [Kernel, :++]}, meta, [rewrite_pattern(left), rewrite_pattern(right)]}
  end

  def rewrite_pattern({:+, meta, [arg]}) do
    {{:., meta, [Kernel, :+]}, meta, [rewrite_pattern(arg)]}
  end

  def rewrite_pattern({:-, meta, [arg]}) do
    {{:., meta, [Kernel, :-]}, meta, [rewrite_pattern(arg)]}
  end

  def rewrite_pattern({:=, meta, [left, right]}) do
    {:=, meta, [rewrite_pattern(left), rewrite_pattern(right)]}
  end

  def rewrite_pattern({:when, meta, args}) when is_list(args) and length(args) >= 2 do
    {pats, [guard]} = Enum.split(args, -1)
    {:when, meta, Enum.map(pats, &rewrite_pattern/1) ++ [rewrite_guard(guard)]}
  end

  def rewrite_pattern({:<<>>, meta, segs}) when is_list(segs) do
    {:<<>>, meta, Enum.map(segs, &rewrite_bitstring_pat_seg/1)}
  end

  def rewrite_pattern({:%{}, meta, kvs}) when is_list(kvs) do
    rewritten_kvs =
      Enum.map(kvs, fn
        {k, v} -> {do_rewrite_ast(k), rewrite_pattern(v)}
        other -> rewrite_pattern(other)
      end)

    {:%{}, meta, rewritten_kvs}
  end

  def rewrite_pattern({:%, meta, [struct_mod, map_ast]}) do
    {:%, meta, [struct_mod, rewrite_pattern(map_ast)]}
  end

  def rewrite_pattern({:{}, meta, elems}) when is_list(elems) do
    {:{}, meta, Enum.map(elems, &rewrite_pattern/1)}
  end

  def rewrite_pattern({:|, meta, [head, tail]}) do
    {:|, meta, [rewrite_pattern(head), rewrite_pattern(tail)]}
  end

  def rewrite_pattern({:<>, meta, [left, right]}) do
    {:<>, meta, [rewrite_pattern(left), rewrite_pattern(right)]}
  end

  def rewrite_pattern({a, b}) do
    {rewrite_pattern(a), rewrite_pattern(b)}
  end

  def rewrite_pattern(list) when is_list(list) do
    Enum.map(list, &rewrite_pattern/1)
  end

  def rewrite_pattern(other), do: other

  defp rewrite_bitstring_pat_seg({:"::", meta, [val, spec]}) do
    {:"::", meta, [rewrite_pattern(val), rewrite_bitstring_spec(spec)]}
  end

  defp rewrite_bitstring_pat_seg(seg), do: rewrite_pattern(seg)

  defp rewrite_bitstring_expr_seg({:"::", meta, [val, spec]}) do
    {:"::", meta, [do_rewrite_ast(val), rewrite_bitstring_spec(spec)]}
  end

  defp rewrite_bitstring_expr_seg(seg), do: do_rewrite_ast(seg)

  defp rewrite_bitstring_spec({:-, meta, [left, right]}) do
    {:-, meta, [rewrite_bitstring_spec(left), rewrite_bitstring_spec(right)]}
  end

  defp rewrite_bitstring_spec({:size, meta, [expr]}) do
    {:size, meta, [rewrite_guard(expr)]}
  end

  defp rewrite_bitstring_spec({:unit, meta, [expr]}) do
    {:unit, meta, [rewrite_guard(expr)]}
  end

  defp rewrite_bitstring_spec({:*, meta, [a, b]}) do
    {:*, meta, [rewrite_guard(a), rewrite_guard(b)]}
  end

  defp rewrite_bitstring_spec(other), do: other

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
