defmodule BeamJS.Kernel do
  import Kernel, only: [defmacro: 2, @: 1]

  @compile {:no_warn_undefined,
            [
              :beam_js_kernel_access,
              :beam_js_kernel_inspect,
              :beam_js_kernel_regex,
              :beam_js_kernel_struct,
              :beam_js_kernel_slice,
              :beam_js_kernel_convert,
              :beam_js_kernel_timeout,
              :beam_js_kernel_exception,
              :beam_js_kernel_membership
            ]}

  alias BeamJS.Kernel.AccessMacros
  alias BeamJS.Kernel.GuardRewriter
  alias BeamJS.Kernel.Macros
  alias BeamJS.Kernel.Sigils

  @moduledoc """
  Complete Elixir 1.19 (and 1.20) `Kernel` implementation for `BeamJS`.

  Provides 100% coverage of all 85 `Kernel` functions and all 76 `Kernel` macros.
  Complex runtime primitives (Access paths, Inspect, Regex, Structs, Binary Slice,
  Conversions, Timeouts, Exceptions, Enumerable membership) are split into modular,
  independently tree-shakeable `@beam-vm/runtime` BIF modules modeled after
  `Code.eval_string`'s extension architecture.
  """

  # ============================================================================
  # 1. Compile-time Definition & Module Macros (26 macros)
  # ============================================================================

  defmacro def(call) do
    call = GuardRewriter.rewrite_head(call)

    quote do
      Kernel.def(unquote(call))
    end
  end

  defmacro def(call, expr) do
    call = GuardRewriter.rewrite_head(call)
    expr = GuardRewriter.rewrite_ast(expr)

    quote do
      Kernel.def(unquote(call), unquote(expr))
    end
  end

  defmacro defp(call) do
    call = GuardRewriter.rewrite_head(call)

    quote do
      Kernel.defp(unquote(call))
    end
  end

  defmacro defp(call, expr) do
    call = GuardRewriter.rewrite_head(call)
    expr = GuardRewriter.rewrite_ast(expr)

    quote do
      Kernel.defp(unquote(call), unquote(expr))
    end
  end

  defmacro defmacro(call) do
    call = GuardRewriter.rewrite_head(call)

    quote do
      Kernel.defmacro(unquote(call))
    end
  end

  defmacro defmacro(call, expr) do
    call = GuardRewriter.rewrite_head(call)
    expr = GuardRewriter.rewrite_ast(expr)

    quote do
      Kernel.defmacro(unquote(call), unquote(expr))
    end
  end

  defmacro defmacrop(call) do
    call = GuardRewriter.rewrite_head(call)

    quote do
      Kernel.defmacrop(unquote(call))
    end
  end

  defmacro defmacrop(call, expr) do
    call = GuardRewriter.rewrite_head(call)
    expr = GuardRewriter.rewrite_ast(expr)

    quote do
      Kernel.defmacrop(unquote(call), unquote(expr))
    end
  end

  defmacro defguard(guard) do
    guard = GuardRewriter.rewrite_ast(guard)

    quote do
      Kernel.defguard(unquote(guard))
    end
  end

  defmacro defguardp(guard) do
    guard = GuardRewriter.rewrite_ast(guard)

    quote do
      Kernel.defguardp(unquote(guard))
    end
  end

  defmacro defdelegate(funs, opts) do
    quote do
      Kernel.defdelegate(unquote(funs), unquote(opts))
    end
  end

  defmacro defstruct(fields) do
    quote do
      Kernel.defstruct(unquote(fields))
    end
  end

  defmacro defexception(fields) do
    quote do
      Kernel.defexception(unquote(fields))
    end
  end

  defmacro defmodule(alias_ast, do: block) do
    block = GuardRewriter.rewrite_ast(block)

    quote do
      Kernel.defmodule unquote(alias_ast) do
        @compile {:no_warn_undefined,
                  [
                    :beam_js_kernel_access,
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
        unquote(block)
      end
    end
  end

  defmacro defoverridable(keywords_or_behaviour) do
    quote do
      Kernel.defoverridable(unquote(keywords_or_behaviour))
    end
  end

  defmacro defprotocol(name, do: block) do
    quote do
      Kernel.defprotocol(unquote(name), do: unquote(block))
    end
  end

  defmacro defimpl(name, opts) do
    quote do
      Kernel.defimpl(unquote(name), unquote(opts))
    end
  end

  defmacro defimpl(name, opts, do_block) do
    quote do
      Kernel.defimpl(unquote(name), unquote(opts), unquote(do_block))
    end
  end

  defmacro use(module) do
    quote do
      Kernel.use(unquote(module))
    end
  end

  defmacro use(module, opts) do
    quote do
      Kernel.use(unquote(module), unquote(opts))
    end
  end

  defmacro @expr do
    quote do
      Kernel.@(unquote(expr))
    end
  end

  defmacro var!(var) do
    quote do
      Kernel.var!(unquote(var))
    end
  end

  defmacro var!(var, context) do
    quote do
      Kernel.var!(unquote(var), unquote(context))
    end
  end

  defmacro alias!(alias_ast) do
    quote do
      Kernel.alias!(unquote(alias_ast))
    end
  end

  defmacro binding() do
    quote do
      Kernel.binding()
    end
  end

  defmacro binding(context) do
    quote do
      Kernel.binding(unquote(context))
    end
  end

  # ============================================================================
  # 2. Control Flow, Boolean, Guard & Operator Macros (25 macros)
  # ============================================================================

  defmacro if(condition, clauses), do: Macros.expand_if(condition, clauses)
  defmacro unless(condition, clauses), do: Macros.expand_unless(condition, clauses)
  defmacro !value, do: Macros.expand_bang(value)
  defmacro left |> right, do: Macro.pipe(left, right, 0)
  defmacro left and right, do: Macros.expand_and(left, right, __CALLER__)
  defmacro left or right, do: Macros.expand_or(left, right, __CALLER__)

  defmacro left && right do
    quote do
      case unquote(left) do
        x when :erlang.orelse(:erlang."=:="(x, false), :erlang."=:="(x, nil)) -> x
        _ -> unquote(right)
      end
    end
  end

  defmacro left || right do
    quote do
      case unquote(left) do
        x when :erlang.orelse(:erlang."=:="(x, false), :erlang."=:="(x, nil)) -> unquote(right)
        x -> x
      end
    end
  end

  defmacro left <> right do
    quote do
      <<unquote(left)::binary, unquote(right)::binary>>
    end
  end

  defmacro unquote(:..)() do
    Macro.escape(%Range{first: 0, last: -1, step: 1})
  end

  defmacro first..last, do: Macros.expand_range(first, last, __CALLER__)
  defmacro first..last//step, do: Macros.expand_range_step(first, last, step, __CALLER__)
  defmacro left in right, do: Macros.expand_in(left, right, __CALLER__)

  defmacro is_nil(term), do: Macros.expand_is_nil(term, __CALLER__)
  defmacro is_struct(term), do: Macros.expand_is_struct(term, __CALLER__)
  defmacro is_struct(term, name), do: Macros.expand_is_struct(term, name, __CALLER__)
  defmacro is_non_struct_map(term), do: Macros.expand_is_non_struct_map(term, __CALLER__)
  defmacro is_exception(term), do: Macros.expand_is_exception(term, __CALLER__)
  defmacro is_exception(term, name), do: Macros.expand_is_exception(term, name, __CALLER__)

  defmacro match?(pattern, expr) do
    pattern = GuardRewriter.rewrite_pattern(pattern)
    expr = GuardRewriter.rewrite_ast(expr)

    quote do
      case unquote(expr) do
        unquote(pattern) -> true
        _ -> false
      end
    end
  end

  defmacro destructure(left, right), do: Macros.expand_destructure(left, right)

  defmacro tap(value, fun) do
    quote do
      __tap_val = unquote(value)
      _ = unquote(fun).(__tap_val)
      __tap_val
    end
  end

  defmacro then(value, fun) do
    quote do
      unquote(fun).(unquote(value))
    end
  end

  defmacro dbg() do
    quote do
      :beam_js_kernel_exception.dbg(nil, "dbg()", [])
    end
  end

  defmacro dbg(code) do
    label = Macro.to_string(code)

    quote do
      :beam_js_kernel_exception.dbg(unquote(code), unquote(label), [])
    end
  end

  defmacro dbg(code, opts) do
    label = Macro.to_string(code)

    quote do
      :beam_js_kernel_exception.dbg(unquote(code), unquote(label), unquote(opts))
    end
  end

  # ============================================================================
  # 3. Access Path Macros (5 macros) -> modular :beam_js_kernel_access
  # ============================================================================

  defmacro get_in(path), do: AccessMacros.expand_get_in(path)
  defmacro put_in(path, value), do: AccessMacros.expand_put_in(path, value)
  defmacro update_in(path, fun), do: AccessMacros.expand_update_in(path, fun)
  defmacro pop_in(path), do: AccessMacros.expand_pop_in(path)
  defmacro get_and_update_in(path, fun), do: AccessMacros.expand_get_and_update_in(path, fun)

  # ============================================================================
  # 4. Exception Macros (5 macros) -> modular :beam_js_kernel_exception
  # ============================================================================

  defmacro raise(arg), do: Macros.expand_raise(arg)
  defmacro raise(exception, attrs), do: Macros.expand_raise(exception, attrs)
  defmacro reraise(arg, stacktrace), do: Macros.expand_reraise(arg, stacktrace)
  defmacro reraise(exception, attrs, stacktrace), do: Macros.expand_reraise(exception, attrs, stacktrace)

  # ============================================================================
  # 5. Conversion Macros (3 macros) -> modular :beam_js_kernel_convert
  # ============================================================================

  defmacro to_string(term), do: Macros.expand_to_string(term)

  defmacro to_charlist(term) do
    quote do
      :beam_js_kernel_convert.to_charlist(unquote(term))
    end
  end

  defmacro to_char_list(term) do
    quote do
      :beam_js_kernel_convert.to_charlist(unquote(term))
    end
  end

  # ============================================================================
  # 6. Sigil Macros (12 macros) -> BeamJS.Kernel.Sigils
  # ============================================================================

  defmacro sigil_s(term, modifiers), do: Sigils.expand_string(term, modifiers, true)
  defmacro sigil_S(term, modifiers), do: Sigils.expand_string(term, modifiers, false)
  defmacro sigil_c(term, modifiers), do: Sigils.expand_charlist(term, modifiers, true)
  defmacro sigil_C(term, modifiers), do: Sigils.expand_charlist(term, modifiers, false)
  defmacro sigil_w(term, modifiers), do: Sigils.expand_words(term, modifiers, true)
  defmacro sigil_W(term, modifiers), do: Sigils.expand_words(term, modifiers, false)
  defmacro sigil_r(term, modifiers), do: Sigils.expand_regex(term, modifiers, true)
  defmacro sigil_R(term, modifiers), do: Sigils.expand_regex(term, modifiers, false)
  defmacro sigil_D(term, modifiers), do: Sigils.expand_date(term, modifiers)
  defmacro sigil_T(term, modifiers), do: Sigils.expand_time(term, modifiers)
  defmacro sigil_N(term, modifiers), do: Sigils.expand_naive_datetime(term, modifiers)
  defmacro sigil_U(term, modifiers), do: Sigils.expand_utc_datetime(term, modifiers)

  # ============================================================================
  # 7. ALL 85 Elixir 1.19/1.20 Kernel Runtime Functions
  # ============================================================================

  # ---- Arithmetic & Math (16) ----
  Kernel.def(+value, do: :erlang.+(value))
  Kernel.def(-value, do: :erlang.-(value))
  Kernel.def(a + b, do: :erlang.+(a, b))
  Kernel.def(a - b, do: :erlang.-(a, b))
  Kernel.def(a * b, do: :erlang.*(a, b))
  Kernel.def(a / b, do: :erlang./(a, b))
  Kernel.def(div(a, b), do: :erlang.div(a, b))
  Kernel.def(rem(a, b), do: :erlang.rem(a, b))
  Kernel.def(abs(a), do: :erlang.abs(a))
  Kernel.def(ceil(a), do: :erlang.ceil(a))
  Kernel.def(floor(a), do: :erlang.floor(a))
  Kernel.def(round(a), do: :erlang.round(a))
  Kernel.def(trunc(a), do: :erlang.trunc(a))
  Kernel.def(min(a, b), do: :erlang.min(a, b))
  Kernel.def(max(a, b), do: :erlang.max(a, b))

  Kernel.def base ** exponent
             when :erlang.andalso(
                    :erlang.is_integer(base),
                    :erlang.andalso(:erlang.is_integer(exponent), :erlang.>=(exponent, 0))
                  ) do
    int_pow(base, exponent, 1)
  end

  Kernel.def base ** exponent
             when :erlang.andalso(:erlang.is_number(base), :erlang.is_number(exponent)) do
    :math.pow(base, exponent)
  end

  Kernel.def(_base ** _exponent, do: :erlang.error(:badarith))

  Kernel.defp(int_pow(_base, 0, acc), do: acc)

  Kernel.defp int_pow(base, exp, acc) do
    case :erlang.rem(exp, 2) do
      1 -> int_pow(:erlang.*(base, base), :erlang.div(exp, 2), :erlang.*(acc, base))
      0 -> int_pow(:erlang.*(base, base), :erlang.div(exp, 2), acc)
    end
  end

  # ---- Comparison & Boolean (9) ----
  Kernel.def(a == b, do: :erlang.==(a, b))
  Kernel.def(a != b, do: :erlang."/="(a, b))
  Kernel.def(a === b, do: :erlang."=:="(a, b))
  Kernel.def(a !== b, do: :erlang."=/="(a, b))
  Kernel.def(a < b, do: :erlang.<(a, b))
  Kernel.def(a <= b, do: :erlang."=<"(a, b))
  Kernel.def(a > b, do: :erlang.>(a, b))
  Kernel.def(a >= b, do: :erlang.>=(a, b))
  Kernel.def(not(a), do: :erlang.not(a))

  # ---- List & Regex Operators (3) ----
  Kernel.def(a ++ b, do: :erlang.++(a, b))
  Kernel.def(a -- b, do: :erlang.--(a, b))
  Kernel.def(left =~ right, do: :beam_js_kernel_regex.match(left, right))

  # ---- Type Guards (16) ----
  Kernel.def(is_atom(x), do: :erlang.is_atom(x))
  Kernel.def(is_binary(x), do: :erlang.is_binary(x))
  Kernel.def(is_bitstring(x), do: :erlang.is_bitstring(x))
  Kernel.def(is_boolean(x), do: :erlang.is_boolean(x))
  Kernel.def(is_float(x), do: :erlang.is_float(x))
  Kernel.def(is_function(x), do: :erlang.is_function(x))
  Kernel.def(is_function(x, arity), do: :erlang.is_function(x, arity))
  Kernel.def(is_integer(x), do: :erlang.is_integer(x))
  Kernel.def(is_list(x), do: :erlang.is_list(x))
  Kernel.def(is_map(x), do: :erlang.is_map(x))
  Kernel.def(is_map_key(map, key), do: :erlang.is_map_key(key, map))
  Kernel.def(is_number(x), do: :erlang.is_number(x))
  Kernel.def(is_pid(x), do: :erlang.is_pid(x))
  Kernel.def(is_port(x), do: :erlang.is_port(x))
  Kernel.def(is_reference(x), do: :erlang.is_reference(x))
  Kernel.def(is_tuple(x), do: :erlang.is_tuple(x))

  # ---- Collections, Tuples, Maps, Binaries (12) ----
  Kernel.def(hd(list), do: :erlang.hd(list))
  Kernel.def(tl(list), do: :erlang.tl(list))
  Kernel.def(length(list), do: :erlang.length(list))
  Kernel.def(tuple_size(tuple), do: :erlang.tuple_size(tuple))
  Kernel.def(elem(tuple, index), do: :erlang.element(:erlang.+(index, 1), tuple))

  Kernel.def(
    put_elem(tuple, index, value),
    do: :erlang.setelement(:erlang.+(index, 1), tuple, value)
  )

  Kernel.def(map_size(map), do: :erlang.map_size(map))
  Kernel.def(byte_size(bin), do: :erlang.byte_size(bin))
  Kernel.def(bit_size(bin), do: :erlang.bit_size(bin))
  Kernel.def(binary_part(binary, start, length), do: :erlang.binary_part(binary, start, length))
  Kernel.def(binary_slice(binary, range), do: :beam_js_kernel_slice.binary_slice(binary, range))

  Kernel.def(
    binary_slice(binary, start, length),
    do: :beam_js_kernel_slice.binary_slice(binary, start, length)
  )

  # ---- Access Functions (5) -> modular :beam_js_kernel_access ----
  Kernel.def(get_in(data, keys), do: :beam_js_kernel_access.get_in(data, keys))
  Kernel.def(put_in(data, keys, value), do: :beam_js_kernel_access.put_in(data, keys, value))
  Kernel.def(update_in(data, keys, fun), do: :beam_js_kernel_access.update_in(data, keys, fun))
  Kernel.def(pop_in(data, keys), do: :beam_js_kernel_access.pop_in(data, keys))

  Kernel.def(
    get_and_update_in(data, keys, fun),
    do: :beam_js_kernel_access.get_and_update_in(data, keys, fun)
  )

  # ---- Struct Functions (4) -> modular :beam_js_kernel_struct ----
  Kernel.def(struct(struct_or_mod), do: :beam_js_kernel_struct.struct(struct_or_mod, []))
  Kernel.def(struct(struct_or_mod, fields), do: :beam_js_kernel_struct.struct(struct_or_mod, fields))
  Kernel.def(struct!(struct_or_mod), do: :beam_js_kernel_struct.struct_bang(struct_or_mod, []))

  Kernel.def(
    struct!(struct_or_mod, fields),
    do: :beam_js_kernel_struct.struct_bang(struct_or_mod, fields)
  )

  # ---- Processes, Nodes, Control (15) ----
  Kernel.def(self(), do: :erlang.self())
  Kernel.def(make_ref(), do: :erlang.make_ref())
  Kernel.def(send(dest, msg), do: :erlang.send(dest, msg))
  Kernel.def(spawn(fun), do: :erlang.spawn(fun))
  Kernel.def(spawn(mod, fun, args), do: :erlang.spawn(mod, fun, args))
  Kernel.def(spawn_link(fun), do: :erlang.spawn_link(fun))
  Kernel.def(spawn_link(mod, fun, args), do: :erlang.spawn_link(mod, fun, args))
  Kernel.def(spawn_monitor(fun), do: :erlang.spawn_monitor(fun))
  Kernel.def(spawn_monitor(mod, fun, args), do: :erlang.spawn_monitor(mod, fun, args))
  Kernel.def(exit(reason), do: :erlang.exit(reason))
  Kernel.def(throw(term), do: :erlang.throw(term))
  Kernel.def(apply(fun, args), do: :erlang.apply(fun, args))
  Kernel.def(apply(mod, fun, args), do: :erlang.apply(mod, fun, args))
  Kernel.def(node(), do: :erlang.node())
  Kernel.def(node(arg), do: :erlang.node(arg))

  # ---- Reflection, Inspect, Timeout (5) ----
  Kernel.def(
    function_exported?(mod, fun, arity),
    do: :erlang.function_exported(mod, fun, arity)
  )

  Kernel.def macro_exported?(mod, macro_name, arity) do
    target_mod =
      case :erlang."=:="(mod, Kernel) do
        true -> BeamJS.Kernel
        false -> mod
      end

    macro_fun =
      :erlang.binary_to_atom(
        <<"MACRO-", :erlang.atom_to_binary(macro_name, :utf8)::binary>>,
        :utf8
      )

    :erlang.function_exported(target_mod, macro_fun, :erlang.+(arity, 1))
  end

  Kernel.def(inspect(term), do: :beam_js_kernel_inspect.inspect(term))
  Kernel.def(inspect(term, opts), do: :beam_js_kernel_inspect.inspect(term, opts))
  Kernel.def(to_timeout(duration), do: :beam_js_kernel_timeout.to_timeout(duration))

  # ---- Internal runtime helper for destructure/2 ----

  Kernel.def __destructure__(_list, 0), do: []
  Kernel.def __destructure__(nil, count), do: __destructure__([], count)
  Kernel.def __destructure__([], count), do: [nil | __destructure__([], :erlang.-(count, 1))]
  Kernel.def __destructure__([h | t], count), do: [h | __destructure__(t, :erlang.-(count, 1))]

  # ============================================================================
  # 8. Backward-compatible BeamJS.Kernel convenience helpers
  # ============================================================================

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
  Kernel.def(str_join([h], _sep), do: :beam_js_kernel_convert.to_string(h))

  Kernel.def str_join([h | t], sep) do
    <<:beam_js_kernel_convert.to_string(h)::binary, sep::binary, str_join(t, sep)::binary>>
  end
end
