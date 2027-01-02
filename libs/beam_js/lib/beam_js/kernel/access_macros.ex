defmodule BeamJS.Kernel.AccessMacros do
  @moduledoc """
  Compile-time path decomposition for Elixir's `get_in/1`, `put_in/2`,
  `update_in/2`, `pop_in/1`, and `get_and_update_in/2` macros.
  Expands nested `data.a.b` and `data[:a][:b]` paths into calls to the
  modular `:beam_js_kernel_access` runtime primitive.
  """

  def expand_get_in(path_ast) do
    {root, keys} = extract_path(path_ast)

    quote do
      :beam_js_kernel_access.get_in(unquote(root), unquote(keys))
    end
  end

  def expand_put_in(path_ast, value_ast) do
    {root, keys} = extract_path(path_ast)

    quote do
      :beam_js_kernel_access.put_in(unquote(root), unquote(keys), unquote(value_ast))
    end
  end

  def expand_update_in(path_ast, fun_ast) do
    {root, keys} = extract_path(path_ast)

    quote do
      :beam_js_kernel_access.update_in(unquote(root), unquote(keys), unquote(fun_ast))
    end
  end

  def expand_pop_in(path_ast) do
    {root, keys} = extract_path(path_ast)

    quote do
      :beam_js_kernel_access.pop_in(unquote(root), unquote(keys))
    end
  end

  def expand_get_and_update_in(path_ast, fun_ast) do
    {root, keys} = extract_path(path_ast)

    quote do
      :beam_js_kernel_access.get_and_update_in(unquote(root), unquote(keys), unquote(fun_ast))
    end
  end

  defp extract_path(ast) do
    {root, rev_keys} = unwrap_path(ast, [])

    if rev_keys == [] do
      raise ArgumentError, "expected at least one key in Access path, got: #{Macro.to_string(ast)}"
    end

    {root, Enum.reverse(rev_keys)}
  end

  defp unwrap_path({{:., _, [Access, :get]}, _, [left, key]}, acc) do
    unwrap_path(left, [key | acc])
  end

  defp unwrap_path({{:., _, [left, field]}, _, []}, acc) when is_atom(field) do
    unwrap_path(left, [field | acc])
  end

  defp unwrap_path(root, acc), do: {root, acc}
end
