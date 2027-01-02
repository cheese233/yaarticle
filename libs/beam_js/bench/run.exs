# Real-World Project Benchmark Suite for `beam_js` + `@beam-vm/runtime`
# Run from repo root:
#   mix run --no-start libs/beam_js/bench/run.exs

defmodule BeamJS.RealWorldBench do
  @repo_root Path.expand("../../..", __DIR__)
  @runner_mjs Path.expand("runner.mjs", __DIR__)

  defp beam_of(mod) do
    case :code.get_object_code(mod) do
      {^mod, bin, _} -> {mod, bin}
      :error -> raise "Could not load .beam object code for #{inspect(mod)}"
    end
  end

  defp compile_quoted_ephemeral(code_str) do
    {:ok, quoted} = Code.string_to_quoted(code_str)
    prev = Code.get_compiler_option(:ignore_module_conflict)
    Code.put_compiler_option(:ignore_module_conflict, true)

    try do
      Code.compile_quoted(quoted)
    after
      Code.put_compiler_option(:ignore_module_conflict, prev)
    end
  end

  defp ast_stats(ast) do
    imports =
      case ast.body do
        [%{type: "ImportDeclaration", specifiers: specs} | _] ->
          Enum.map(specs, & &1.imported.name)

        _ ->
          []
      end

    bifs = Enum.filter(imports, &String.starts_with?(&1, "bif_"))
    helpers = Enum.reject(imports, &String.starts_with?(&1, "bif_"))

    kept_fns =
      for %{
            type: "ExportNamedDeclaration",
            declaration: %{id: %{name: "registerAll"}, body: %{body: stmts}}
          } <- ast.body,
          %{
            type: "ExpressionStatement",
            expression: %{
              callee: %{property: %{name: "registerModule"}},
              arguments: [_, %{properties: props} | _]
            }
          } <- stmts,
          reduce: 0 do
        acc -> acc + length(props)
      end

    %{kept_fns: kept_fns, bifs: length(bifs), helpers: length(helpers)}
  end

  defp total_beam_fns(beams) do
    Enum.reduce(beams, 0, fn {_mod, bin}, acc ->
      {:beam_file, _m, _exp, _attr, _ci, fns} = :beam_disasm.file(bin)

      count =
        Enum.count(fns, fn {:function, name, _a, _e, _i} ->
          name not in [:__info__, :module_info, :"-inlined-__info__/1-"]
        end)

      acc + count
    end)
  end

  defp bench_beam(mod, fun, warmup, iterations) do
    for _ <- 1..warmup, do: apply(mod, fun, [])
    t0 = System.monotonic_time(:microsecond)
    for _ <- 1..iterations, do: apply(mod, fun, [])
    elapsed_us = System.monotonic_time(:microsecond) - t0
    mean_us = elapsed_us / iterations
    ops_per_sec = iterations * 1_000_000 / max(elapsed_us, 1)
    %{elapsed_ms: Float.round(elapsed_us / 1000, 2), mean_us: Float.round(mean_us, 2), ops_per_sec: Float.round(ops_per_sec, 2)}
  end

  defp runtime_dist_url do
    Path.join(@repo_root, "packages/runtime/dist/index.js")
    |> String.replace("\\", "/")
    |> then(fn p -> if String.starts_with?(p, "/"), do: "file://#{p}", else: "file:///#{p}" end)
  end

  defp build_workload(spec, tmp_dir) do
    beams =
      case spec.kind do
        :hex ->
          compiled_driver = compile_quoted_ephemeral(spec.driver_code)
          Enum.map(spec.extra_mods, &beam_of/1) ++ compiled_driver

        :beam_js_kernel ->
          # Compile native OTP 29 version for baseline timing + parity
          _native = compile_quoted_ephemeral(spec.native_code)
          # Compile BeamJS.Kernel version for AOT
          {:ok, block_ast} = Code.string_to_quoted(spec.beam_js_block)
          mod_name = spec.entry_mod

          module_ast =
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
                unquote(block_ast)
              end
            end

          prev = Code.get_compiler_option(:ignore_module_conflict)
          Code.put_compiler_option(:ignore_module_conflict, true)

          compiled_user =
            try do
              Code.compile_quoted(module_ast)
            after
              Code.put_compiler_option(:ignore_module_conflict, prev)
            end

          [beam_of(BeamJS.Kernel)] ++ compiled_user
      end

    beam_bytes = Enum.reduce(beams, 0, fn {_, b}, acc -> acc + byte_size(b) end)
    total_fns = total_beam_fns(beams)

    # Measure AOT compile time (average of 3 runs after 1 warmup for stability, or 1 if huge)
    _warm = BeamJS.AOT.compile_modules(beams, entry: {spec.entry_mod, spec.entry_fun, 0}, tree_shake: true)
    t0 = System.monotonic_time(:microsecond)
    ast = BeamJS.AOT.compile_modules(beams, entry: {spec.entry_mod, spec.entry_fun, 0}, tree_shake: true)
    aot_ms = Float.round((System.monotonic_time(:microsecond) - t0) / 1000, 2)

    stats = ast_stats(ast)
    ast_path = Path.join(tmp_dir, "#{spec.id}.ast.json")
    File.write!(ast_path, BeamJS.to_json(ast))

    native_mod = Map.get(spec, :native_mod, spec.entry_mod)
    expected_output = apply(native_mod, spec.entry_fun, [])
    beam_bench =
      if Map.get(spec, :run_bench, true) do
        bench_beam(native_mod, spec.entry_fun, spec.beam_warmup, spec.beam_iterations)
      else
        nil
      end

    %{
      meta: %{
        id: spec.id,
        name: spec.name,
        beam_bytes: beam_bytes,
        total_fns: total_fns,
        kept_fns: stats.kept_fns,
        bifs: stats.bifs,
        helpers: stats.helpers,
        aot_ms: aot_ms,
        beam_bench: beam_bench,
        beam_warmup: spec.beam_warmup,
        beam_iterations: spec.beam_iterations
      },
      manifest_entry: %{
        id: spec.id,
        name: spec.name,
        astPath: ast_path,
        entryMod: Atom.to_string(spec.entry_mod),
        entryFun: Atom.to_string(spec.entry_fun),
        expectedOutput: expected_output,
        warmup: spec.js_warmup,
        iterations: spec.js_iterations,
        runBench: Map.get(spec, :run_bench, true)
      }
    }
  end

  defp build_islands(tmp_dir) do
    island_specs = [
      %{id: "like_button", name: "LikeButton", mod: ArticleWeb.Components.LikeButton},
      %{id: "theme_toggle", name: "ThemeToggle", mod: ArticleWeb.Components.ThemeToggle},
      %{id: "article_enhancer", name: "ArticleEnhancer", mod: ArticleWeb.Components.ArticleEnhancer},
      %{id: "elixir_repl", name: "ElixirRepl", mod: ArticleWeb.Components.ElixirRepl}
    ]

    # Compile an eval snippet for ElixirRepl's Code.eval_string benchmark
    eval_samples = [
      {"arithmetic", "1 + 2 * 3", []},
      {"binding_assign", "x = 20 + 22", []},
      {"pipeline_for", "for x <- [1, 2, 3, 4], rem(x, 2) == 0, do: x * x", []},
      {"map_access", "data = %{a: %{b: [10, 20]}}; get_in(data, [:a, :b])", []}
    ]

    eval_timings =
      Enum.map(eval_samples, fn {label, code, vars} ->
        # Warmup
        {:ok, _} = BeamJS.Eval.compile_string(code, vars: vars)
        t0 = System.monotonic_time(:microsecond)
        iters = 10

        last =
          Enum.reduce(1..iters, nil, fn _, _ ->
            {:ok, res} = BeamJS.Eval.compile_string(code, vars: vars)
            res
          end)

        mean_ms = Float.round((System.monotonic_time(:microsecond) - t0) / 1000 / iters, 2)
        ast_json = BeamJS.to_json(last.ast)
        %{label: label, code: code, mean_ms: mean_ms, ast_bytes: byte_size(ast_json), res: last}
      end)

    repl_eval = Enum.find(eval_timings, &(&1.label == "binding_assign"))
    repl_eval_ast_path = Path.join(tmp_dir, "repl_eval.ast.json")
    File.write!(repl_eval_ast_path, BeamJS.to_json(repl_eval.res.ast))

    islands =
      Enum.map(island_specs, fn spec ->
        # Clear persistent_term cache to measure true cold AOT compile time
        cache_key = {spec.mod, :beam_ast_json, "/assets/beam-js-runtime.js"}
        :persistent_term.erase(cache_key)

        t0 = System.monotonic_time(:microsecond)
        ast_json = spec.mod.__beam_ast_json__("/assets/beam-js-runtime.js")
        aot_ms = Float.round((System.monotonic_time(:microsecond) - t0) / 1000, 2)

        # Parse JSON AST to count kept functions & BIFs
        ast_decoded = :json.decode(ast_json)
        imports =
          case ast_decoded["body"] do
            [%{"type" => "ImportDeclaration", "specifiers" => specs} | _] ->
              Enum.map(specs, & &1["imported"]["name"])

            _ ->
              []
          end

        bifs = Enum.count(imports, &String.starts_with?(&1, "bif_"))

        kept_fns =
          for %{"type" => "ExportNamedDeclaration", "declaration" => %{"id" => %{"name" => "registerAll"}, "body" => %{"body" => stmts}}} <-
                ast_decoded["body"],
              %{
                "type" => "ExpressionStatement",
                "expression" => %{
                  "callee" => %{"property" => %{"name" => "registerModule"}},
                  "arguments" => [_, %{"properties" => props} | _]
                }
              } <- stmts,
              reduce: 0 do
            acc -> acc + length(props)
          end

        ast_path = Path.join(tmp_dir, "island_#{spec.id}.ast.json")
        File.write!(ast_path, ast_json)

        manifest_entry = %{
          id: spec.id,
          name: spec.name,
          astPath: ast_path,
          clientMod: Atom.to_string(spec.mod.__beam_client_module__()),
          evalAstPath: if(spec.id == "elixir_repl", do: repl_eval_ast_path, else: nil),
          evalModName: if(spec.id == "elixir_repl", do: repl_eval.res.module, else: nil)
        }

        meta = %{
          id: spec.id,
          name: spec.name,
          aot_ms: aot_ms,
          kept_fns: kept_fns,
          bifs: bifs,
          ast_bytes: byte_size(ast_json)
        }

        {meta, manifest_entry}
      end)

    {Enum.map(islands, &elem(&1, 0)), Enum.map(islands, &elem(&1, 1)), eval_timings}
  end

  def run do
    tmp_dir = Path.join(System.tmp_dir!(), "beam_js_bench_#{System.unique_integer([:positive])}")
    File.mkdir_p!(tmp_dir)

    try do
      workload_specs = [
        %{
          id: "hpax",
          name: "HPAX (HTTP/2 HPACK + Huffman)",
          kind: :hex,
          extra_mods: [HPAX, HPAX.Table, HPAX.Huffman, HPAX.Types, Keyword, Map],
          entry_mod: Bench.HPAXDriver,
          entry_fun: :run,
          beam_warmup: 50,
          beam_iterations: 2000,
          js_warmup: 20,
          js_iterations: 200,
          driver_code: ~S"""
          defmodule Bench.HPAXDriver do
            def run do
              enc = HPAX.new(4096)
              dec = HPAX.new(4096)
              headers1 = [
                {:store, ":method", "GET"},
                {:store, ":scheme", "https"},
                {:store, ":path", "/posts/beam-js-aot-benchmarks?page=1&sort=desc"},
                {:store, ":authority", "yaarticle.example.com"},
                {:store, "user-agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) BeamJS/1.0"},
                {:store, "accept", "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8"},
                {:store, "accept-encoding", "gzip, deflate, br"},
                {:store, "cache-control", "no-cache"},
                {:never_store, "authorization", "Bearer eyJhbGciOiJIUzI1NiJ9.secret"}
              ]
              {encoded1, enc2} = HPAX.encode(headers1, enc)
              bin1 = :erlang.iolist_to_binary(encoded1)
              {:ok, decoded1, dec2} = HPAX.decode(bin1, dec)

              headers2 = [
                {:store, ":method", "GET"},
                {:store, ":scheme", "https"},
                {:store, ":path", "/posts/second-article"},
                {:store, ":authority", "yaarticle.example.com"},
                {:store, "user-agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) BeamJS/1.0"}
              ]
              {encoded2, _enc3} = HPAX.encode(headers2, enc2)
              bin2 = :erlang.iolist_to_binary(encoded2)
              {:ok, decoded2, _dec3} = HPAX.decode(bin2, dec2)

              :erlang.iolist_to_binary([
                :erlang.integer_to_binary(byte_size(bin1)), "|",
                :erlang.integer_to_binary(byte_size(bin2)), "|",
                :erlang.integer_to_binary(length(decoded1)), "|",
                :erlang.integer_to_binary(length(decoded2)), "|",
                :erlang.integer_to_binary(:erlang.crc32(bin1)), "|",
                :erlang.integer_to_binary(:erlang.crc32(bin2)), "|",
                Enum.map(decoded1 ++ decoded2, fn {k, v} -> [k, "=", v, ";"] end)
              ])
            end
          end
          """
        },
        %{
          id: "mime",
          name: "MIME (Elixir MIME DB — 19 lookups)",
          kind: :hex,
          extra_mods: [MIME, Path, String, IO, :filename],
          entry_mod: Bench.MIMEDriver,
          entry_fun: :run,
          beam_warmup: 100,
          beam_iterations: 5000,
          js_warmup: 50,
          js_iterations: 1000,
          driver_code: ~S"""
          defmodule Bench.MIMEDriver do
            def run do
              paths = [
                "assets/app.js", "styles/main.css", "img/photo.webp",
                "docs/paper.pdf", "api/data.json", "media/video.mp4",
                "fonts/inter.woff2", "backup/archive.tar.gz", "unknown/file.xyz123"
              ]
              r1 = Enum.map(paths, &MIME.from_path/1)
              r2 = Enum.map(["application/json", "text/html", "image/jpeg", "application/wasm"], fn ct ->
                Enum.join(MIME.extensions(ct), ",")
              end)
              r3 = Enum.map(["js", "html", "png", "wasm", "mjs", "svg"], &MIME.type/1)
              Enum.join(r1 ++ r2 ++ r3, "|")
            end
          end
          """
        },
        %{
          id: "mime_type_only",
          name: "MIME (DCE: MIME.type/1 only)",
          kind: :hex,
          extra_mods: [MIME, Path, String, IO, :filename],
          entry_mod: Bench.MIMETypeOnly,
          entry_fun: :run,
          beam_warmup: 100,
          beam_iterations: 5000,
          js_warmup: 50,
          js_iterations: 2000,
          driver_code: ~S"""
          defmodule Bench.MIMETypeOnly do
            def run do
              Enum.join(Enum.map(["js", "html", "png", "wasm", "mjs", "svg"], &MIME.type/1), "|")
            end
          end
          """
        },
        %{
          id: "jason",
          name: "Jason (JSON decode + encode roundtrip)",
          kind: :hex,
          extra_mods: [
            Jason, Jason.Decoder, Jason.Decoder.Unescape, Jason.Encode,
            Jason.Encoder, Jason.Encoder.Atom, Jason.Encoder.BitString,
            Jason.Encoder.Integer, Jason.Encoder.Float, Jason.Encoder.List,
            Jason.Encoder.Map, Jason.DecodeError, Jason.EncodeError, Keyword, Map
          ],
          entry_mod: Bench.JasonDriver,
          entry_fun: :run,
          beam_warmup: 50,
          beam_iterations: 2000,
          js_warmup: 20,
          js_iterations: 300,
          driver_code: ~S"""
          defmodule Bench.JasonDriver do
            defp canonical(m) when is_map(m) do
              m
              |> :maps.to_list()
              |> :lists.sort()
              |> Enum.map(fn {k, v} -> [k, "=", canonical(v)] end)
              |> Enum.join(",")
              |> then(&("{" <> &1 <> "}"))
            end
            defp canonical(l) when is_list(l), do: "[" <> Enum.join(Enum.map(l, &canonical/1), ",") <> "]"
            defp canonical(v) when is_binary(v), do: v
            defp canonical(v) when is_integer(v), do: :erlang.integer_to_binary(v)
            defp canonical(v) when is_float(v), do: :erlang.float_to_binary(v, [:short])
            defp canonical(v) when is_atom(v), do: :erlang.atom_to_binary(v)

            def run do
              json = ~s({"id":42,"title":"BeamJS AOT \u0041\u4e2d\u6587","published":true,"rating":99.5,"author":{"name":"Alice","roles":["admin","editor"]},"tags":["elixir","otp29","v8","wasm-free"],"metrics":{"views":128450,"likes":932,"ratio":0.00725,"errors":null},"items":[{"k":"alpha","v":1},{"k":"beta","v":-2345},{"k":"gamma","v":98765}]})
              {:ok, data} = Jason.decode(json)
              {:ok, encoded} = Jason.encode(data)
              {:ok, data2} = Jason.decode(encoded)
              if data == data2, do: "OK:" <> canonical(data2), else: "MISMATCH"
            end
          end
          """
        },
        %{
          id: "makeup_elixir",
          name: "Makeup.ElixirLexer (NimbleParsec)",
          kind: :hex,
          extra_mods: [
            Makeup.Lexers.ElixirLexer,
            Makeup.Lexers.ElixirLexer.Atoms,
            Makeup.Lexers.ElixirLexer.Variables,
            Makeup.Lexers.ElixirLexer.Helper,
            Makeup.Lexer.Combinators,
            Makeup.Lexer.Postprocess,
            Makeup.Lexer.Groups,
            Keyword, Map, String, Range
          ],
          entry_mod: Bench.MakeupDriver,
          entry_fun: :run,
          beam_warmup: 20,
          beam_iterations: 500,
          js_warmup: 5,
          js_iterations: 50,
          driver_code: ~S'''
          defmodule Bench.MakeupDriver do
            def run do
              src = """
              defmodule YaArticle.Pipeline do
                @moduledoc "Sample Elixir module for NimbleParsec lexing"
                @limit 100

                def process(items) when is_list(items) do
                  items
                  |> Enum.filter(fn x -> x > 0 and x <= @limit end)
                  |> Enum.map(&(&1 * 2 + 1))
                  |> Enum.reduce(0, &+/2)
                end
              end
              """
              tokens = Makeup.Lexers.ElixirLexer.lex(src, group_prefix: "g")
              tokens
              |> Enum.map(fn {type, _meta, val} ->
                :erlang.atom_to_binary(type) <> ":" <> :erlang.iolist_to_binary(val)
              end)
              |> Enum.join("|")
            end
          end
          '''
        },
        %{
          id: "actor_ring",
          name: "Actor Ring (100 procs x 100 hops)",
          kind: :beam_js_kernel,
          entry_mod: Bench.ActorRingJS,
          native_mod: Bench.ActorRingNative,
          entry_fun: :run,
          beam_warmup: 5,
          beam_iterations: 100,
          js_warmup: 3,
          js_iterations: 20,
          native_code: ~S"""
          defmodule Bench.ActorRingNative do
            defp node_loop(next_pid, parent) do
              receive do
                {:ring, 0, acc} ->
                  send(next_pid, :stop)
                  send(parent, {:done, acc})
                {:ring, hops, acc} ->
                  send(next_pid, {:ring, hops - 1, acc + 1})
                  node_loop(next_pid, parent)
                :stop ->
                  send(next_pid, :stop)
                  :ok
              end
            end

            defp spawn_chain(0, first_pid, _parent), do: first_pid
            defp spawn_chain(n, next_pid, parent) do
              pid = spawn(fn -> node_loop(next_pid, parent) end)
              spawn_chain(n - 1, pid, parent)
            end

            def run do
              parent = self()
              # 100 processes wired in a ring; message traverses 100 * 100 = 10,000 hops
              tail =
                spawn(fn ->
                  receive do
                    {:link_head, head} -> node_loop(head, parent)
                  end
                end)

              head = spawn_chain(99, tail, parent)
              send(tail, {:link_head, head})
              send(head, {:ring, 10_000, 0})

              receive do
                {:done, acc} -> "hops=" <> :erlang.integer_to_binary(acc)
              end
            end
          end
          """,
          beam_js_block: ~S"""
          defp node_loop(next_pid, parent) do
            receive do
              {:ring, 0, acc} ->
                send(next_pid, :stop)
                send(parent, {:done, acc})
              {:ring, hops, acc} ->
                send(next_pid, {:ring, hops - 1, acc + 1})
                node_loop(next_pid, parent)
              :stop ->
                send(next_pid, :stop)
                :ok
            end
          end

          defp spawn_chain(0, first_pid, _parent), do: first_pid
          defp spawn_chain(n, next_pid, parent) do
            pid = spawn(fn -> node_loop(next_pid, parent) end)
            spawn_chain(n - 1, pid, parent)
          end

          def run do
            parent = self()
            tail =
              spawn(fn ->
                receive do
                  {:link_head, head} -> node_loop(head, parent)
                end
              end)

            head = spawn_chain(99, tail, parent)
            send(tail, {:link_head, head})
            send(head, {:ring, 10_000, 0})

            receive do
              {:done, acc} -> "hops=" <> :erlang.integer_to_binary(acc)
            end
          end
          """
        },
        %{
          id: "otp29_pipeline",
          name: "OTP 29 ETF + Hash + Kernel Pipeline",
          kind: :beam_js_kernel,
          entry_mod: Bench.OTP29PipelineJS,
          native_mod: Bench.OTP29PipelineNative,
          entry_fun: :run,
          beam_warmup: 50,
          beam_iterations: 2000,
          js_warmup: 20,
          js_iterations: 300,
          native_code: ~S"""
          defmodule Bench.OTP29PipelineNative do
            defp hex_byte(b) do
              hi = div(b, 16)
              lo = rem(b, 16)
              <<hex_digit(hi), hex_digit(lo)>>
            end
            defp hex_digit(d) when d < 10, do: ?0 + d
            defp hex_digit(d), do: ?a + (d - 10)
            defp to_hex(<<>>), do: ""
            defp to_hex(<<b, rest::binary>>), do: hex_byte(b) <> to_hex(rest)

            def run do
              # Build structured state using Kernel `for` comprehension
              records =
                for i <- 1..20, rem(i, 2) == 0 do
                  %{id: i, tag: "item-#{i}", score: i * 10}
                end

              doc = %{
                version: 29,
                service: "yaarticle-edge",
                records: records,
                meta: %{active: true, count: length(records)}
              }

              # Access get_in / put_in / update_in
              doc = update_in(doc, [:meta, :count], &(&1 + 100))
              doc = put_in(doc, [:meta, :checked], true)
              ver = get_in(doc, [:version])

              # OTP 29 ETF term_to_binary -> crc32 & md5 -> binary_to_term roundtrip
              etf = :erlang.term_to_binary(doc, [:deterministic])
              crc = :erlang.crc32(etf)
              digest = :erlang.md5(etf)
              restored = :erlang.binary_to_term(etf)

              # Kernel inspect + Regex ~r//
              inspected = inspect(get_in(restored, [:meta, :count]))
              matched =
                for r <- restored.records, r.tag =~ ~r/^item-(1[0-9]|20)$/ do
                  r.score
                end

              sum = Enum.reduce(matched, 0, fn x, acc -> x + acc end)
              equal_flag = if restored == doc, do: "eq", else: "neq"

              "v=" <> :erlang.integer_to_binary(ver) <>
                "|crc=" <> :erlang.integer_to_binary(crc) <>
                "|md5=" <> to_hex(digest) <>
                "|cnt=" <> inspected <>
                "|sum=" <> :erlang.integer_to_binary(sum) <>
                "|" <> equal_flag
            end
          end
          """,
          beam_js_block: ~S"""
          defp hex_byte(b) do
            hi = div(b, 16)
            lo = rem(b, 16)
            <<hex_digit(hi), hex_digit(lo)>>
          end
          defp hex_digit(d) when d < 10, do: ?0 + d
          defp hex_digit(d), do: ?a + (d - 10)
          defp to_hex(<<>>), do: ""
          defp to_hex(<<b, rest::binary>>), do: hex_byte(b) <> to_hex(rest)

          def run do
            records =
              for i <- 1..20, rem(i, 2) == 0 do
                %{id: i, tag: "item-#{i}", score: i * 10}
              end

            doc = %{
              version: 29,
              service: "yaarticle-edge",
              records: records,
              meta: %{active: true, count: length(records)}
            }

            doc = update_in(doc, [:meta, :count], &(&1 + 100))
            doc = put_in(doc, [:meta, :checked], true)
            ver = get_in(doc, [:version])

            etf = :erlang.term_to_binary(doc, [:deterministic])
            crc = :erlang.crc32(etf)
            digest = :erlang.md5(etf)
            restored = :erlang.binary_to_term(etf)

            inspected = inspect(get_in(restored, [:meta, :count]))
            matched =
              for r <- restored.records, r.tag =~ ~r/^item-(1[0-9]|20)$/ do
                r.score
              end

            sum = Enum.reduce(matched, 0, fn x, acc -> x + acc end)
            equal_flag = if restored == doc, do: "eq", else: "neq"

            "v=" <> :erlang.integer_to_binary(ver) <>
              "|crc=" <> :erlang.integer_to_binary(crc) <>
              "|md5=" <> to_hex(digest) <>
              "|cnt=" <> inspected <>
              "|sum=" <> :erlang.integer_to_binary(sum) <>
              "|" <> equal_flag
          end
          """
        }
      ]

      IO.puts("Compiling & benchmarking native OTP 29 BEAM baselines...")
      built_workloads = Enum.map(workload_specs, &build_workload(&1, tmp_dir))

      IO.puts("Compiling YaArticle production BeamJS islands & BeamJS.Eval samples...")
      {island_metas, island_entries, eval_timings} = build_islands(tmp_dir)

      manifest = %{
        repoRoot: @repo_root,
        runtimeDistUrl: runtime_dist_url(),
        workloads: Enum.map(built_workloads, & &1.manifest_entry),
        islands: island_entries
      }

      manifest_path = Path.join(tmp_dir, "manifest.json")
      File.write!(manifest_path, manifest |> :json.encode() |> IO.iodata_to_binary())

      IO.puts("Running @beam-vm/bundler + @beam-vm/runtime benchmarks on Node V8 (--expose-gc)...")
      {stdout, status} =
        System.cmd("node", ["--expose-gc", @runner_mjs, manifest_path], stderr_to_stdout: true)

      if status != 0 do
        IO.puts("Node benchmark runner failed (exit #{status}):\n#{stdout}")
        System.halt(1)
      end

      js_report = :json.decode(stdout)

      print_report(built_workloads, island_metas, eval_timings, js_report)
    after
      File.rm_rf!(tmp_dir)
    end
  end

  defp kb(bytes), do: Float.round(bytes / 1024, 2)

  defp print_report(built_workloads, island_metas, eval_timings, js_report) do
    js_by_id = Map.new(js_report["workloads"], &{&1["id"], &1})
    isl_by_id = Map.new(js_report["islands"], &{&1["id"], &1})

    IO.puts("\n======================================================================")
    IO.puts("  BeamJS + @beam-vm/runtime Real-World Project Benchmark Suite")
    IO.puts("  Elixir #{System.version()} / OTP #{:erlang.system_info(:otp_release)} vs Node #{js_report["nodeVersion"]}")
    IO.puts("======================================================================\n")

    IO.puts("## 1. Build & Bundle Size Table (Real Projects & Workloads)")
    IO.puts("| Project / Workload | .beam Input (KB) | AOT (ms) | esbuild (ms) | Unmin JS (KB) | Min JS (KB) | **Gzip JS (KB)** | Kept Fns / Total (DCE) | BIFs Kept |")
    IO.puts("|---|---:|---:|---:|---:|---:|---:|---:|---:|")

    for %{meta: m} <- built_workloads do
      j = js_by_id[m.id]
      dce_pct = if m.total_fns > 0, do: Float.round((1 - m.kept_fns / m.total_fns) * 100, 1), else: 0.0
      IO.puts(
        "| #{m.name} | #{kb(m.beam_bytes)} | #{m.aot_ms} | #{j["esbuildMinMs"]} | #{kb(j["unminBytes"])} | #{kb(j["minBytes"])} | **#{kb(j["gzipBytes"])}** | #{m.kept_fns}/#{m.total_fns} (-#{dce_pct}%) | #{m.bifs} |"
      )
    end

    IO.puts("\n## 2. Runtime Performance Table (@beam-vm/runtime on Node V8 vs Native OTP 29 BEAM)")
    IO.puts("| Project / Workload | Warmup + N (V8 / BEAM) | V8 ops/sec | V8 mean (µs) | BEAM ops/sec | BEAM mean (µs) | Ratio (BEAM/V8) | Output Parity | V8 Heap Delta (gross / retained) |")
    IO.puts("|---|---:|---:|---:|---:|---:|---:|---|---:|")

    for %{meta: m} <- built_workloads do
      j = js_by_id[m.id]
      b = m.beam_bench

      if j["ok"] and b != nil do
        ratio = Float.round(j["meanUs"] / max(b.mean_us, 0.01), 1)
        parity_str = if j["parity"], do: "100% exact match", else: "MISMATCH: #{inspect(j["sampleMismatch"])}"
        IO.puts(
          "| #{m.name} | #{j["warmup"]}+#{j["iterations"]} / #{m.beam_warmup}+#{m.beam_iterations} | #{j["opsPerSec"]} | #{j["meanUs"]} | #{b.ops_per_sec} | #{b.mean_us} | #{ratio}x | #{parity_str} | #{j["grossHeapDeltaKB"]} KB / #{j["retainedHeapDeltaKB"]} KB |"
        )
      else
        IO.puts("| #{m.name} | - | ERR | - | - | - | - | #{j["error"]} | - |")
      end
    end

    IO.puts("\n## 3. YaArticle Production BeamJS Islands (Standalone vs Shared Runtime)")
    if sr = js_report["sharedRuntimeStats"] do
      IO.puts("Shared production runtime (`#{sr["path"]}`): **#{kb(sr["minBytes"])} KB** minified / **#{kb(sr["gzipBytes"])} KB** gzipped.\n")
    end

    IO.puts("| Island | AOT (ms) | Kept Fns / BIFs | Standalone Min / **Gzip** (KB) | Shared Min / **Gzip** (KB) | Hydrate (µs) | Event ops/sec | Event mean (µs) | Verified |")
    IO.puts("|---|---:|---:|---:|---:|---:|---:|---:|---|")

    for m <- island_metas do
      j = isl_by_id[m.id]
      st = j["standalone"]
      sh = j["shared"]
      bn = j["bench"]

      IO.puts(
        "| #{m.name} | #{m.aot_ms} | #{m.kept_fns} / #{m.bifs} | #{kb(st["minBytes"])} / **#{kb(st["gzipBytes"])}** | #{kb(sh["minBytes"])} / **#{kb(sh["gzipBytes"])}** | #{bn["hydrateUs"]} | #{bn["eventOpsPerSec"]} | #{bn["eventMeanUs"]} | #{if bn["ok"], do: "100% pass", else: "FAIL"} |"
      )
    end

    IO.puts("\n## 4. BeamJS.Eval.compile_string/2 Remote REPL Compile Latency")
    IO.puts("| Sample | Expression | Mean Compile (ms) | AST JSON (KB) |")
    IO.puts("|---|---|---:|---:|")

    for e <- eval_timings do
      IO.puts("| #{e.label} | `#{e.code}` | #{e.mean_ms} | #{kb(e.ast_bytes)} |")
    end
  end
end

BeamJS.RealWorldBench.run()
