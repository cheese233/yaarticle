Code.require_file("support/beam_ex_unit.ex", __DIR__)
Code.require_file("support/official_suite_runner.ex", __DIR__)

defmodule BeamJS.ElixirOfficialSuiteTest do
  use ExUnit.Case

  alias BeamJS.TestSupport.OfficialSuiteRunner

  @official_fixtures [
    {"kernel_test.fixture", 50},
    {"kernel/binary_test.fixture", 20},
    {"kernel/charlist_test.fixture", 2},
    {"kernel/comprehension_test.fixture", 30},
    {"kernel/defaults_test.fixture", 2},
    {"kernel/fn_test.fixture", 12},
    {"kernel/guard_test.fixture", 4},
    {"kernel/macros_test.fixture", 2},
    {"kernel/raise_test.fixture", 14},
    {"kernel/sigils_test.fixture", 9},
    {"kernel/special_forms_test.fixture", 2},
    {"kernel/with_test.fixture", 11}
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
