defmodule BeamJS.TestSupport.BeamExUnit do
  @moduledoc """
  Minimal ExUnit-compatible assertion macros compiled purely on `BeamJS.Kernel`
  + `:erlang` for executing official Elixir v1.19.7 test suites inside `@beam-vm/runtime`.
  """

  alias BeamJS.Kernel.GuardRewriter

  defmacro assert({:=, _, [pattern, expr]}) do
    pattern = GuardRewriter.rewrite_pattern(pattern)
    expr = GuardRewriter.rewrite_ast(expr)

    quote do
      case unquote(expr) do
        unquote(pattern) = __res -> __res
        __other -> :erlang.error({:assertion_failed, :match, __other})
      end
    end
  end

  defmacro assert(expr) do
    expr = GuardRewriter.rewrite_ast(expr)

    quote do
      case unquote(expr) do
        x when :erlang.orelse(:erlang."=:="(x, false), :erlang."=:="(x, nil)) ->
          :erlang.error({:assertion_failed, x})

        __val ->
          __val
      end
    end
  end

  defmacro assert(expr, msg) do
    expr = GuardRewriter.rewrite_ast(expr)

    quote do
      case unquote(expr) do
        x when :erlang.orelse(:erlang."=:="(x, false), :erlang."=:="(x, nil)) ->
          :erlang.error({:assertion_failed, unquote(msg), x})

        __val ->
          __val
      end
    end
  end

  defmacro refute(expr) do
    expr = GuardRewriter.rewrite_ast(expr)

    quote do
      case unquote(expr) do
        x when :erlang.orelse(:erlang."=:="(x, false), :erlang."=:="(x, nil)) ->
          false

        __val ->
          :erlang.error({:refutation_failed, __val})
      end
    end
  end

  defmacro refute(expr, msg) do
    expr = GuardRewriter.rewrite_ast(expr)

    quote do
      case unquote(expr) do
        x when :erlang.orelse(:erlang."=:="(x, false), :erlang."=:="(x, nil)) ->
          false

        __val ->
          :erlang.error({:refutation_failed, unquote(msg), __val})
      end
    end
  end

  defmacro assert_raise(exception_mod, fun) do
    quote do
      __raised =
        try do
          unquote(fun).()
          :no_exception
        rescue
          __e -> {:rescued, __e}
        end

      case __raised do
        {:rescued, %{__struct__: unquote(exception_mod)} = __ex} ->
          __ex

        {:rescued, __other} ->
          :erlang.error({:wrong_exception, unquote(exception_mod), __other})

        :no_exception ->
          :erlang.error({:expected_exception, unquote(exception_mod)})
      end
    end
  end

  defmacro assert_raise(exception_mod, msg_or_regex, fun) do
    quote do
      __ex = BeamJS.TestSupport.BeamExUnit.assert_raise(unquote(exception_mod), unquote(fun))
      __actual_msg = Exception.message(__ex)
      __expected = unquote(msg_or_regex)

      __ok =
        case :erlang.is_binary(__expected) do
          true ->
            :erlang."=:="(__actual_msg, __expected)

          false ->
            :beam_js_kernel_regex.match(__actual_msg, __expected)
        end

      case __ok do
        true -> __ex
        false -> :erlang.error({:wrong_exception_message, __expected, __actual_msg})
      end
    end
  end

  defmacro assert_receive(pattern, timeout \\ 100) do
    quote do
      receive do
        unquote(pattern) -> true
      after
        unquote(timeout) -> :erlang.error({:assert_receive_timeout})
      end
    end
  end

  defmacro assert_received(pattern) do
    quote do
      receive do
        unquote(pattern) -> true
      after
        0 -> :erlang.error({:assert_received_failed})
      end
    end
  end

  defmacro refute_receive(pattern, timeout \\ 20) do
    quote do
      receive do
        unquote(pattern) = __m -> :erlang.error({:refute_receive_matched, __m})
      after
        unquote(timeout) -> false
      end
    end
  end

  defmacro refute_received(pattern) do
    quote do
      receive do
        unquote(pattern) = __m -> :erlang.error({:refute_received_matched, __m})
      after
        0 -> false
      end
    end
  end

  defmacro flunk(msg \\ "flunk") do
    quote do
      :erlang.error({:flunk, unquote(msg)})
    end
  end
end
