Code.require_file("support/beam_ex_unit.ex", __DIR__)
Code.require_file("support/official_suite_runner.ex", __DIR__)

defmodule BeamJS.ElixirOfficialSuiteTest do
  use ExUnit.Case

  alias BeamJS.TestSupport.OfficialSuiteRunner

  @official_fixtures [
    {"kernel_test.exs", 50},
    {"kernel/binary_test.exs", 20},
    {"kernel/charlist_test.exs", 2},
    {"kernel/comprehension_test.exs", 30},
    {"kernel/defaults_test.exs", 2},
    {"kernel/fn_test.exs", 12},
    {"kernel/guard_test.exs", 4},
    {"kernel/macros_test.exs", 2},
    {"kernel/raise_test.exs", 14},
    {"kernel/sigils_test.exs", 9},
    {"kernel/special_forms_test.exs", 2},
    {"kernel/with_test.exs", 11}
  ]

  for {fixture, min_passed} <- @official_fixtures do
    @fixture fixture
    @min_passed min_passed

    test "official Elixir v1.19.7 suite passes on @beam-vm/runtime: #{fixture}" do
      res = OfficialSuiteRunner.run_fixture(@fixture)

      assert res.failed == 0,
             "Official Elixir 1.19 fixture #{@fixture} had #{res.failed} failure(s):\n" <>
               Enum.map_join(res.failures, "\n", fn f -> "  - #{f["name"]}: #{f["error"]}" end)

      assert res.passed >= @min_passed,
             "Expected at least #{@min_passed} passed tests in #{@fixture}, got #{res.passed}"
    end
  end
end
