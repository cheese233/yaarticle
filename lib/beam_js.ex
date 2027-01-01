defmodule BeamJS do
  @moduledoc """
  Pure Elixir entry point for compiling a `do ... end` block (using our isolated
  `BeamJS.Kernel` subset) into a standalone ES module targeting `@beam-js/runtime`.

  Browser/JS FFI modules (`BeamJS.JS`, `BeamJS.DOM`) are NOT auto-imported or
  auto-bundled; pass `extra_modules: [BeamJS.JS, BeamJS.DOM]` and alias them
  explicitly when needed.
  """

  @default_modules [BeamJS.Kernel]

  @doc """
  Compiles the given `do ... end` block in an isolated scope (host `Kernel` excluded,
  only `BeamJS.Kernel` imported) directly into an ES module string with
  `import * as B from "@beam-js/runtime"`.

  Options:
    * `:module` - module name to compile into (default: `BeamJS.App`)
    * `:entry` - `{fun_atom, arity}` entry point for exported `start/2` (default: `{:main, 0}`)
    * `:runtime_import` - import specifier for runtime (default: `"@beam-js/runtime"`)
    * `:extra_modules` - additional Elixir modules to AOT-compile alongside the block (default: `[]`)
  """
  defmacro compile(opts \\ [], do: block) do
    escaped_block = Macro.escape(block)

    quote do
      BeamJS.compile_quoted(unquote(escaped_block), unquote(opts))
    end
  end

  @doc """
  Pure Elixir function that compiles a quoted `do ... end` AST into an ES module JS string.
  """
  def compile_quoted(block_ast, opts \\ []) do
    mod_name = Keyword.get(opts, :module, BeamJS.App)
    {entry_fun, entry_arity} = Keyword.get(opts, :entry, {:main, 0})
    runtime_import = Keyword.get(opts, :runtime_import, "@beam-js/runtime")
    extra_modules = Keyword.get(opts, :extra_modules, [])

    module_ast =
      quote do
        defmodule unquote(mod_name) do
          import Kernel, only: []
          import BeamJS.Kernel

          unquote(block_ast)
        end
      end

    # Compile in memory without polluting disk; capture {module, beam_binary}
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
      |> Enum.uniq()
      |> Enum.map(fn mod ->
        case :code.get_object_code(mod) do
          {^mod, bin, _file} -> {mod, bin}
          :error -> raise "Could not load .beam object code for #{inspect(mod)}"
        end
      end)

    BeamJS.AOT.compile_modules(
      included_beams ++ compiled_user,
      runtime_import: runtime_import,
      entry: {mod_name, entry_fun, entry_arity}
    )
  end
end
