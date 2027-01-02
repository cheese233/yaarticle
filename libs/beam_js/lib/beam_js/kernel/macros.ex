defmodule BeamJS.Kernel.Macros do
  @moduledoc """
  Compile-time macro expansion builders for `BeamJS.Kernel`.
  Runs on the host Elixir compiler with normal host `Kernel` available so
  `BeamJS.Kernel` itself has zero self-shadowing.
  """

  alias BeamJS.Kernel.GuardRewriter

  def expand_if(condition, clauses) do
    do_clause = Keyword.get(clauses, :do, nil)
    else_clause = Keyword.get(clauses, :else, nil)

    quote generated: true do
      case unquote(condition) do
        x when :erlang.orelse(:erlang."=:="(x, false), :erlang."=:="(x, nil)) ->
          unquote(else_clause)

        _ ->
          unquote(do_clause)
      end
    end
  end

  def expand_unless(condition, clauses) do
    do_clause = Keyword.get(clauses, :do, nil)
    else_clause = Keyword.get(clauses, :else, nil)

    quote generated: true do
      case unquote(condition) do
        x when :erlang.orelse(:erlang."=:="(x, false), :erlang."=:="(x, nil)) ->
          unquote(do_clause)

        _ ->
          unquote(else_clause)
      end
    end
  end

  def expand_bang(value) do
    quote generated: true do
      case unquote(value) do
        x when :erlang.orelse(:erlang."=:="(x, false), :erlang."=:="(x, nil)) -> true
        _ -> false
      end
    end
  end

  def expand_and(left, right, caller) do
    if caller.context == :guard do
      l = left |> Macro.expand(caller) |> GuardRewriter.rewrite_guard()
      r = right |> Macro.expand(caller) |> GuardRewriter.rewrite_guard()

      quote do
        :erlang.andalso(unquote(l), unquote(r))
      end
    else
      quote generated: true do
        case unquote(left) do
          true -> unquote(right)
          false -> false
          other -> :erlang.error({:badbool, :and, other})
        end
      end
    end
  end

  def expand_or(left, right, caller) do
    if caller.context == :guard do
      l = left |> Macro.expand(caller) |> GuardRewriter.rewrite_guard()
      r = right |> Macro.expand(caller) |> GuardRewriter.rewrite_guard()

      quote do
        :erlang.orelse(unquote(l), unquote(r))
      end
    else
      quote generated: true do
        case unquote(left) do
          true -> true
          false -> unquote(right)
          other -> :erlang.error({:badbool, :or, other})
        end
      end
    end
  end

  def expand_range(first, last, caller) do
    cond do
      caller.context in [:match, :guard] ->
        quote do
          %{__struct__: Range, first: unquote(first), last: unquote(last)}
        end

      is_integer(first) and is_integer(last) ->
        step = if first <= last, do: 1, else: -1

        quote do
          %{__struct__: Range, first: unquote(first), last: unquote(last), step: unquote(step)}
        end

      true ->
        quote do
          __f = unquote(first)
          __l = unquote(last)

          case :erlang.andalso(:erlang.is_integer(__f), :erlang.is_integer(__l)) do
            true ->
              __s =
                case :erlang."=<"(__f, __l) do
                  true -> 1
                  false -> -1
                end

              %{__struct__: Range, first: __f, last: __l, step: __s}

            false ->
              :erlang.error(%{
                __struct__: ArgumentError,
                __exception__: true,
                message:
                  <<"ranges (first..last) expect both sides to be integers, got: ",
                    :beam_js_kernel_inspect.inspect(__f)::binary, "..",
                    :beam_js_kernel_inspect.inspect(__l)::binary>>
              })
          end
        end
    end
  end

  def expand_range_step(first, last, step, caller) do
    cond do
      caller.context in [:match, :guard] ->
        quote do
          %{__struct__: Range, first: unquote(first), last: unquote(last), step: unquote(step)}
        end

      is_integer(first) and is_integer(last) and is_integer(step) and step != 0 ->
        quote do
          %{__struct__: Range, first: unquote(first), last: unquote(last), step: unquote(step)}
        end

      true ->
        quote do
          __f = unquote(first)
          __l = unquote(last)
          __s = unquote(step)

          case :erlang.andalso(
                 :erlang.andalso(:erlang.is_integer(__f), :erlang.is_integer(__l)),
                 :erlang.andalso(:erlang.is_integer(__s), :erlang."=/="(__s, 0))
               ) do
            true ->
              %{__struct__: Range, first: __f, last: __l, step: __s}

            false ->
              :erlang.error(%{
                __struct__: ArgumentError,
                __exception__: true,
                message:
                  <<"ranges (first..last//step) expect both sides to be integers and step to be a non-zero integer, got: ",
                    :beam_js_kernel_inspect.inspect(__f)::binary, "..",
                    :beam_js_kernel_inspect.inspect(__l)::binary, "//",
                    :beam_js_kernel_inspect.inspect(__s)::binary>>
              })
          end
        end
    end
  end

  def expand_in(left, right, caller) do
    if caller.context == :guard do
      expand_in_guard(GuardRewriter.rewrite_guard(left), right, caller)
    else
      case right do
        [] ->
          quote do
            _ = unquote(left)
            false
          end

        _ ->
          quote do
            :beam_js_kernel_membership.in(unquote(left), unquote(right))
          end
      end
    end
  end

  def expand_is_nil(term, caller) do
    t = if caller.context == :guard, do: GuardRewriter.rewrite_guard(term), else: term

    quote do
      :erlang."=:="(unquote(t), nil)
    end
  end

  def expand_is_struct(term, caller) do
    if caller.context == :guard do
      t = GuardRewriter.rewrite_guard(term)

      quote do
        :erlang.andalso(
          :erlang.is_map(unquote(t)),
          :erlang.andalso(
            :erlang.is_map_key(:__struct__, unquote(t)),
            :erlang.is_atom(:erlang.map_get(:__struct__, unquote(t)))
          )
        )
      end
    else
      quote do
        case unquote(term) do
          %{__struct__: __s} when :erlang.is_atom(__s) -> true
          _ -> false
        end
      end
    end
  end

  def expand_is_struct(term, name, caller) do
    if caller.context == :guard do
      t = GuardRewriter.rewrite_guard(term)
      n = GuardRewriter.rewrite_guard(name)

      quote do
        :erlang.andalso(
          :erlang.andalso(
            :erlang.andalso(
              :erlang.is_map(unquote(t)),
              :erlang.orelse(:erlang.is_atom(unquote(n)), :fail)
            ),
            :erlang.is_map_key(:__struct__, unquote(t))
          ),
          :erlang."=:="(:erlang.map_get(:__struct__, unquote(t)), unquote(n))
        )
      end
    else
      quote generated: true do
        __t = unquote(term)
        __n = unquote(name)

        case :erlang.is_atom(__n) do
          true ->
            case __t do
              %{__struct__: ^__n} -> true
              _ -> false
            end

          false ->
            :erlang.error(:badarg)
        end
      end
    end
  end

  def expand_is_non_struct_map(term, caller) do
    if caller.context == :guard do
      t = GuardRewriter.rewrite_guard(term)

      quote do
        :erlang.andalso(
          :erlang.is_map(unquote(t)),
          :erlang.not(
            :erlang.andalso(
              :erlang.is_map_key(:__struct__, unquote(t)),
              :erlang.is_atom(:erlang.map_get(:__struct__, unquote(t)))
            )
          )
        )
      end
    else
      quote generated: true do
        case unquote(term) do
          %{__struct__: __s} when :erlang.is_atom(__s) -> false
          %{} -> true
          _ -> false
        end
      end
    end
  end

  def expand_is_exception(term, caller) do
    if caller.context == :guard do
      t = GuardRewriter.rewrite_guard(term)

      quote do
        :erlang.andalso(
          :erlang.is_map(unquote(t)),
          :erlang.andalso(
            :erlang.is_map_key(:__struct__, unquote(t)),
            :erlang.andalso(
              :erlang.is_atom(:erlang.map_get(:__struct__, unquote(t))),
              :erlang.andalso(
                :erlang.is_map_key(:__exception__, unquote(t)),
                :erlang."=:="(:erlang.map_get(:__exception__, unquote(t)), true)
              )
            )
          )
        )
      end
    else
      quote do
        case unquote(term) do
          %{__struct__: __s, __exception__: true} when :erlang.is_atom(__s) -> true
          _ -> false
        end
      end
    end
  end

  def expand_is_exception(term, name, caller) do
    if caller.context == :guard do
      t = GuardRewriter.rewrite_guard(term)
      n = GuardRewriter.rewrite_guard(name)

      quote do
        :erlang.andalso(
          :erlang.andalso(
            :erlang.andalso(
              :erlang.is_map(unquote(t)),
              :erlang.orelse(:erlang.is_atom(unquote(n)), :fail)
            ),
            :erlang.is_map_key(:__struct__, unquote(t))
          ),
          :erlang.andalso(
            :erlang."=:="(:erlang.map_get(:__struct__, unquote(t)), unquote(n)),
            :erlang.andalso(
              :erlang.is_map_key(:__exception__, unquote(t)),
              :erlang."=:="(:erlang.map_get(:__exception__, unquote(t)), true)
            )
          )
        )
      end
    else
      quote generated: true do
        __t = unquote(term)
        __n = unquote(name)

        case :erlang.is_atom(__n) do
          true ->
            case __t do
              %{__struct__: ^__n, __exception__: true} -> true
              _ -> false
            end

          false ->
            :erlang.error(:badarg)
        end
      end
    end
  end

  def expand_destructure(left, right) when is_list(left) do
    n = length(left)

    quote do
      unquote(left) = BeamJS.Kernel.__destructure__(unquote(right), unquote(n))
    end
  end

  def expand_raise(msg) when is_binary(msg) do
    quote do
      :erlang.error(%{__struct__: RuntimeError, __exception__: true, message: unquote(msg)})
    end
  end

  def expand_raise(exception) do
    quote do
      :erlang.error(:beam_js_kernel_exception.build(unquote(exception), []))
    end
  end

  def expand_raise(exception, attrs) do
    quote do
      :erlang.error(:beam_js_kernel_exception.build(unquote(exception), unquote(attrs)))
    end
  end

  def expand_reraise(msg, stacktrace) when is_binary(msg) do
    quote do
      :erlang.raise(
        :error,
        %{__struct__: RuntimeError, __exception__: true, message: unquote(msg)},
        unquote(stacktrace)
      )
    end
  end

  def expand_reraise(exception, stacktrace) do
    quote do
      :erlang.raise(
        :error,
        :beam_js_kernel_exception.build(unquote(exception), []),
        unquote(stacktrace)
      )
    end
  end

  def expand_reraise(exception, attrs, stacktrace) do
    quote do
      :erlang.raise(
        :error,
        :beam_js_kernel_exception.build(unquote(exception), unquote(attrs)),
        unquote(stacktrace)
      )
    end
  end

  def expand_to_string(term) when is_binary(term), do: term

  def expand_to_string(term) do
    quote do
      :beam_js_kernel_convert.to_string(unquote(term))
    end
  end

  defp expand_in_guard(left, right, caller) do
    resolved = resolve_guard_in_right(right, caller)

    case resolved do
      [] ->
        false

      list when is_list(list) ->
        list
        |> Enum.map(fn item ->
          quote do
            :erlang."=:="(unquote(left), unquote(item))
          end
        end)
        |> Enum.reduce(fn expr, acc ->
          quote do
            :erlang.orelse(unquote(acc), unquote(expr))
          end
        end)

      %Range{first: first, last: last, step: step} ->
        expand_range_guard(left, first, last, step)

      {:%{}, _, kvs} ->
        kv_map = Map.new(kvs)

        if Map.get(kv_map, :__struct__) == Range do
          first = Map.fetch!(kv_map, :first)
          last = Map.fetch!(kv_map, :last)
          step = Map.get(kv_map, :step, 1)
          expand_range_guard(left, first, last, step)
        else
          raise ArgumentError, "invalid right argument for operator `in` in guard"
        end

      {:.., _, [first, last]} ->
        first = GuardRewriter.rewrite_guard(first)
        last = GuardRewriter.rewrite_guard(last)

        if is_integer(first) and is_integer(last) do
          step = if first <= last, do: 1, else: -1
          expand_range_guard(left, first, last, step)
        else
          expand_dynamic_range_guard(left, first, last)
        end

      {:..//, _, [first, last, step]} ->
        first = GuardRewriter.rewrite_guard(first)
        last = GuardRewriter.rewrite_guard(last)
        step = GuardRewriter.rewrite_guard(step)
        expand_range_guard(left, first, last, step)

      _ ->
        raise ArgumentError,
              "invalid right argument for operator `in` in guard, expected compile-time list or range"
    end
  end

  defp resolve_guard_in_right({:@, _, [{attr, _, ctx}]}, caller)
       when is_atom(attr) and is_atom(ctx) do
    if caller.module do
      Module.get_attribute(caller.module, attr)
    else
      nil
    end
  end

  defp resolve_guard_in_right([{:|, _, [head, tail]}], caller) do
    case resolve_guard_in_right(tail, caller) do
      list when is_list(list) -> [head | list]
      _ -> :invalid
    end
  end

  defp resolve_guard_in_right([head | tail], caller) do
    case resolve_guard_in_right(tail, caller) do
      list when is_list(list) -> [head | list]
      _ -> :invalid
    end
  end

  defp resolve_guard_in_right(other, caller) do
    case other do
      {:.., _, _} -> other
      {:..//, _, _} -> other
      %Range{} -> other
      list when is_list(list) -> list
      _ -> Macro.expand(other, caller)
    end
  end

  defp expand_dynamic_range_guard(left, first, last) do
    quote do
      :erlang.andalso(
        :erlang.is_integer(unquote(left)),
        :erlang.orelse(
          :erlang.andalso(
            :erlang."=<"(unquote(first), unquote(last)),
            :erlang.andalso(
              :erlang.>=(unquote(left), unquote(first)),
              :erlang."=<"(unquote(left), unquote(last))
            )
          ),
          :erlang.andalso(
            :erlang.>(unquote(first), unquote(last)),
            :erlang.andalso(
              :erlang."=<"(unquote(left), unquote(first)),
              :erlang.>=(unquote(left), unquote(last))
            )
          )
        )
      )
    end
  end

  defp expand_range_guard(_left, first, last, step)
       when is_integer(first) and is_integer(last) and is_integer(step) and
              ((step > 0 and first > last) or (step < 0 and first < last)) do
    false
  end

  defp expand_range_guard(left, first, last, step) when is_integer(step) and step > 0 do
    base =
      quote do
        :erlang.andalso(
          :erlang.is_integer(unquote(left)),
          :erlang.andalso(
            :erlang.>=(unquote(left), unquote(first)),
            :erlang."=<"(unquote(left), unquote(last))
          )
        )
      end

    if step == 1 do
      base
    else
      quote do
        :erlang.andalso(
          unquote(base),
          :erlang."=:="(:erlang.rem(:erlang.-(unquote(left), unquote(first)), unquote(step)), 0)
        )
      end
    end
  end

  defp expand_range_guard(left, first, last, step) when is_integer(step) and step < 0 do
    base =
      quote do
        :erlang.andalso(
          :erlang.is_integer(unquote(left)),
          :erlang.andalso(
            :erlang."=<"(unquote(left), unquote(first)),
            :erlang.>=(unquote(left), unquote(last))
          )
        )
      end

    if step == -1 do
      base
    else
      quote do
        :erlang.andalso(
          unquote(base),
          :erlang."=:="(
            :erlang.rem(:erlang.-(unquote(first), unquote(left)), unquote(-step)),
            0
          )
        )
      end
    end
  end

  defp expand_range_guard(left, first, last, step) do
    quote do
      :erlang.andalso(
        :erlang.is_integer(unquote(left)),
        :erlang.andalso(
          :erlang.is_integer(unquote(first)),
          :erlang.andalso(
            :erlang.is_integer(unquote(last)),
            :erlang.andalso(
              :erlang.is_integer(unquote(step)),
              :erlang.orelse(
                :erlang.andalso(
                  :erlang.>(unquote(step), 0),
                  :erlang.andalso(
                    :erlang.>=(unquote(left), unquote(first)),
                    :erlang.andalso(
                      :erlang."=<"(unquote(left), unquote(last)),
                      :erlang."=:="(
                        :erlang.rem(:erlang.-(unquote(left), unquote(first)), unquote(step)),
                        0
                      )
                    )
                  )
                ),
                :erlang.andalso(
                  :erlang.<(unquote(step), 0),
                  :erlang.andalso(
                    :erlang."=<"(unquote(left), unquote(first)),
                    :erlang.andalso(
                      :erlang.>=(unquote(left), unquote(last)),
                      :erlang."=:="(
                        :erlang.rem(
                          :erlang.-(unquote(first), unquote(left)),
                          :erlang.-(unquote(step))
                        ),
                        0
                      )
                    )
                  )
                )
              )
            )
          )
        )
      )
    end
  end
end
