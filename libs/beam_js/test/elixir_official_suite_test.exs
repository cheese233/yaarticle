Code.require_file("support/beam_ex_unit.ex", __DIR__)
Code.require_file("support/official_suite_runner.ex", __DIR__)

defmodule BeamJS.ElixirOfficialSuiteTest do
  use ExUnit.Case

  alias BeamJS.TestSupport.OfficialSuiteRunner

  @official_fixtures [
    {"kernel_test.fixture", 57, 7},
    {"kernel/binary_test.fixture", 24, 0},
    {"kernel/charlist_test.fixture", 2, 0},
    {"kernel/comprehension_test.fixture", 31, 0},
    {"kernel/defaults_test.fixture", 2, 0},
    {"kernel/fn_test.fixture", 16, 0},
    {"kernel/guard_test.fixture", 6, 1},
    {"kernel/macros_test.fixture", 5, 1},
    {"kernel/overridable_test.fixture", 12, 0},
    {"kernel/raise_test.fixture", 14, 0},
    {"kernel/sigils_test.fixture", 9, 0},
    {"kernel/special_forms_test.fixture", 2, 0},
    {"kernel/with_test.fixture", 12, 0}
  ]

  for {fixture, min_passed, max_compile_skipped} <- @official_fixtures do
    @fixture fixture
    @min_passed min_passed
    @max_compile_skipped max_compile_skipped

    test "official Elixir v1.19.7 suite passes on @beam-vm/runtime: #{fixture}" do
      res = OfficialSuiteRunner.run_fixture(@fixture)

      assert res.failed == 0,
             "Official Elixir 1.19 fixture #{@fixture} had #{res.failed} failure(s):\n" <>
               Enum.map_join(res.failures, "\n", fn f -> "  - #{f["name"]}: #{f["error"]}" end)

      assert res.passed >= @min_passed,
             "Expected at least #{@min_passed} passed tests in #{@fixture}, got #{res.passed}"

      assert length(res.compile_skipped) <= @max_compile_skipped,
             "Expected at most #{@max_compile_skipped} compile-skipped tests in #{@fixture}, got #{length(res.compile_skipped)}:\n" <>
               Enum.map_join(res.compile_skipped, "\n", fn {n, r} -> "  - #{n}: #{r}" end)
    end
  end

  test "BeamExUnit.assert_raise/3 fails when exception message or regex does not match" do
    # Verify inside @beam-vm/runtime that mismatched binary or regex message rejects
    {:module, mod, check_bin, _} =
      defmodule AssertRaiseCheck do
        @compile {:no_warn_undefined,
                  [
                    :beam_js_kernel_exception,
                    :beam_js_kernel_inspect,
                    :beam_js_kernel_regex
                  ]}
        import Kernel, only: []
        import ExUnit.Assertions, only: []
        import BeamJS.Kernel
        import BeamJS.TestSupport.BeamExUnit

        def check_binary_mismatch do
          res =
            try do
              assert_raise ArgumentError, "expected message", fn ->
                raise ArgumentError, "actual message"
              end

              :unexpected_pass
            rescue
              _ -> :caught_mismatch
            end

          assert res == :caught_mismatch
        end

        def check_regex_mismatch do
          res =
            try do
              assert_raise ArgumentError, ~r/^expected/, fn ->
                raise ArgumentError, "actual message"
              end

              :unexpected_pass
            rescue
              _ -> :caught_mismatch
            end

          assert res == :caught_mismatch
        end

        def check_match do
          assert_raise ArgumentError, "actual message", fn ->
            raise ArgumentError, "actual message"
          end

          assert_raise ArgumentError, ~r/actual/, fn ->
            raise ArgumentError, "actual message"
          end

          :ok
        end
      end

    {BeamJS.Kernel, kernel_bin, _} = :code.get_object_code(BeamJS.Kernel)

    runtime_url =
      Path.expand("../../../packages/runtime/dist/index.js", __DIR__)
      |> then(fn p ->
        p = String.replace(p, "\\", "/")
        if String.starts_with?(p, "/"), do: "file://#{p}", else: "file:///#{p}"
      end)

    ast =
      BeamJS.AOT.compile_modules(
        [{BeamJS.Kernel, kernel_bin}, {mod, check_bin}],
        runtime_import: runtime_url,
        tree_shake: false
      )

    tmp_dir = Path.join(System.tmp_dir!(), "beam_js_ar_#{System.unique_integer([:positive])}")
    File.mkdir_p!(tmp_dir)
    ast_path = Path.join(tmp_dir, "ar.ast.json")
    File.write!(ast_path, BeamJS.to_json(ast))
    runner_mjs = Path.expand("support/run_ast.mjs", __DIR__)

    tests_json =
      [
        %{fn: "check_binary_mismatch", name: "binary mismatch"},
        %{fn: "check_regex_mismatch", name: "regex mismatch"},
        %{fn: "check_match", name: "match"}
      ]
      |> :json.encode()
      |> IO.iodata_to_binary()

    try do
      {stdout, status} =
        System.cmd("node", [runner_mjs, ast_path, Atom.to_string(mod), tests_json],
          stderr_to_stdout: true
        )

      assert status == 0, "Node runner failed: #{stdout}"
      results = :json.decode(stdout)
      assert Enum.all?(results, & &1["ok"]), "Unexpected results: #{inspect(results)}"
    after
      File.rm_rf!(tmp_dir)
      :code.purge(mod)
      :code.delete(mod)
    end
  end
end
