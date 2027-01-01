defmodule BeamJS.AOT do
  @moduledoc """
  Pure Elixir `.beam` -> ESTree JS AST AOT compiler.
  Disassembles OTP 29 `.beam` binaries using `:beam_disasm.file/1`, performs
  call-graph dead-function elimination (DCE), and emits a tree-shakeable
  ESTree `Program` AST with named imports for only the used runtime helpers
  and BIFs.
  """

  alias BeamJS.ESTree, as: E

  @runtime_helpers MapSet.new([
                     "NIL",
                     "BeamError",
                     "atom",
                     "beamMap",
                     "binary",
                     "compareTerm",
                     "cons",
                     "createMinimalVM",
                     "eq",
                     "eqExact",
                     "float",
                     "formatTerm",
                     "isAtom",
                     "isBinary",
                     "isBoolean",
                     "isCons",
                     "isFloat",
                     "isFun",
                     "isInteger",
                     "isList",
                     "isMap",
                     "isNil",
                     "isNumber",
                     "isPid",
                     "isRef",
                     "isTuple",
                     "makeFun",
                     "mapGet",
                     "mapHasKey",
                     "mapPut",
                     "tailCall",
                     "toNumber",
                     "tuple"
                   ])

  @bif_modules MapSet.new([:erlang, :maps, :lists, :binary, :beam_js_ffi])

  @bif_name_map %{
    "+" => "add",
    "-" => "sub",
    "*" => "mul",
    "/" => "divf",
    "==" => "eq",
    "/=" => "ne",
    "=:=" => "eqx",
    "=/=" => "nex",
    "<" => "lt",
    "=<" => "le",
    ">" => "gt",
    ">=" => "ge",
    "++" => "append",
    "--" => "subtract",
    "!" => "bang"
  }

  @inline_float_bifs [:fadd, :fsub, :fmul, :fdiv, :fnegate]

  @doc """
  Compiles a list of `{module_atom, beam_binary}` tuples into a tree-shakeable
  ESTree `Program` AST map.

  Options:
    * `:runtime_import` - import specifier for the runtime (default: `"@beam-js/runtime"`)
    * `:entry` - optional `{module, fun, arity}` tuple exported as `start(vm?, args?)`
    * `:tree_shake` - enable call-graph dead-function elimination from `:entry` (default: `true`)
  """
  def compile_modules(modules, opts \\ []) do
    runtime_import = Keyword.get(opts, :runtime_import, "@beam-js/runtime")
    entry = Keyword.get(opts, :entry)
    tree_shake = Keyword.get(opts, :tree_shake, true)

    disassembled =
      Enum.map(modules, fn {_mod, beam_bin} ->
        {:beam_file, mod_atom, _exports, _attrs, _compile_info, functions} =
          :beam_disasm.file(beam_bin)

        filtered =
          Enum.reject(functions, fn {:function, name, _arity, _entry, _insns} ->
            name in [:__info__, :module_info, :"-inlined-__info__/1-"]
          end)

        {mod_atom, filtered}
      end)

    {kept_modules, used_bifs} =
      if tree_shake and entry != nil do
        prune_unreachable(disassembled, entry)
      else
        bifs = collect_all_bifs(disassembled)
        {disassembled, bifs}
      end

    bif_reg_stmts =
      used_bifs
      |> Enum.sort()
      |> Enum.map(fn {mod, fun, arity} ->
        export_name = bif_export_name(mod, fun, arity)

        E.expr_stmt(
          E.call(E.member(E.id("vm"), "registerBif"), [
            E.lit(Atom.to_string(mod)),
            E.lit(Atom.to_string(fun)),
            E.lit(arity),
            E.id(export_name)
          ])
        )
      end)

    mod_reg_stmts =
      kept_modules
      |> Enum.reject(fn {_mod, fns} -> fns == [] end)
      |> Enum.map(fn {mod_atom, fns} ->
        compile_disassembled_module(mod_atom, fns)
      end)

    register_fn =
      E.export_named(
        E.fn_decl(
          "registerAll",
          [E.id("vm")],
          bif_reg_stmts ++ mod_reg_stmts ++ [E.return_stmt(E.id("vm"))],
          false
        )
      )

    entry_exports =
      case entry do
        {mod, fun, _arity} ->
          [
            E.export_named(
              E.fn_decl(
                "start",
                [
                  E.assign_pattern(E.id("vm"), E.call(E.id("createMinimalVM"), [])),
                  E.assign_pattern(E.id("args"), E.array([]))
                ],
                [
                  E.expr_stmt(E.call(E.id("registerAll"), [E.id("vm")])),
                  E.return_stmt(
                    E.call(
                      E.member(E.id("vm"), "run"),
                      [E.lit(Atom.to_string(mod)), E.lit(Atom.to_string(fun)), E.id("args")]
                    )
                  )
                ],
                true
              )
            )
          ]

        nil ->
          []
      end

    body_nodes = [register_fn | entry_exports]

    used_helpers =
      body_nodes
      |> collect_referenced_helpers()
      |> MapSet.to_list()

    used_bif_names =
      Enum.map(used_bifs, fn {mod, fun, arity} -> bif_export_name(mod, fun, arity) end)

    import_names =
      (used_helpers ++ used_bif_names)
      |> Enum.uniq()
      |> Enum.sort()

    imports =
      case import_names do
        [] -> []
        names -> [E.import_named(names, runtime_import)]
      end

    E.program(imports ++ body_nodes)
  end

  # ---- Call-graph DCE & BIF collection ----

  defp prune_unreachable(disassembled, root_mfa) do
    fn_index =
      for {mod, fns} <- disassembled,
          {:function, name, arity, _entry, insns} <- fns,
          into: %{} do
        {{mod, name, arity}, insns}
      end

    {reachable, bifs} = bfs_reachable([root_mfa], fn_index, MapSet.new(), MapSet.new())

    kept =
      Enum.map(disassembled, fn {mod, fns} ->
        kept_fns =
          Enum.filter(fns, fn {:function, name, arity, _entry, _insns} ->
            MapSet.member?(reachable, {mod, name, arity})
          end)

        {mod, kept_fns}
      end)

    {kept, MapSet.to_list(bifs)}
  end

  defp bfs_reachable([], _fn_index, visited, bifs), do: {visited, bifs}

  defp bfs_reachable([mfa | rest], fn_index, visited, bifs) do
    if MapSet.member?(visited, mfa) do
      bfs_reachable(rest, fn_index, visited, bifs)
    else
      visited = MapSet.put(visited, mfa)

      case Map.get(fn_index, mfa) do
        nil ->
          bfs_reachable(rest, fn_index, visited, bifs)

        insns ->
          {called_mfas, called_bifs} = scan_insns_deps(insns)
          bifs = Enum.reduce(called_bifs, bifs, &MapSet.put(&2, &1))
          bfs_reachable(called_mfas ++ rest, fn_index, visited, bifs)
      end
    end
  end

  defp collect_all_bifs(disassembled) do
    disassembled
    |> Enum.flat_map(fn {_mod, fns} ->
      Enum.flat_map(fns, fn {:function, _name, _arity, _entry, insns} ->
        {_mfas, bifs} = scan_insns_deps(insns)
        bifs
      end)
    end)
    |> Enum.uniq()
  end

  defp scan_insns_deps(insns) do
    Enum.reduce(insns, {[], []}, fn insn, {mfas, bifs} ->
      case insn do
        {:call, _, mfa} ->
          {[mfa | mfas], bifs}

        {:call_only, _, mfa} ->
          {[mfa | mfas], bifs}

        {:call_last, _, mfa, _} ->
          {[mfa | mfas], bifs}

        {:make_fun3, mfa, _, _, _, _} ->
          {[mfa | mfas], bifs}

        {:call_ext, _, {:extfunc, mod, fun, arity}} ->
          add_ext_dep({mod, fun, arity}, mfas, bifs)

        {:call_ext_only, _, {:extfunc, mod, fun, arity}} ->
          add_ext_dep({mod, fun, arity}, mfas, bifs)

        {:call_ext_last, _, {:extfunc, mod, fun, arity}, _} ->
          add_ext_dep({mod, fun, arity}, mfas, bifs)

        {:bif, name, _, args, _} when name not in @inline_float_bifs ->
          {mfas, [{:erlang, name, length(args)} | bifs]}

        {:gc_bif, name, _, _, args, _} when name not in @inline_float_bifs ->
          {mfas, [{:erlang, name, length(args)} | bifs]}

        :send ->
          {mfas, [{:erlang, :send, 2} | bifs]}

        _ ->
          {mfas, bifs}
      end
    end)
  end

  defp add_ext_dep({mod, _fun, _arity} = mfa, mfas, bifs) do
    if MapSet.member?(@bif_modules, mod) do
      {mfas, [mfa | bifs]}
    else
      {[mfa | mfas], bifs}
    end
  end

  defp bif_export_name(mod, fun, arity) do
    mod_str = Atom.to_string(mod)
    fun_str = Atom.to_string(fun)
    encoded = Map.get(@bif_name_map, fun_str, fun_str)
    "bif_#{mod_str}_#{encoded}_#{arity}"
  end

  defp collect_referenced_helpers(ast) do
    walk_ast_ids(ast, MapSet.new())
  end

  defp walk_ast_ids(%{type: "Identifier", name: name}, acc) do
    if MapSet.member?(@runtime_helpers, name), do: MapSet.put(acc, name), else: acc
  end

  defp walk_ast_ids(%{type: "MemberExpression", object: obj, computed: false}, acc) do
    # Only walk the object; non-computed property name is not a free identifier
    walk_ast_ids(obj, acc)
  end

  defp walk_ast_ids(%{type: "Property", value: val, computed: false}, acc) do
    walk_ast_ids(val, acc)
  end

  defp walk_ast_ids(map, acc) when is_map(map) do
    Enum.reduce(map, acc, fn {_k, v}, inner -> walk_ast_ids(v, inner) end)
  end

  defp walk_ast_ids(list, acc) when is_list(list) do
    Enum.reduce(list, acc, &walk_ast_ids/2)
  end

  defp walk_ast_ids(_, acc), do: acc

  # ---- Module & function emission ----

  defp compile_disassembled_module(mod_atom, functions) do
    mod_name = Atom.to_string(mod_atom)

    fn_props =
      Enum.map(functions, fn {:function, name, arity, entry_label, insns} ->
        compile_function(mod_name, Atom.to_string(name), arity, entry_label, insns)
      end)

    E.expr_stmt(
      E.call(
        E.member(E.id("vm"), "registerModule"),
        [E.lit(mod_name), E.object(fn_props)]
      )
    )
  end

  defp compile_function(mod_name, fun_name, arity, entry_label, insns) do
    key = "#{fun_name}/#{arity}"
    blocks = split_into_label_blocks(insns)

    cases =
      Enum.map(blocks, fn {label, block_insns} ->
        stmts =
          Enum.flat_map(block_insns, &emit_insn(&1, mod_name, fun_name, arity))

        E.switch_case(E.lit(label), stmts)
      end)

    default_case =
      E.switch_case(nil, [
        E.throw_stmt(
          E.new_expr(E.id("Error"), [
            E.binary(
              "+",
              E.binary("+", E.lit("Invalid BEAM label "), E.id("pc")),
              E.lit(" in #{mod_name}.#{fun_name}/#{arity}")
            )
          ])
        )
      ])

    fn_expr =
      E.arrow_fn(
        [E.id("vm"), E.id("proc"), E.id("args")],
        [
          E.var_decl("const", "x", E.array([E.spread(E.id("args"))])),
          E.var_decl("const", "y", E.array([])),
          E.var_decl("const", "fr", E.array([])),
          E.var_decl("let", "pc", E.lit(entry_label)),
          E.while_stmt(E.lit(true), [E.switch_stmt(E.id("pc"), cases ++ [default_case])])
        ],
        true
      )

    E.prop(E.lit(key), fn_expr)
  end

  defp split_into_label_blocks(insns) do
    {blocks, cur_label, cur_insns} =
      Enum.reduce(insns, {[], nil, []}, fn
        {:label, n}, {acc, nil, _} ->
          {acc, n, []}

        {:label, n}, {acc, prev_lbl, prev_insns} ->
          {[{prev_lbl, Enum.reverse(prev_insns)} | acc], n, []}

        insn, {acc, cur_lbl, cur_list} ->
          {acc, cur_lbl, [insn | cur_list]}
      end)

    blocks =
      if cur_label != nil do
        [{cur_label, Enum.reverse(cur_insns)} | blocks]
      else
        blocks
      end

    Enum.reverse(blocks)
  end

  # ---- Instruction emitter (returns list of ESTree statements) ----

  defp emit_insn({:line, _}, _, _, _), do: []
  defp emit_insn({:test_heap, _, _}, _, _, _), do: []
  defp emit_insn(:fclearerror, _, _, _), do: []
  defp emit_insn({:fcheckerror, _}, _, _, _), do: []
  defp emit_insn({:recv_marker_reserve, _}, _, _, _), do: []
  defp emit_insn({:recv_marker_bind, _, _}, _, _, _), do: []
  defp emit_insn({:recv_marker_use, _}, _, _, _), do: []
  defp emit_insn({:recv_marker_clear, _}, _, _, _), do: []
  defp emit_insn({:deallocate, _}, _, _, _), do: []
  defp emit_insn({:allocate, _, _}, _, _, _), do: []
  defp emit_insn({:allocate_heap, _, _, _}, _, _, _), do: []

  defp emit_insn({:allocate_zero, n, _}, _, _, _) do
    Enum.map(0..(n - 1), fn i ->
      E.expr_stmt(E.assign(E.index(E.id("y"), E.lit(i)), rt_id("NIL")))
    end)
  end

  defp emit_insn({:allocate_heap_zero, n, _, _}, _, _, _) do
    Enum.map(0..(n - 1), fn i ->
      E.expr_stmt(E.assign(E.index(E.id("y"), E.lit(i)), rt_id("NIL")))
    end)
  end

  defp emit_insn({:init_yregs, {:list, regs}}, _, _, _) do
    Enum.map(regs, fn r -> E.expr_stmt(E.assign(emit_dst(r), rt_id("NIL"))) end)
  end

  defp emit_insn({:trim, n, _rem}, _, _, _) do
    [E.expr_stmt(E.call(E.member(E.id("y"), "splice"), [E.lit(0), E.lit(n)]))]
  end

  # ---- Float register ops ----

  defp emit_insn({:fconv, src, dst}, _, _, _) do
    [E.expr_stmt(E.assign(emit_dst(dst), rt_call("toNumber", [emit_val(src)])))]
  end

  defp emit_insn({:fmove, {:fr, _} = src, {:fr, _} = dst}, _, _, _) do
    [E.expr_stmt(E.assign(emit_dst(dst), emit_val(src)))]
  end

  defp emit_insn({:fmove, {:fr, _} = src, dst}, _, _, _) do
    [E.expr_stmt(E.assign(emit_dst(dst), rt_call("float", [emit_val(src)])))]
  end

  defp emit_insn({:fmove, src, {:fr, _} = dst}, _, _, _) do
    [E.expr_stmt(E.assign(emit_dst(dst), rt_call("toNumber", [emit_val(src)])))]
  end

  defp emit_insn({:bif, :fadd, _fail, [a, b], dst}, _, _, _) do
    [E.expr_stmt(E.assign(emit_dst(dst), E.binary("+", emit_val(a), emit_val(b))))]
  end

  defp emit_insn({:bif, :fsub, _fail, [a, b], dst}, _, _, _) do
    [E.expr_stmt(E.assign(emit_dst(dst), E.binary("-", emit_val(a), emit_val(b))))]
  end

  defp emit_insn({:bif, :fmul, _fail, [a, b], dst}, _, _, _) do
    [E.expr_stmt(E.assign(emit_dst(dst), E.binary("*", emit_val(a), emit_val(b))))]
  end

  defp emit_insn({:bif, :fdiv, _fail, [a, b], dst}, _, _, _) do
    [E.expr_stmt(E.assign(emit_dst(dst), E.binary("/", emit_val(a), emit_val(b))))]
  end

  defp emit_insn({:bif, :fnegate, _fail, [a], dst}, _, _, _) do
    [E.expr_stmt(E.assign(emit_dst(dst), E.unary("-", emit_val(a))))]
  end

  # ---- Control / Data movement ----

  defp emit_insn({:func_info, {:atom, mod}, {:atom, fun}, arity}, _, _, _) do
    [
      E.throw_stmt(
        E.new_expr(rt_id("BeamError"), [
          rt_call("atom", [E.lit("function_clause")]),
          E.lit("function_clause: #{mod}.#{fun}/#{arity}")
        ])
      )
    ]
  end

  defp emit_insn({:move, src, dst}, _, _, _) do
    [E.expr_stmt(E.assign(emit_dst(dst), emit_val(src)))]
  end

  defp emit_insn({:swap, a, b}, _, _, _) do
    da = emit_dst(a)
    db = emit_dst(b)
    [E.expr_stmt(E.assign(E.array_pattern([da, db]), E.array([db, da])))]
  end

  defp emit_insn({:jump, {:f, lbl}}, _, _, _) do
    jump_to(lbl)
  end

  defp emit_insn(:return, _, _, _) do
    [E.return_stmt(x_reg(0))]
  end

  # ---- Calls ----

  defp emit_insn({:call, arity, {mod, fun, _}}, _, _, _) do
    [vm_call_into_x0(Atom.to_string(mod), Atom.to_string(fun), arity)]
  end

  defp emit_insn({:call_only, arity, {mod, fun, _}}, _, _, _) do
    [vm_tail_call(Atom.to_string(mod), Atom.to_string(fun), arity)]
  end

  defp emit_insn({:call_last, arity, {mod, fun, _}, _dealloc}, _, _, _) do
    [vm_tail_call(Atom.to_string(mod), Atom.to_string(fun), arity)]
  end

  defp emit_insn({:call_ext, arity, {:extfunc, mod, fun, _}}, _, _, _) do
    [vm_call_into_x0(Atom.to_string(mod), Atom.to_string(fun), arity)]
  end

  defp emit_insn({:call_ext_only, arity, {:extfunc, mod, fun, _}}, _, _, _) do
    [vm_tail_call(Atom.to_string(mod), Atom.to_string(fun), arity)]
  end

  defp emit_insn({:call_ext_last, arity, {:extfunc, mod, fun, _}, _dealloc}, _, _, _) do
    [vm_tail_call(Atom.to_string(mod), Atom.to_string(fun), arity)]
  end

  defp emit_insn({:call_fun, arity}, _, _, _) do
    [
      E.expr_stmt(
        E.assign(
          x_reg(0),
          E.await_expr(
            E.call(E.member(E.id("vm"), "callFun"), [E.id("proc"), x_reg(arity), emit_x_args(arity)])
          )
        )
      )
    ]
  end

  defp emit_insn({:call_fun2, _tag, arity, fun_reg}, _, _, _) do
    [
      E.expr_stmt(
        E.assign(
          x_reg(0),
          E.await_expr(
            E.call(E.member(E.id("vm"), "callFun"), [
              E.id("proc"),
              emit_val(fun_reg),
              emit_x_args(arity)
            ])
          )
        )
      )
    ]
  end

  defp emit_insn({:apply, arity}, _, _, _) do
    [
      E.expr_stmt(
        E.assign(
          x_reg(0),
          E.await_expr(
            E.call(E.member(E.id("vm"), "call"), [
              E.id("proc"),
              E.member(x_reg(arity), "name"),
              E.member(x_reg(arity + 1), "name"),
              E.lit(arity),
              emit_x_args(arity)
            ])
          )
        )
      )
    ]
  end

  defp emit_insn({:apply_last, arity, _dealloc}, _, _, _) do
    [
      E.return_stmt(
        rt_call("tailCall", [
          E.member(x_reg(arity), "name"),
          E.member(x_reg(arity + 1), "name"),
          E.lit(arity),
          emit_x_args(arity)
        ])
      )
    ]
  end

  defp emit_insn(:send, _, _, _) do
    [
      E.expr_stmt(
        E.assign(
          x_reg(0),
          E.await_expr(
            E.call(E.member(E.id("vm"), "call"), [
              E.id("proc"),
              E.lit("erlang"),
              E.lit("send"),
              E.lit(2),
              E.array([x_reg(0), x_reg(1)])
            ])
          )
        )
      )
    ]
  end

  # ---- BIFs ----

  defp emit_insn({:bif, bif_name, :nofail, args, dst}, _, _, _) do
    emit_bif(bif_name, 0, args, dst)
  end

  defp emit_insn({:bif, bif_name, {:f, fail}, args, dst}, _, _, _) do
    emit_bif(bif_name, fail, args, dst)
  end

  defp emit_insn({:gc_bif, bif_name, :nofail, _live, args, dst}, _, _, _) do
    emit_bif(bif_name, 0, args, dst)
  end

  defp emit_insn({:gc_bif, bif_name, {:f, fail}, _live, args, dst}, _, _, _) do
    emit_bif(bif_name, fail, args, dst)
  end

  # ---- Tests & Selects ----

  defp emit_insn({:test, pred, {:f, fail}, args}, _, _, _) do
    [E.if_stmt(E.unary("!", emit_test_cond(pred, args)), jump_to(fail))]
  end

  defp emit_insn({:select_val, src, {:f, fail}, {:list, pairs}}, _, _, _) do
    chain =
      pairs
      |> Enum.chunk_every(2)
      |> Enum.reverse()
      |> Enum.reduce(E.block(jump_to(fail)), fn [val, {:f, lbl}], alt ->
        E.if_stmt(rt_call("eqExact", [E.id("_sv"), emit_val(val)]), jump_to(lbl), alt)
      end)

    [E.block([E.var_decl("const", "_sv", emit_val(src)), chain])]
  end

  defp emit_insn({:select_tuple_arity, src, {:f, fail}, {:list, pairs}}, _, _, _) do
    chain =
      pairs
      |> Enum.chunk_every(2)
      |> Enum.reverse()
      |> Enum.reduce(E.block(jump_to(fail)), fn [arity, {:f, lbl}], alt ->
        cond_expr =
          E.logical(
            "&&",
            rt_call("isTuple", [E.id("_st")]),
            E.binary(
              "===",
              E.member(E.member(E.id("_st"), "elements"), "length"),
              E.lit(arity)
            )
          )

        E.if_stmt(cond_expr, jump_to(lbl), alt)
      end)

    [E.block([E.var_decl("const", "_st", emit_val(src)), chain])]
  end

  # ---- Tuples / Lists / Maps / Funs ----

  defp emit_insn({:put_tuple2, dst, {:list, elems}}, _, _, _) do
    [E.expr_stmt(E.assign(emit_dst(dst), rt_call("tuple", Enum.map(elems, &emit_val/1))))]
  end

  defp emit_insn({:get_tuple_element, src, idx, dst}, _, _, _) do
    [
      E.expr_stmt(
        E.assign(emit_dst(dst), E.index(E.member(emit_val(src), "elements"), E.lit(idx)))
      )
    ]
  end

  defp emit_insn({:set_tuple_element, val, dst, idx}, _, _, _) do
    d = emit_dst(dst)

    mapped =
      E.call(E.member(E.member(d, "elements"), "map"), [
        E.arrow_fn(
          [E.id("_e"), E.id("_i")],
          [
            E.return_stmt(
              E.conditional(
                E.binary("===", E.id("_i"), E.lit(idx)),
                emit_val(val),
                E.id("_e")
              )
            )
          ],
          false
        )
      ])

    [E.expr_stmt(E.assign(d, rt_call("tuple", [E.spread(mapped)])))]
  end

  defp emit_insn({:put_list, hd, tl, dst}, _, _, _) do
    [E.expr_stmt(E.assign(emit_dst(dst), rt_call("cons", [emit_val(hd), emit_val(tl)])))]
  end

  defp emit_insn({:get_list, src, hd_dst, tl_dst}, _, _, _) do
    [
      E.block([
        E.var_decl("const", "_gl", emit_val(src)),
        E.expr_stmt(E.assign(emit_dst(hd_dst), E.member(E.id("_gl"), "head"))),
        E.expr_stmt(E.assign(emit_dst(tl_dst), E.member(E.id("_gl"), "tail")))
      ])
    ]
  end

  defp emit_insn({:get_hd, src, dst}, _, _, _) do
    [E.expr_stmt(E.assign(emit_dst(dst), E.member(emit_val(src), "head")))]
  end

  defp emit_insn({:get_tl, src, dst}, _, _, _) do
    [E.expr_stmt(E.assign(emit_dst(dst), E.member(emit_val(src), "tail")))]
  end

  defp emit_insn({:get_map_elements, {:f, fail}, src, {:list, pairs}}, _, _, _) do
    steps =
      pairs
      |> Enum.chunk_every(2)
      |> Enum.map(fn [k, d] ->
        E.block([
          E.var_decl("const", "_mv", rt_call("mapGet", [E.id("_gm"), emit_val(k)])),
          E.if_stmt(E.binary("===", E.id("_mv"), E.id("undefined")), jump_to(fail)),
          E.expr_stmt(E.assign(emit_dst(d), E.id("_mv")))
        ])
      end)

    [
      E.block(
        [
          E.var_decl("const", "_gm", emit_val(src)),
          E.if_stmt(E.unary("!", rt_call("isMap", [E.id("_gm")])), jump_to(fail))
        ] ++ steps
      )
    ]
  end

  defp emit_insn({:put_map_assoc, _fail, src, dst, _live, {:list, pairs}}, _, _, _) do
    updates =
      pairs
      |> Enum.chunk_every(2)
      |> Enum.map(fn [k, v] ->
        E.expr_stmt(E.assign(E.id("_pm"), rt_call("mapPut", [E.id("_pm"), emit_val(k), emit_val(v)])))
      end)

    [
      E.block(
        [E.var_decl("let", "_pm", emit_val(src))] ++
          updates ++
          [E.expr_stmt(E.assign(emit_dst(dst), E.id("_pm")))]
      )
    ]
  end

  defp emit_insn({:put_map_exact, {:f, fail}, src, dst, _live, {:list, pairs}}, _, _, _) do
    updates =
      pairs
      |> Enum.chunk_every(2)
      |> Enum.flat_map(fn [k, v] ->
        [
          E.if_stmt(
            E.unary("!", rt_call("mapHasKey", [E.id("_pm"), emit_val(k)])),
            fail_or_throw(fail, "badkey")
          ),
          E.expr_stmt(E.assign(E.id("_pm"), rt_call("mapPut", [E.id("_pm"), emit_val(k), emit_val(v)])))
        ]
      end)

    [
      E.block(
        [
          E.var_decl("let", "_pm", emit_val(src)),
          E.if_stmt(E.unary("!", rt_call("isMap", [E.id("_pm")])), fail_or_throw(fail, "badmap"))
        ] ++
          updates ++
          [E.expr_stmt(E.assign(emit_dst(dst), E.id("_pm")))]
      )
    ]
  end

  defp emit_insn({:make_fun3, {mod, fun, arity}, _idx, _uniq, dst, {:list, env}}, _, _, _) do
    user_arity = arity - length(env)

    [
      E.expr_stmt(
        E.assign(
          emit_dst(dst),
          rt_call("makeFun", [
            E.lit(Atom.to_string(mod)),
            E.lit(Atom.to_string(fun)),
            E.lit(user_arity),
            E.array(Enum.map(env, &emit_val/1))
          ])
        )
      )
    ]
  end

  # ---- Selective Receive & Timers ----

  defp emit_insn({:loop_rec, {:f, wait_lbl}, dst}, _, _, _) do
    [
      E.block([
        E.var_decl("const", "_msg", E.call(E.member(E.id("proc"), "peekMessage"), [])),
        E.if_stmt(E.binary("===", E.id("_msg"), E.id("undefined")), jump_to(wait_lbl)),
        E.expr_stmt(E.assign(emit_dst(dst), E.id("_msg")))
      ])
    ]
  end

  defp emit_insn(:remove_message, _, _, _) do
    [E.expr_stmt(E.call(E.member(E.id("proc"), "removeMessage"), []))]
  end

  defp emit_insn({:loop_rec_end, {:f, loop_lbl}}, _, _, _) do
    [E.expr_stmt(E.call(E.member(E.id("proc"), "advanceScan"), [])) | jump_to(loop_lbl)]
  end

  defp emit_insn({:wait, {:f, loop_lbl}}, _, _, _) do
    [
      E.expr_stmt(
        E.await_expr(E.call(E.member(E.id("proc"), "waitForMessage"), [E.lit("infinity")]))
      )
      | jump_to(loop_lbl)
    ]
  end

  defp emit_insn({:wait_timeout, {:f, loop_lbl}, timeout_src}, _, _, _) do
    is_inf =
      E.logical(
        "&&",
        rt_call("isAtom", [E.id("_t")]),
        E.binary("===", E.member(E.id("_t"), "name"), E.lit("infinity"))
      )

    [
      E.block([
        E.var_decl("const", "_t", emit_val(timeout_src)),
        E.var_decl(
          "const",
          "_ms",
          E.conditional(is_inf, E.lit("infinity"), rt_call("toNumber", [E.id("_t")]))
        ),
        E.var_decl(
          "const",
          "_res",
          E.await_expr(E.call(E.member(E.id("proc"), "waitForMessage"), [E.id("_ms")]))
        ),
        E.if_stmt(E.binary("===", E.id("_res"), E.lit("message")), jump_to(loop_lbl))
      ])
    ]
  end

  defp emit_insn(:timeout, _, _, _) do
    [E.expr_stmt(E.call(E.member(E.id("proc"), "resetScan"), []))]
  end

  # ---- Binary construction (OTP 29 bs_create_bin) ----

  defp emit_insn({:bs_create_bin, {:f, fail}, _heap, _live, _unit, dst, {:list, segs}}, _, _, _) do
    call_expr = E.call(E.member(E.id("vm"), "bsCreateBin"), [E.array(parse_bs_segments(segs))])
    assign_stmt = E.expr_stmt(E.assign(emit_dst(dst), call_expr))

    if fail == 0 do
      [assign_stmt]
    else
      [E.try_stmt([assign_stmt], jump_to(fail))]
    end
  end

  # ---- Error instructions ----

  defp emit_insn({:badmatch, val}, _, _, _) do
    v = emit_val(val)

    [
      E.throw_stmt(
        E.new_expr(rt_id("BeamError"), [
          rt_call("tuple", [rt_call("atom", [E.lit("badmatch")]), v]),
          E.binary("+", E.lit("badmatch: "), rt_call("formatTerm", [v]))
        ])
      )
    ]
  end

  defp emit_insn({:case_end, val}, _, _, _) do
    v = emit_val(val)

    [
      E.throw_stmt(
        E.new_expr(rt_id("BeamError"), [
          rt_call("tuple", [rt_call("atom", [E.lit("case_clause")]), v]),
          E.binary("+", E.lit("case_clause: "), rt_call("formatTerm", [v]))
        ])
      )
    ]
  end

  defp emit_insn(:if_end, _, _, _) do
    [
      E.throw_stmt(
        E.new_expr(rt_id("BeamError"), [
          rt_call("atom", [E.lit("if_clause")]),
          E.lit("if_clause")
        ])
      )
    ]
  end

  defp emit_insn(other, mod_name, fun_name, arity) do
    raise "Unsupported BEAM instruction in #{mod_name}.#{fun_name}/#{arity}: #{inspect(other)}"
  end

  # ---- Helpers ----

  defp rt_id(name), do: E.id(name)
  defp rt_call(name, args), do: E.call(E.id(name), args)
  defp x_reg(i), do: E.index(E.id("x"), E.lit(i))

  defp jump_to(lbl) do
    [E.expr_stmt(E.assign(E.id("pc"), E.lit(lbl))), E.continue_stmt()]
  end

  defp vm_call_into_x0(mod, fun, arity) do
    E.expr_stmt(
      E.assign(
        x_reg(0),
        E.await_expr(
          E.call(E.member(E.id("vm"), "call"), [
            E.id("proc"),
            E.lit(mod),
            E.lit(fun),
            E.lit(arity),
            emit_x_args(arity)
          ])
        )
      )
    )
  end

  defp vm_tail_call(mod, fun, arity) do
    E.return_stmt(rt_call("tailCall", [E.lit(mod), E.lit(fun), E.lit(arity), emit_x_args(arity)]))
  end

  defp emit_bif(bif_name, fail, args, dst) do
    arity = length(args)

    call_expr =
      E.await_expr(
        E.call(E.member(E.id("vm"), "call"), [
          E.id("proc"),
          E.lit("erlang"),
          E.lit(Atom.to_string(bif_name)),
          E.lit(arity),
          E.array(Enum.map(args, &emit_val/1))
        ])
      )

    assign_stmt = E.expr_stmt(E.assign(emit_dst(dst), call_expr))

    if fail == 0 do
      [assign_stmt]
    else
      [E.try_stmt([assign_stmt], jump_to(fail))]
    end
  end

  defp emit_test_cond(:is_eq_exact, [a, b]), do: rt_call("eqExact", [emit_val(a), emit_val(b)])
  defp emit_test_cond(:is_ne_exact, [a, b]), do: E.unary("!", rt_call("eqExact", [emit_val(a), emit_val(b)]))
  defp emit_test_cond(:is_eq, [a, b]), do: rt_call("eq", [emit_val(a), emit_val(b)])
  defp emit_test_cond(:is_ne, [a, b]), do: E.unary("!", rt_call("eq", [emit_val(a), emit_val(b)]))
  defp emit_test_cond(:is_lt, [a, b]), do: E.binary("<", rt_call("compareTerm", [emit_val(a), emit_val(b)]), E.lit(0))
  defp emit_test_cond(:is_ge, [a, b]), do: E.binary(">=", rt_call("compareTerm", [emit_val(a), emit_val(b)]), E.lit(0))
  defp emit_test_cond(:is_atom, [a]), do: rt_call("isAtom", [emit_val(a)])
  defp emit_test_cond(:is_boolean, [a]), do: rt_call("isBoolean", [emit_val(a)])
  defp emit_test_cond(:is_integer, [a]), do: rt_call("isInteger", [emit_val(a)])
  defp emit_test_cond(:is_float, [a]), do: rt_call("isFloat", [emit_val(a)])
  defp emit_test_cond(:is_number, [a]), do: rt_call("isNumber", [emit_val(a)])
  defp emit_test_cond(:is_tuple, [a]), do: rt_call("isTuple", [emit_val(a)])

  defp emit_test_cond(:test_arity, [a, n]) do
    v = emit_val(a)
    E.logical("&&", rt_call("isTuple", [v]), E.binary("===", E.member(E.member(v, "elements"), "length"), E.lit(n)))
  end

  defp emit_test_cond(:is_tagged_tuple, [a, n, tag]) do
    v = emit_val(a)

    E.logical(
      "&&",
      E.logical("&&", rt_call("isTuple", [v]), E.binary("===", E.member(E.member(v, "elements"), "length"), E.lit(n))),
      rt_call("eqExact", [E.index(E.member(v, "elements"), E.lit(0)), emit_val(tag)])
    )
  end

  defp emit_test_cond(:is_nil, [a]), do: rt_call("isNil", [emit_val(a)])
  defp emit_test_cond(:is_nonempty_list, [a]), do: rt_call("isCons", [emit_val(a)])
  defp emit_test_cond(:is_list, [a]), do: rt_call("isList", [emit_val(a)])
  defp emit_test_cond(:is_binary, [a]), do: rt_call("isBinary", [emit_val(a)])
  defp emit_test_cond(:is_bitstring, [a]), do: rt_call("isBinary", [emit_val(a)])
  defp emit_test_cond(:is_map, [a]), do: rt_call("isMap", [emit_val(a)])
  defp emit_test_cond(:is_pid, [a]), do: rt_call("isPid", [emit_val(a)])
  defp emit_test_cond(:is_reference, [a]), do: rt_call("isRef", [emit_val(a)])
  defp emit_test_cond(:is_function, [a]), do: rt_call("isFun", [emit_val(a)])

  defp emit_test_cond(:is_function2, [a, n]) do
    v = emit_val(a)
    E.logical("&&", rt_call("isFun", [v]), E.binary("===", E.member(v, "arity"), E.call(E.id("Number"), [emit_val(n)])))
  end

  defp emit_test_cond(:has_map_fields, [m | keys]) do
    mv = emit_val(m)

    Enum.reduce(keys, rt_call("isMap", [mv]), fn k, acc ->
      E.logical("&&", acc, rt_call("mapHasKey", [mv, emit_val(k)]))
    end)
  end

  defp emit_test_cond(pred, args) do
    raise "Unsupported BEAM test predicate #{inspect(pred)} with args #{inspect(args)}"
  end

  defp parse_bs_segments([]), do: []

  defp parse_bs_segments([{:atom, :string}, _idx, _unit, _flags, {:string, str}, _size | rest]) do
    str_bin = if is_list(str), do: List.to_string(str), else: str

    seg =
      E.object([
        E.prop(E.id("type"), E.lit("string")),
        E.prop(E.id("value"), E.lit(str_bin))
      ])

    [seg | parse_bs_segments(rest)]
  end

  defp parse_bs_segments([{:atom, :binary}, _idx, _unit, _flags, src, _size | rest]) do
    seg =
      E.object([
        E.prop(E.id("type"), E.lit("binary")),
        E.prop(E.id("value"), emit_val(src))
      ])

    [seg | parse_bs_segments(rest)]
  end

  defp parse_bs_segments([{:atom, :append}, _idx, _unit, _flags, src, _size | rest]) do
    seg =
      E.object([
        E.prop(E.id("type"), E.lit("append")),
        E.prop(E.id("value"), emit_val(src))
      ])

    [seg | parse_bs_segments(rest)]
  end

  defp parse_bs_segments([{:atom, :utf8}, _idx, _unit, _flags, src, _size | rest]) do
    seg =
      E.object([
        E.prop(E.id("type"), E.lit("utf8")),
        E.prop(E.id("value"), emit_val(src))
      ])

    [seg | parse_bs_segments(rest)]
  end

  defp parse_bs_segments([{:atom, :integer}, _idx, unit, _flags, src, size | rest]) do
    size_expr =
      case size do
        {:integer, n} -> E.lit(n * unit)
        _ -> E.binary("*", E.call(E.id("Number"), [emit_val(size)]), E.lit(unit))
      end

    seg =
      E.object([
        E.prop(E.id("type"), E.lit("integer")),
        E.prop(E.id("value"), emit_val(src)),
        E.prop(E.id("size"), size_expr)
      ])

    [seg | parse_bs_segments(rest)]
  end

  defp parse_bs_segments(other) do
    raise "Unsupported bs_create_bin segment: #{inspect(other)}"
  end

  defp fail_or_throw(0, reason) do
    [E.throw_stmt(E.new_expr(rt_id("BeamError"), [rt_call("atom", [E.lit(reason)])]))]
  end

  defp fail_or_throw(fail, _reason), do: jump_to(fail)

  defp emit_x_args(0), do: E.array([])
  defp emit_x_args(arity), do: E.array(Enum.map(0..(arity - 1), &x_reg/1))

  defp emit_dst({:tr, reg, _type}), do: emit_dst(reg)
  defp emit_dst({:x, i}), do: E.index(E.id("x"), E.lit(i))
  defp emit_dst({:y, i}), do: E.index(E.id("y"), E.lit(i))
  defp emit_dst({:fr, i}), do: E.index(E.id("fr"), E.lit(i))

  defp emit_val({:tr, reg, _type}), do: emit_val(reg)
  defp emit_val({:x, i}), do: E.index(E.id("x"), E.lit(i))
  defp emit_val({:y, i}), do: E.index(E.id("y"), E.lit(i))
  defp emit_val({:fr, i}), do: E.index(E.id("fr"), E.lit(i))
  defp emit_val(nil), do: rt_id("NIL")
  defp emit_val({:integer, n}), do: E.lit(n)
  defp emit_val({:float, f}), do: rt_call("float", [E.lit(f)])
  defp emit_val({:atom, a}), do: rt_call("atom", [E.lit(Atom.to_string(a))])
  defp emit_val({:literal, term}), do: emit_literal(term)
  defp emit_val(n) when is_integer(n), do: E.lit(n)

  defp emit_literal(n) when is_integer(n), do: E.lit(n)
  defp emit_literal(f) when is_float(f), do: rt_call("float", [E.lit(f)])
  defp emit_literal(a) when is_atom(a), do: rt_call("atom", [E.lit(Atom.to_string(a))])
  defp emit_literal([]), do: rt_id("NIL")
  defp emit_literal(list) when is_list(list), do: emit_list_literal(list)

  defp emit_literal(tuple) when is_tuple(tuple) do
    rt_call("tuple", tuple |> Tuple.to_list() |> Enum.map(&emit_literal/1))
  end

  defp emit_literal(bin) when is_binary(bin) do
    bytes = bin |> :binary.bin_to_list() |> Enum.map(&E.lit/1)
    rt_call("binary", [E.array(bytes)])
  end

  defp emit_literal(map) when is_map(map) do
    entries =
      map
      |> Map.to_list()
      |> Enum.map(fn {k, v} -> E.array([emit_literal(k), emit_literal(v)]) end)

    rt_call("beamMap", [E.array(entries)])
  end

  defp emit_list_literal([]), do: rt_id("NIL")
  defp emit_list_literal([h | t]), do: rt_call("cons", [emit_literal(h), emit_list_literal(t)])
end
