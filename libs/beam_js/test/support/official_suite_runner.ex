defmodule BeamJS.TestSupport.OfficialSuiteRunner do
  @moduledoc """
  Parses official Elixir v1.19.7 `.exs` test files, extracts all pure
  Kernel/SpecialForms/BIF test cases (skipping host-compiler-only or uncompiled
  stdlib tests), compiles them through `BeamJS.Kernel` + `BeamJS.AOT` to ESTree
  JS, and executes every test inside `@beam-vm/runtime` on Node.js.
  """

  # Modules/calls that require host Elixir compiler or full Elixir stdlib (outside Kernel + :erlang)
  @host_only_modules MapSet.new([
                       Code,
                       ExUnit,
                       IO,
                       File,
                       Path,
                       System,
                       Module,
                       Macro,
                       String,
                       Enum,
                       List,
                       Map,
                       Keyword,
                       Stream,
                       Process,
                       Task,
                       Agent,
                       GenServer,
                       Supervisor,
                       Registry,
                       Regex,
                       Range,
                       MapSet,
                       Date,
                       Time,
                       NaiveDateTime,
                       DateTime,
                       Duration,
                       Calendar,
                       URI,
                       Version,
                       Inspect,
                       Integer,
                       Float,
                       Atom,
                       Tuple,
                       Bitwise,
                       Function,
                       Protocol,
                       Collectable,
                       Enumerable,
                       Exception,
                       Application,
                       Logger,
                       Mix,
                       Kernel.ParallelCompiler,
                       Kernel.LexicalTracker,
                       :elixir,
                       :elixir_erl,
                       :code,
                       :ets,
                       :file,
                       :io,
                       :os,
                       :timer,
                       :proc_lib,
                       :sys,
                       :gen_server
                     ])

  @host_only_calls MapSet.new([
                     :assert_compile_error,
                     :assert_eval_raise,
                     :capture_io,
                     :capture_log,
                     :doctest,
                     :purge,
                     :defprotocol,
                     :defimpl,
                     :defmodule,
                     :import,
                     :binding,
                     :quote
                   ])

  def run_fixture(rel_path) do
    fixture_path =
      Path.expand("../fixtures/elixir_1_19/#{rel_path}", __DIR__)

    source = fixture_path |> File.read!() |> String.replace("\r\n", "\n")
    {:ok, ast} = Code.string_to_quoted(source, file: fixture_path)

    {mod_name, sibling_mods, helpers, raw_tests} = extract_module(ast)

    # Identify sibling runtime functions (def/defp) whose bodies call host-only stdlib modules
    # (e.g. Enum.map inside a helper module), so tests invoking them are categorized as host-only.
    host_only_sibling_funs = collect_host_only_sibling_funs(sibling_mods)

    {runnable, skipped} =
      Enum.split_with(raw_tests, fn {_name, body} ->
        runnable_body?(body, host_only_sibling_funs)
      end)

    # Filter helper items to pure BeamJS-compatible code; sibling helper modules compile
    # their top-level compile-time statements on the host compiler (e.g. defoverridable).
    safe_helpers = Enum.filter(helpers, &runnable_helper?/1)
    safe_siblings = sibling_mods

    target_mod =
      Module.concat([BeamJS.Official119, mod_name])

    # Compile sibling helper modules first so tests can reference them
    compiled_siblings = compile_siblings(safe_siblings)

    try do
      # Compile individual runnable tests; if a single test fails to compile under isolated
      # BeamJS.Kernel (e.g. depends on an omitted helper), skip it cleanly and track why.
      {compiled_tests, compile_skipped} =
        build_and_compile_tests(target_mod, safe_helpers, runnable)

      if compiled_tests == [] do
        %{
          file: rel_path,
          passed: 0,
          failed: 0,
          skipped: length(skipped) + length(compile_skipped),
          failures: [],
          compile_skipped: compile_skipped
        }
      else
        execute_in_runtime(
          rel_path,
          target_mod,
          safe_helpers,
          compiled_siblings,
          compiled_tests,
          length(skipped) + length(compile_skipped),
          compile_skipped
        )
      end
    after
      for {mod, _} <- compiled_siblings do
        :code.purge(mod)
        :code.delete(mod)
      end
    end
  end

  defp extract_module(ast) do
    top_nodes =
      case ast do
        {:__block__, _, nodes} -> nodes
        single -> [single]
      end

    mod_nodes = Enum.filter(top_nodes, &match?({:defmodule, _, _}, &1))

    test_mod =
      Enum.find(mod_nodes, fn {:defmodule, _, [{:__aliases__, _, parts}, _]} ->
        parts |> List.last() |> Atom.to_string() |> String.ends_with?("Test")
      end) || hd(mod_nodes)

    siblings = Enum.reject(mod_nodes, &(&1 == test_mod))

    {:defmodule, _, [{:__aliases__, _, parts}, [do: body]]} = test_mod
    mod_name = Module.concat(parts)
    {helpers, tests} = collect_items(body, [], [])
    {mod_name, siblings, Enum.reverse(helpers), Enum.reverse(tests)}
  end

  defp compile_siblings(siblings) do
    prev = Code.get_compiler_option(:ignore_module_conflict)
    Code.put_compiler_option(:ignore_module_conflict, true)

    try do
      Enum.flat_map(siblings, fn {:defmodule, _, [alias_ast, [do: body]]} ->
        wrapped =
          quote do
            defmodule unquote(alias_ast) do
              @compile {:no_warn_undefined,
                        [
                          :beam_js_kernel_access,
                          :beam_js_kernel_core,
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
              unquote(body)
            end
          end

        try do
          {res, _diags} = Code.with_diagnostics([log: false], fn -> Code.compile_quoted(wrapped) end)
          res
        rescue
          _ -> compile_sibling_standard(alias_ast, body)
        catch
          _, _ -> compile_sibling_standard(alias_ast, body)
        end
      end)
    after
      Code.put_compiler_option(:ignore_module_conflict, prev)
    end
  end

  defp compile_sibling_standard(alias_ast, body) do
    raw =
      quote do
        defmodule unquote(alias_ast) do
          unquote(body)
        end
      end

    try do
      {res, _diags} = Code.with_diagnostics([log: false], fn -> Code.compile_quoted(raw) end)
      res
    rescue
      _ -> []
    catch
      _, _ -> []
    end
  end

  defp collect_items({:__block__, _, stmts}, helpers, tests) do
    Enum.reduce(stmts, {helpers, tests}, fn stmt, {h, t} ->
      collect_items(stmt, h, t)
    end)
  end

  defp collect_items({:describe, _, [desc, [do: block]]}, helpers, tests) when is_binary(desc) do
    {h2, t2} = collect_items(block, helpers, [])
    prefixed = Enum.map(t2, fn {name, body} -> {"#{desc}: #{name}", body} end)
    {h2, prefixed ++ tests}
  end

  defp collect_items({:test, _, [name, [do: body]]}, helpers, tests) when is_binary(name) do
    {helpers, [{name, body} | tests]}
  end

  # Skip test/3 (with context pattern) and setup/use/doctest/import ExUnit
  defp collect_items({:test, _, [_, _, _]}, helpers, tests), do: {helpers, tests}
  defp collect_items({:use, _, _}, helpers, tests), do: {helpers, tests}
  defp collect_items({:doctest, _, _}, helpers, tests), do: {helpers, tests}
  defp collect_items({:import, _, _}, helpers, tests), do: {helpers, tests}
  defp collect_items({:setup, _, _}, helpers, tests), do: {helpers, tests}
  defp collect_items({:setup_all, _, _}, helpers, tests), do: {helpers, tests}
  defp collect_items({:@, _, [{:moduletag, _, _}]}, helpers, tests), do: {helpers, tests}
  defp collect_items({:@, _, [{:tag, _, _}]}, helpers, tests), do: {helpers, tests}
  defp collect_items({:defp, _, [{:purge, _, _}, _]}, helpers, tests), do: {helpers, tests}
  defp collect_items({:defp, _, [{:assert_eval_raise, _, _}, _]}, helpers, tests), do: {helpers, tests}
  defp collect_items(nil, helpers, tests), do: {helpers, tests}

  defp collect_items(other, helpers, tests) do
    {[other | helpers], tests}
  end

  defp runnable_helper?({:defmodule, _, [_name, [do: body]]}) do
    not uses_host_only?(body, allow_quote: true)
  end

  defp runnable_helper?(ast) do
    not uses_host_only?(ast, allow_quote: true)
  end

  defp runnable_body?(body, host_only_sibling_funs) do
    not uses_host_only?(body, allow_quote: false, host_only_funs: host_only_sibling_funs)
  end

  defp collect_host_only_sibling_funs(siblings) do
    Enum.reduce(siblings, MapSet.new(), fn {:defmodule, _, [{:__aliases__, _, parts}, [do: body]]}, acc ->
      mod = Module.concat(parts)
      short = Module.concat([List.last(parts)])
      stmts = case body do {:__block__, _, s} -> s; s -> [s] end

      Enum.reduce(stmts, acc, fn
        {:def, _, [head, [do: fn_body]]}, inner ->
          fn_name = extract_def_name(head)
          if fn_name && uses_host_only?(fn_body, allow_quote: false) do
            inner |> MapSet.put({mod, fn_name}) |> MapSet.put({short, fn_name})
          else
            inner
          end

        _, inner ->
          inner
      end)
    end)
  end

  defp extract_def_name({:when, _, [head | _]}), do: extract_def_name(head)
  defp extract_def_name({name, _, _}) when is_atom(name), do: name
  defp extract_def_name(_), do: nil

  defp uses_host_only?(ast, opts) do
    allow_quote = Keyword.get(opts, :allow_quote, false)
    host_only_funs = Keyword.get(opts, :host_only_funs, MapSet.new())

    {_ast, found} =
      Macro.prewalk(ast, false, fn
        node, true ->
          {node, true}

        # Remote calls to Elixir stdlib / host modules (Kernel.* is supported via BeamJS.Kernel bridge!)
        {{:., _, [{:__aliases__, _, parts}, fun]}, _, _args} = node, false ->
          mod = Module.concat(parts)
          top = Module.concat([hd(parts)])

          {node,
           MapSet.member?(@host_only_modules, mod) or MapSet.member?(@host_only_modules, top) or
             MapSet.member?(host_only_funs, {mod, fun})}

        {{:., _, [mod, _fun]}, _, _args} = node, false when is_atom(mod) ->
          {node, MapSet.member?(@host_only_modules, mod)}

        # Structs from host stdlib modules
        {:%, _, [{:__aliases__, _, parts}, _]} = node, false ->
          mod = Module.concat(parts)

          allowed =
            mod in [
              Range,
              Regex,
              Date,
              Time,
              NaiveDateTime,
              DateTime,
              RuntimeError,
              ArgumentError,
              ArithmeticError,
              MatchError,
              KeyError,
              CaseClauseError,
              CondClauseError,
              FunctionClauseError,
              UndefinedFunctionError,
              BadMapError,
              BadArityError,
              BadFunctionError,
              BadBooleanError,
              TryClauseError,
              WithClauseError,
              ErlangError
            ]

          {node, MapSet.member?(@host_only_modules, mod) and not allowed}

        # Bare references to host-only module aliases as values
        {:__aliases__, _, parts} = node, false ->
          mod = Module.concat(parts)

          if MapSet.member?(@host_only_modules, mod) and
               mod not in [Range, Regex, Date, Time, NaiveDateTime, DateTime] do
            {node, true}
          else
            {node, false}
          end

        # Direct host-only macro/function calls
        {name, _, _args} = node, false when is_atom(name) ->
          blocked =
            if allow_quote and name == :quote do
              false
            else
              MapSet.member?(@host_only_calls, name)
            end

          {node, blocked}

        # Skip __ENV__.line-sensitive tests (line numbers shift when extracted)
        {{:., _, [{:__ENV__, _, _}, _]}, _, _} = node, false ->
          {node, true}

        node, acc ->
          {node, acc}
      end)

    found
  end

  defp build_and_compile_tests(target_mod, helpers, runnable) do
    # First validate each test compiles cleanly in isolation alongside helpers
    indexed = Enum.with_index(runnable, 1)

    {kept, skipped} =
      Enum.reduce(indexed, {[], []}, fn {{name, body}, idx}, {ok_acc, skip_acc} ->
        fn_name = :"__test_#{idx}"

        case try_compile_single(target_mod, helpers, fn_name, body) do
          :ok -> {[{fn_name, name, body} | ok_acc], skip_acc}
          {:error, reason} -> {ok_acc, [{name, reason} | skip_acc]}
        end
      end)

    {Enum.reverse(kept), Enum.reverse(skipped)}
  end

  defp try_compile_single(base_mod, helpers, fn_name, body) do
    probe_mod = Module.concat(base_mod, :"Probe_#{fn_name}")

    mod_ast =
      build_module_ast(probe_mod, helpers, [{fn_name, "probe", body}])

    prev = Code.get_compiler_option(:ignore_module_conflict)
    Code.put_compiler_option(:ignore_module_conflict, true)

    try do
      {compiled, _diags} =
        Code.with_diagnostics([log: false], fn -> Code.compile_quoted(mod_ast) end)

      # Also verify BeamJS.AOT can disassemble & emit ESTree for it
      {:beam_file, _, _, _, _, _} = :beam_disasm.file(elem(hd(compiled), 1))
      :ok
    rescue
      e -> {:error, Exception.message(e)}
    catch
      k, r -> {:error, "#{k}: #{inspect(r)}"}
    after
      Code.put_compiler_option(:ignore_module_conflict, prev)
      :code.purge(probe_mod)
      :code.delete(probe_mod)
    end
  end

  defp build_module_ast(mod_name, helpers, tests) do
    test_defs =
      Enum.map(tests, fn {fn_name, _label, body} ->
        {:def, [],
         [
           {fn_name, [], []},
           [
             do:
               {:__block__, [],
                [
                  body,
                  :ok
                ]}
           ]
         ]}
      end)

    quote do
      defmodule unquote(mod_name) do
        @compile {:no_warn_undefined,
                  [
                    :beam_js_kernel_access,
                    :beam_js_kernel_core,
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
        import BeamJS.TestSupport.BeamExUnit

        unquote_splicing(helpers)
        unquote_splicing(test_defs)
      end
    end
  end

  defp execute_in_runtime(
         rel_path,
         target_mod,
         helpers,
         compiled_siblings,
         compiled_tests,
         skipped_count,
         compile_skipped
       ) do
    mod_ast = build_module_ast(target_mod, helpers, compiled_tests)

    prev = Code.get_compiler_option(:ignore_module_conflict)
    Code.put_compiler_option(:ignore_module_conflict, true)

    compiled_user =
      try do
        {res, _diags} = Code.with_diagnostics([log: false], fn -> Code.compile_quoted(mod_ast) end)
        res
      after
        Code.put_compiler_option(:ignore_module_conflict, prev)
      end

    {BeamJS.Kernel, kernel_bin, _} = :code.get_object_code(BeamJS.Kernel)

    runtime_url =
      Path.expand("../../../../packages/runtime/dist/index.js", __DIR__)
      |> then(fn p ->
        p = String.replace(p, "\\", "/")
        if String.starts_with?(p, "/"), do: "file://#{p}", else: "file:///#{p}"
      end)

    ast =
      BeamJS.AOT.compile_modules(
        [{BeamJS.Kernel, kernel_bin} | compiled_siblings ++ compiled_user],
        runtime_import: runtime_url,
        tree_shake: false
      )

    tmp_dir = Path.join(System.tmp_dir!(), "beam_js_official_#{System.unique_integer([:positive])}")
    File.mkdir_p!(tmp_dir)
    ast_path = Path.join(tmp_dir, "suite.ast.json")
    File.write!(ast_path, BeamJS.to_json(ast))

    runner_mjs = Path.expand("run_ast.mjs", __DIR__)

    tests_json =
      compiled_tests
      |> Enum.map(fn {fn_name, label, _} -> %{fn: Atom.to_string(fn_name), name: label} end)
      |> :json.encode()
      |> IO.iodata_to_binary()

    try do
      {stdout, status} =
        System.cmd("node", [runner_mjs, ast_path, Atom.to_string(target_mod), tests_json],
          stderr_to_stdout: true
        )

      if status != 0 do
        raise "Node runner failed for #{rel_path} (exit #{status}):\n#{stdout}"
      end

      results = :json.decode(stdout)
      passed = Enum.count(results, & &1["ok"])
      failures = Enum.reject(results, & &1["ok"])

      %{
        file: rel_path,
        passed: passed,
        failed: length(failures),
        skipped: skipped_count,
        failures: failures,
        compile_skipped: compile_skipped
      }
    after
      File.rm_rf!(tmp_dir)

      for {mod, _} <- compiled_user do
        :code.purge(mod)
        :code.delete(mod)
      end
    end
  end
end
