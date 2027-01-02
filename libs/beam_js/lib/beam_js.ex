defmodule BeamJS do
  @moduledoc """
  Pure Elixir entry point for compiling a `do ... end` block (using our isolated
  `BeamJS.Kernel` subset) into a standard ESTree JS AST (`Program` map or JSON)
  targeting `@beam-vm/runtime`, ready to be built by esbuild / Rollup / Vite.

  Browser/JS FFI modules (`BeamJS.JS`, `BeamJS.DOM`) are NOT auto-imported or
  auto-bundled; pass `extra_modules: [BeamJS.JS, BeamJS.DOM]` and alias them
  explicitly when needed.
  """

  @default_modules [BeamJS.Kernel]

  @doc """
  Compiles the given `do ... end` block in an isolated scope (host `Kernel` excluded,
  only `BeamJS.Kernel` imported) into an ESTree `Program` AST map.

  Options:
    * `:module` - module name to compile into (default: `BeamJS.App`)
    * `:entry` - `{fun_atom, arity}` entry point for exported `start/2` (default: `{:main, 0}`)
    * `:runtime_import` - import specifier for runtime (default: `"@beam-vm/runtime"`)
    * `:extra_modules` - additional Elixir modules to AOT-compile alongside the block (default: `[]`)
    * `:format` - `:ast` (default, returns ESTree map) or `:json` (returns ESTree JSON string)
  """
  defmacro compile(opts \\ [], do: block) do
    escaped_block = Macro.escape(block)

    quote do
      BeamJS.compile_quoted(unquote(escaped_block), unquote(opts))
    end
  end

  @doc """
  Pure Elixir function that compiles a quoted `do ... end` AST into an ESTree
  `Program` AST map (or JSON string when `format: :json`).
  """
  def compile_quoted(block_ast, opts \\ []) do
    mod_name = Keyword.get(opts, :module, BeamJS.App)
    {entry_fun, entry_arity} = Keyword.get(opts, :entry, {:main, 0})
    runtime_import = Keyword.get(opts, :runtime_import, "@beam-vm/runtime")
    extra_modules = Keyword.get(opts, :extra_modules, [])
    tree_shake = Keyword.get(opts, :tree_shake, true)
    format = Keyword.get(opts, :format, :ast)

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

    prev_ignore = Code.get_compiler_option(:ignore_module_conflict)
    Code.put_compiler_option(:ignore_module_conflict, true)

    compiled_user =
      try do
        Code.compile_quoted(module_ast)
      after
        Code.put_compiler_option(:ignore_module_conflict, prev_ignore)
      end

    included_beams =
      (@default_modules ++ extra_modules)
      |> Enum.map(fn
        {mod, bin} when is_atom(mod) and is_binary(bin) ->
          {mod, bin}

        mod when is_atom(mod) ->
          case :code.get_object_code(mod) do
            {^mod, bin, _file} -> {mod, bin}
            :error -> raise "Could not load .beam object code for #{inspect(mod)}"
          end
      end)
      |> Enum.uniq_by(&elem(&1, 0))

    ast =
      BeamJS.AOT.compile_modules(
        included_beams ++ compiled_user,
        runtime_import: runtime_import,
        entry: {mod_name, entry_fun, entry_arity},
        tree_shake: tree_shake
      )

    case format do
      :ast -> ast
      :json -> to_json(ast)
    end
  end

  @doc """
  Serializes an ESTree AST map to a JSON string using OTP's built-in `:json` module.
  """
  def to_json(ast) do
    ast
    |> :json.encode()
    |> IO.iodata_to_binary()
  end
end
