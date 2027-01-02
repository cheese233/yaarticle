defmodule BeamJSTest do
  use ExUnit.Case

  require BeamJS

  test "compiles isolated do..end block into ESTree Program AST without DOM/JS FFI by default" do
    ast =
      BeamJS.compile module: BeamJS.TestMath, entry: {:main, 0} do
        def add(a, b), do: a + b

        def fact(0, acc), do: acc
        def fact(n, acc), do: fact(n - 1, n * acc)

        def main() do
          5 |> fact(1) |> add(10)
        end
      end

    assert %{type: "Program", sourceType: "module", body: [import_node | _]} = ast
    assert %{
             type: "ImportDeclaration",
             source: %{type: "Literal", value: "@beam-vm/runtime"},
             specifiers: [%{type: "ImportSpecifier"} | _]
           } = import_node

    json = BeamJS.to_json(ast)
    assert String.contains?(json, ~s("registerAll"))
    assert String.contains?(json, ~s("start"))
    assert String.contains?(json, ~s("Elixir.BeamJS.Kernel"))
    assert String.contains?(json, ~s("Elixir.BeamJS.TestMath"))
    assert String.contains?(json, ~s("bif_erlang_add_2"))
    # Unused Kernel functions and BIFs are eliminated by call-graph DCE
    refute String.contains?(json, ~s("list_reverse/1"))
    refute String.contains?(json, ~s("bif_lists_reverse_1"))

    # Ensure stock Elixir.Kernel and opt-in DOM/JS FFI are NOT included by default
    refute String.contains?(json, ~s("Elixir.Kernel"))
    refute String.contains?(json, ~s("Elixir.BeamJS.DOM"))
    refute String.contains?(json, ~s("Elixir.BeamJS.JS"))
    refute String.contains?(json, ~s("beam_js_ffi"))
  end

  test "compiles closures, maps, processes, and receive/after into valid ESTree JSON" do
    json =
      BeamJS.compile module: BeamJS.TestActor, entry: {:main, 0}, format: :json do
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

    assert String.contains?(json, ~s("makeFun"))
    assert String.contains?(json, ~s("peekMessage"))
    assert String.contains?(json, ~s("waitForMessage"))
    assert String.contains?(json, ~s("bsCreateBin"))
    refute String.contains?(json, ~s("Elixir.Kernel"))
  end

  test "compiles DOM and JS FFI calls cleanly when explicitly opted in" do
    json =
      BeamJS.compile module: BeamJS.TestDom,
                     entry: {:main, 0},
                     extra_modules: [BeamJS.JS, BeamJS.DOM],
                     format: :json do
        alias BeamJS.DOM

        def main() do
          el = DOM.get_element_by_id("status")
          DOM.set_text(el, "Hello from Elixir")
          DOM.on(el, "click", self())
          :ok
        end
      end

    assert String.contains?(json, ~s("Elixir.BeamJS.DOM"))
    assert String.contains?(json, ~s("Elixir.BeamJS.JS"))
    assert String.contains?(json, ~s("beam_js_ffi"))
    refute String.contains?(json, ~s("Elixir.Kernel"))
  end

  test "BeamJS.Kernel provides 100% parity with Elixir Kernel functions and macros" do
    kf = MapSet.new(Kernel.__info__(:functions))
    km = MapSet.new(Kernel.__info__(:macros))
    bkf = MapSet.new(BeamJS.Kernel.__info__(:functions))
    bkm = MapSet.new(BeamJS.Kernel.__info__(:macros))

    assert MapSet.difference(kf, bkf) |> Enum.sort() == []
    assert MapSet.difference(km, bkm) |> Enum.sort() == []
  end

  test "compile_quoted/2 accepts in-memory {mod, beam_bin} tuples in :extra_modules" do
    compiled =
      Code.compile_quoted(
        quote do
          defmodule BeamJS.TestInMemoryExtra do
            def double(x), do: x * 2
          end
        end
      )

    try do
      json =
        BeamJS.compile_quoted(
          quote do
            def main(), do: BeamJS.TestInMemoryExtra.double(21)
          end,
          module: BeamJS.TestInMemoryCaller,
          entry: {:main, 0},
          extra_modules: compiled,
          format: :json
        )

      assert String.contains?(json, ~s("Elixir.BeamJS.TestInMemoryExtra"))
      assert String.contains?(json, ~s("double/1"))
    after
      for {mod, _} <- compiled do
        :code.purge(mod)
        :code.delete(mod)
      end
    end
  end
end
