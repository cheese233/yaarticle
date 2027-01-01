defmodule BeamJSTest do
  use ExUnit.Case

  require BeamJS

  test "compiles isolated do..end block into standalone ESM importing @beam-js/runtime" do
    js =
      BeamJS.compile module: BeamJS.TestMath, entry: {:main, 0} do
        def add(a, b), do: a + b

        def fact(0, acc), do: acc
        def fact(n, acc), do: fact(n - 1, n * acc)

        def main() do
          5 |> fact(1) |> add(10)
        end
      end

    assert String.contains?(js, ~s(import * as B from "@beam-js/runtime";))
    assert String.contains?(js, "export function registerAll(vm)")
    assert String.contains?(js, "export async function start(")
    assert String.contains?(js, ~s("Elixir.BeamJS.Kernel"))
    assert String.contains?(js, ~s("Elixir.BeamJS.TestMath"))
    # Ensure stock Elixir.Kernel and opt-in DOM/JS FFI are NOT included by default
    refute String.contains?(js, ~s("Elixir.Kernel"))
    refute String.contains?(js, ~s("Elixir.BeamJS.DOM"))
    refute String.contains?(js, ~s("Elixir.BeamJS.JS"))
    refute String.contains?(js, ~s("beam_js_ffi"))
  end

  test "compiles closures, maps, processes, receive/after, and DOM calls" do
    js =
      BeamJS.compile module: BeamJS.TestActor, entry: {:main, 0} do
        def make_adder(x) do
          fn y -> x + y end
        end

        def worker(count) do
          receive do
            {:inc, n} ->
              worker(count + n)

            {:get, from} ->
              send(from, {:count, count})
              worker(count)
          after
            50 -> count
          end
        end

        def main() do
          pid = spawn(fn -> worker(0) end)
          send(pid, {:inc, 7})
          send(pid, {:get, self()})

          receive do
            {:count, c} ->
              adder = make_adder(c)
              "total=" <> to_string(adder.(3))
          end
        end
      end

    assert String.contains?(js, "B.makeFun(")
    assert String.contains?(js, "proc.peekMessage()")
    assert String.contains?(js, "proc.waitForMessage(")
    assert String.contains?(js, "vm.bsCreateBin(")
    refute String.contains?(js, ~s("Elixir.Kernel"))
  end

  test "compiles DOM and JS FFI calls cleanly when explicitly opted in" do
    js =
      BeamJS.compile module: BeamJS.TestDom,
                     entry: {:main, 0},
                     extra_modules: [BeamJS.JS, BeamJS.DOM] do
        alias BeamJS.DOM

        def main() do
          el = DOM.get_element_by_id("status")
          DOM.set_text(el, "Hello from Elixir")
          DOM.on(el, "click", self())
          :ok
        end
      end

    assert String.contains?(js, ~s("Elixir.BeamJS.DOM"))
    assert String.contains?(js, ~s("Elixir.BeamJS.JS"))
    assert String.contains?(js, ~s("beam_js_ffi"))
    refute String.contains?(js, ~s("Elixir.Kernel"))
  end
end
