defmodule BeamJS.Kernel do
  import Kernel, only: [defmacro: 2, @: 1]

  @moduledoc """
  Custom minimal Elixir Kernel subset compiled to .beam and AOT-compiled to JS.
  Used inside `BeamJS.compile do ... end` with host `Kernel` excluded via
  `import Kernel, only: []`.
  """

  # ---- Compile-time definition macros (delegate to Elixir's def/defp at compile time) ----

  defmacro def(call, expr) do
    quote do
      Kernel.def(unquote(call), unquote(expr))
    end
  end

  defmacro defp(call, expr) do
    quote do
      Kernel.defp(unquote(call), unquote(expr))
    end
  end

  # ---- Control flow macros ----

  defmacro if(condition, clauses) do
    do_clause = Keyword.get(clauses, :do, nil)
    else_clause = Keyword.get(clauses, :else, nil)

    quote do
      case unquote(condition) do
        x when :erlang.or(:erlang."=:="(x, false), :erlang."=:="(x, nil)) ->
          unquote(else_clause)

        _ ->
          unquote(do_clause)
      end
    end
  end

  defmacro unless(condition, clauses) do
    do_clause = Keyword.get(clauses, :do, nil)
    else_clause = Keyword.get(clauses, :else, nil)

    quote do
      case unquote(condition) do
        x when :erlang.or(:erlang."=:="(x, false), :erlang."=:="(x, nil)) ->
          unquote(do_clause)

        _ ->
          unquote(else_clause)
      end
    end
  end

  # ---- Pipe & short-circuit boolean macros ----

  defmacro left |> right do
    Macro.pipe(left, right, 0)
  end

  defmacro left and right do
    quote do
      case unquote(left) do
        true -> unquote(right)
        false -> false
      end
    end
  end

  defmacro left or right do
    quote do
      case unquote(left) do
        true -> true
        false -> unquote(right)
      end
    end
  end

  defmacro left && right do
    quote do
      case unquote(left) do
        x when :erlang.or(:erlang."=:="(x, false), :erlang."=:="(x, nil)) -> x
        _ -> unquote(right)
      end
    end
  end

  defmacro left || right do
    quote do
      case unquote(left) do
        x when :erlang.or(:erlang."=:="(x, false), :erlang."=:="(x, nil)) -> unquote(right)
        x -> x
      end
    end
  end

  defmacro left <> right do
    quote do
      <<unquote(left)::binary, unquote(right)::binary>>
    end
  end

  # ---- Runtime functions (compiled to .beam and AOT-compiled to JS) ----

  Kernel.def(a + b, do: :erlang.+(a, b))
  Kernel.def(a - b, do: :erlang.-(a, b))
  Kernel.def(a * b, do: :erlang.*(a, b))
  Kernel.def(a / b, do: :erlang./(a, b))
  Kernel.def(div(a, b), do: :erlang.div(a, b))
  Kernel.def(rem(a, b), do: :erlang.rem(a, b))
  Kernel.def(abs(a), do: :erlang.abs(a))
  Kernel.def(min(a, b), do: :erlang.min(a, b))
  Kernel.def(max(a, b), do: :erlang.max(a, b))

  Kernel.def(a == b, do: :erlang.==(a, b))
  Kernel.def(a != b, do: :erlang."/="(a, b))
  Kernel.def(a === b, do: :erlang."=:="(a, b))
  Kernel.def(a !== b, do: :erlang."=/="(a, b))
  Kernel.def(a < b, do: :erlang.<(a, b))
  Kernel.def(a <= b, do: :erlang."=<"(a, b))
  Kernel.def(a > b, do: :erlang.>(a, b))
  Kernel.def(a >= b, do: :erlang.>=(a, b))

  Kernel.def(not(a), do: :erlang.not(a))

  Kernel.def !a do
    case a do
      false -> true
      nil -> true
      _ -> false
    end
  end

  Kernel.def(a ++ b, do: :erlang.++(a, b))
  Kernel.def(a -- b, do: :erlang.--(a, b))

  Kernel.def(hd(list), do: :erlang.hd(list))
  Kernel.def(tl(list), do: :erlang.tl(list))
  Kernel.def(length(list), do: :erlang.length(list))
  Kernel.def(tuple_size(tuple), do: :erlang.tuple_size(tuple))
  Kernel.def(elem(tuple, index), do: :erlang.element(:erlang.+(index, 1), tuple))
  Kernel.def(put_elem(tuple, index, value), do: :erlang.setelement(:erlang.+(index, 1), tuple, value))
  Kernel.def(map_size(map), do: :erlang.map_size(map))
  Kernel.def(byte_size(bin), do: :erlang.byte_size(bin))

  Kernel.def(is_nil(x), do: :erlang."=:="(x, nil))
  Kernel.def(is_atom(x), do: :erlang.is_atom(x))
  Kernel.def(is_boolean(x), do: :erlang.is_boolean(x))
  Kernel.def(is_integer(x), do: :erlang.is_integer(x))
  Kernel.def(is_float(x), do: :erlang.is_float(x))
  Kernel.def(is_number(x), do: :erlang.is_number(x))
  Kernel.def(is_binary(x), do: :erlang.is_binary(x))
  Kernel.def(is_list(x), do: :erlang.is_list(x))
  Kernel.def(is_tuple(x), do: :erlang.is_tuple(x))
  Kernel.def(is_map(x), do: :erlang.is_map(x))
  Kernel.def(is_pid(x), do: :erlang.is_pid(x))
  Kernel.def(is_function(x), do: :erlang.is_function(x))

  Kernel.def to_string(term) do
    case :erlang.is_binary(term) do
      true ->
        term

      false ->
        case :erlang.is_integer(term) do
          true ->
            :erlang.integer_to_binary(term)

          false ->
            case :erlang.is_float(term) do
              true ->
                :erlang.float_to_binary(term)

              false ->
                case :erlang.is_atom(term) do
                  true -> :erlang.atom_to_binary(term, :utf8)
                  false -> :erlang.error(:badarg)
                end
            end
        end
    end
  end

  Kernel.def inspect(nil), do: "nil"
  Kernel.def inspect(true), do: "true"
  Kernel.def inspect(false), do: "false"

  Kernel.def inspect(term) do
    cond do
      :erlang.is_integer(term) ->
        :erlang.integer_to_binary(term)

      :erlang.is_float(term) ->
        :erlang.float_to_binary(term)

      :erlang.is_atom(term) ->
        <<":", :erlang.atom_to_binary(term, :utf8)::binary>>

      :erlang.is_binary(term) ->
        <<"\"", term::binary, "\"">>

      :erlang.is_list(term) ->
        <<"[", inspect_join(term, "")::binary, "]">>

      :erlang.is_tuple(term) ->
        <<"{", inspect_join(:erlang.tuple_to_list(term), "")::binary, "}">>

      :erlang.is_map(term) ->
        <<"%{", inspect_map_pairs(:maps.to_list(term), "")::binary, "}">>

      :erlang.is_pid(term) ->
        "#PID<...>"

      :erlang.is_function(term) ->
        "#Function<...>"

      true ->
        "#Term<...>"
    end
  end

  Kernel.defp(inspect_join([], acc), do: acc)

  Kernel.defp inspect_join([h | t], "") do
    inspect_join(t, inspect(h))
  end

  Kernel.defp inspect_join([h | t], acc) do
    inspect_join(t, <<acc::binary, ", ", inspect(h)::binary>>)
  end

  Kernel.defp(inspect_map_pairs([], acc), do: acc)

  Kernel.defp inspect_map_pairs([{k, v} | t], "") do
    inspect_map_pairs(t, <<inspect(k)::binary, " => ", inspect(v)::binary>>)
  end

  Kernel.defp inspect_map_pairs([{k, v} | t], acc) do
    inspect_map_pairs(t, <<acc::binary, ", ", inspect(k)::binary, " => ", inspect(v)::binary>>)
  end

  # Processes
  Kernel.def(self(), do: :erlang.self())
  Kernel.def(make_ref(), do: :erlang.make_ref())
  Kernel.def(spawn(fun), do: :erlang.spawn(fun))
  Kernel.def(spawn(mod, fun, args), do: :erlang.spawn(mod, fun, args))
  Kernel.def(send(pid, msg), do: :erlang.send(pid, msg))

  # Minimal list/map/string helpers written in pure Elixir on our subset
  Kernel.def(map_get(map, key, default), do: :maps.get(key, map, default))
  Kernel.def(map_put(map, key, value), do: :maps.put(key, value, map))
  Kernel.def(map_delete(map, key), do: :maps.remove(key, map))
  Kernel.def(map_has_key?(map, key), do: :maps.is_key(key, map))
  Kernel.def(map_merge(m1, m2), do: :maps.merge(m1, m2))
  Kernel.def(map_keys(map), do: :maps.keys(map))

  Kernel.def(list_map(list, fun), do: :lists.map(fun, list))
  Kernel.def(list_filter(list, fun), do: :lists.filter(fun, list))
  Kernel.def(list_reverse(list), do: :lists.reverse(list))
  Kernel.def(list_foldl(list, acc, fun), do: :lists.foldl(fun, acc, list))

  Kernel.def(list_each([], _fun), do: :ok)

  Kernel.def list_each([h | t], fun) do
    fun.(h)
    list_each(t, fun)
  end

  Kernel.def(list_find([], _fun), do: nil)

  Kernel.def list_find([h | t], fun) do
    case fun.(h) do
      true -> h
      _ -> list_find(t, fun)
    end
  end

  Kernel.def(list_any?([], _fun), do: false)

  Kernel.def list_any?([h | t], fun) do
    case fun.(h) do
      true -> true
      _ -> list_any?(t, fun)
    end
  end

  Kernel.def(list_at([], _idx), do: nil)
  Kernel.def(list_at([h | _t], 0), do: h)
  Kernel.def(list_at([_h | t], idx), do: list_at(t, :erlang.-(idx, 1)))

  Kernel.def(str_trim(s), do: :string.trim(s))
  Kernel.def(str_downcase(s), do: :string.lowercase(s))

  Kernel.def str_contains?(s, pat) do
    case :string.find(s, pat) do
      :nomatch -> false
      _ -> true
    end
  end

  Kernel.def(str_split(s, sep), do: :binary.split(s, sep, [:global]))
  Kernel.def(str_replace(s, pat, rep), do: :binary.replace(s, pat, rep, [:global]))

  Kernel.def(str_join([], _sep), do: "")
  Kernel.def(str_join([h], _sep), do: to_string(h))

  Kernel.def str_join([h | t], sep) do
    <<to_string(h)::binary, sep::binary, str_join(t, sep)::binary>>
  end
end
