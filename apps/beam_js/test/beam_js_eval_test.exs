defmodule BeamJSEvalTest do
  use ExUnit.Case

  test "compiles expression string with input and assigned vars into ESTree AST" do
    {:ok, %{module: mod_name, ast: ast}} =
      BeamJS.Eval.compile_string("a = x + 1\na * 2", vars: ["x"])

    assert String.starts_with?(mod_name, "Elixir.BeamJS.Eval.M")
    assert %{type: "Program", sourceType: "module", body: _} = ast

    json = BeamJS.to_json(ast)
    assert String.contains?(json, ~s("__eval__/1"))
    assert String.contains?(json, ~s("bif_erlang_add_2"))
    assert String.contains?(json, ~s("bif_erlang_mul_2"))
    # Unused Kernel helpers and BIFs are pruned by DCE
    refute String.contains?(json, ~s("list_reverse/1"))
    refute String.contains?(json, ~s("bif_lists_reverse_1"))
  end

  test "supports Kernel.inspect/1 inside remote eval_string" do
    assert {:ok, %{ast: ast}} = BeamJS.Eval.compile_string("inspect({:ok, [1, 2]})")
    json = BeamJS.to_json(ast)
    assert String.contains?(json, ~s("inspect/1"))
  end

  test "returns syntax error tuple for invalid Elixir code" do
    assert {:error, msg} = BeamJS.Eval.compile_string("a = (1 +")
    assert msg =~ "syntax error"
  end

  test "rejects compile-time macro escape forms" do
    assert {:error, msg} = BeamJS.Eval.compile_string("require Logger; 1")
    assert msg =~ "disallowed form"

    assert {:error, msg2} = BeamJS.Eval.compile_string("import System; 1")
    assert msg2 =~ "disallowed form"
  end
end
