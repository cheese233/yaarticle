defmodule BeamJS.Kernel.Sigils do
  @moduledoc """
  Compile-time expansion helpers for all 12 Elixir 1.19 `Kernel` sigils:
  `~c`, `~C`, `~s`, `~S`, `~w`, `~W`, `~r`, `~R`, `~D`, `~T`, `~N`, `~U`.
  """

  def expand_string({:<<>>, _, [bin]}, _modifiers, unescape?) when is_binary(bin) do
    if unescape?, do: Macro.unescape_string(bin), else: bin
  end

  def expand_string({:<<>>, meta, pieces}, _modifiers, unescape?) when is_list(pieces) do
    processed =
      Enum.map(pieces, fn
        bin when is_binary(bin) ->
          if unescape?, do: Macro.unescape_string(bin), else: bin

        other ->
          other
      end)

    {:<<>>, meta, processed}
  end

  def expand_charlist({:<<>>, _, [bin]}, _modifiers, unescape?) when is_binary(bin) do
    str = if unescape?, do: Macro.unescape_string(bin), else: bin
    String.to_charlist(str)
  end

  def expand_charlist({:<<>>, meta, pieces}, modifiers, unescape?) when is_list(pieces) do
    str_ast = expand_string({:<<>>, meta, pieces}, modifiers, unescape?)

    quote do
      :beam_js_kernel_convert.to_charlist(unquote(str_ast))
    end
  end

  def expand_words({:<<>>, _, [bin]}, modifiers, unescape?) when is_binary(bin) do
    str = if unescape?, do: Macro.unescape_string(bin), else: bin
    words = String.split(str)

    case modifiers do
      [] -> words
      ~c"s" -> words
      ~c"a" -> Enum.map(words, &String.to_atom/1)
      ~c"c" -> Enum.map(words, &String.to_charlist/1)
      other -> raise ArgumentError, "modifier must be one of: s, a, c, got: #{inspect(other)}"
    end
  end

  def expand_words({:<<>>, meta, pieces}, modifiers, unescape?) when is_list(pieces) do
    str_ast = expand_string({:<<>>, meta, pieces}, modifiers, unescape?)

    case modifiers do
      mod when mod in [[], ~c"s"] ->
        quote do
          :binary.split(:string.trim(unquote(str_ast)), " ", [:global])
        end

      ~c"a" ->
        quote do
          :lists.map(
            fn w -> :erlang.binary_to_atom(w, :utf8) end,
            :binary.split(:string.trim(unquote(str_ast)), " ", [:global])
          )
        end

      ~c"c" ->
        quote do
          :lists.map(
            fn w -> :beam_js_kernel_convert.to_charlist(w) end,
            :binary.split(:string.trim(unquote(str_ast)), " ", [:global])
          )
        end

      other ->
        raise ArgumentError, "modifier must be one of: s, a, c, got: #{inspect(other)}"
    end
  end

  def expand_regex({:<<>>, _, [bin]}, modifiers, unescape?) when is_binary(bin) do
    src = if unescape?, do: Macro.unescape_string(bin), else: bin
    opts_bin = List.to_string(modifiers)

    quote do
      :beam_js_kernel_regex.compile(unquote(src), unquote(opts_bin))
    end
  end

  def expand_regex({:<<>>, meta, pieces}, modifiers, unescape?) when is_list(pieces) do
    src_ast = expand_string({:<<>>, meta, pieces}, modifiers, unescape?)
    opts_bin = List.to_string(modifiers)

    quote do
      :beam_js_kernel_regex.compile(unquote(src_ast), unquote(opts_bin))
    end
  end

  def expand_date({:<<>>, _, [bin]}, []) when is_binary(bin) do
    Date.from_iso8601!(bin) |> Macro.escape()
  end

  def expand_time({:<<>>, _, [bin]}, []) when is_binary(bin) do
    Time.from_iso8601!(bin) |> Macro.escape()
  end

  def expand_naive_datetime({:<<>>, _, [bin]}, []) when is_binary(bin) do
    NaiveDateTime.from_iso8601!(bin) |> Macro.escape()
  end

  def expand_utc_datetime({:<<>>, _, [bin]}, []) when is_binary(bin) do
    {:ok, dt, 0} = DateTime.from_iso8601(bin)
    Macro.escape(dt)
  end
end
