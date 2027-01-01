defmodule Article.Cells do
  @moduledoc """
  Bidirectional parser & serializer between standard Markdown + HEEx text and
  Livebook-style interactive Editor Cells (`markdown`, `code`, `component`).
  """

  @type cell :: %{
          id: String.t(),
          type: String.t(),
          content: String.t(),
          lang: String.t(),
          component: String.t(),
          attrs: map(),
          editing: boolean()
        }

  @doc """
  Parses a Markdown + HEEx document string into a list of editable cells.
  """
  def parse(body) when is_binary(body) do
    body
    |> String.replace("\r\n", "\n")
    |> split_blocks()
    |> Enum.with_index(1)
    |> Enum.map(fn {block, idx} -> Map.put(block, :id, "cell-#{idx}-#{:erlang.phash2(block)}") end)
    |> case do
      [] -> [new_cell("markdown", "", true)]
      cells -> cells
    end
  end

  @doc """
  Serializes a list of cells cleanly back to standard Markdown + HEEx.
  """
  def serialize(cells) when is_list(cells) do
    cells
    |> Enum.map(&serialize_cell/1)
    |> Enum.reject(&(&1 == ""))
    |> Enum.join("\n\n")
  end

  def new_cell(type, content \\ "", editing \\ true)

  def new_cell("markdown", content, editing) do
    %{
      id: "cell-#{System.unique_integer([:positive])}",
      type: "markdown",
      content: content,
      lang: "",
      component: "",
      attrs: %{},
      editing: editing
    }
  end

  def new_cell("code", content, editing) do
    %{
      id: "cell-#{System.unique_integer([:positive])}",
      type: "code",
      content: content,
      lang: "elixir",
      component: "",
      attrs: %{},
      editing: editing
    }
  end

  def new_cell("component", comp_name, editing) do
    defaults =
      case comp_name do
        "callout" -> %{"type" => "tip", "title" => "提示"}
        "like_button" -> %{"slug" => "my-post"}
        "elixir_repl" -> %{"initial_code" => "1 + 2"}
        _ -> %{}
      end

    %{
      id: "cell-#{System.unique_integer([:positive])}",
      type: "component",
      content: if(comp_name == "callout", do: "在这里写提示内容...", else: ""),
      lang: "",
      component: comp_name,
      attrs: defaults,
      editing: editing
    }
  end

  defp serialize_cell(%{type: "markdown", content: c}), do: String.trim(c)

  defp serialize_cell(%{type: "code", lang: lang, content: c}) do
    "```#{lang || "elixir"}\n#{String.trim_trailing(c)}\n```"
  end

  defp serialize_cell(%{type: "component", component: "callout", attrs: attrs, content: c}) do
    type = Map.get(attrs, "type", "info")
    title = Map.get(attrs, "title", "")
    title_attr = if title != "", do: ~s( title="#{escape_attr(title)}"), else: ""
    ~s(<.callout type="#{escape_attr(type)}"#{title_attr}>\n#{String.trim(c)}\n</.callout>)
  end

  defp serialize_cell(%{type: "component", component: "like_button", attrs: attrs}) do
    slug = Map.get(attrs, "slug", "")
    ~s(<.like_button slug="#{escape_attr(slug)}" />)
  end

  defp serialize_cell(%{type: "component", component: "elixir_repl", attrs: attrs}) do
    code = Map.get(attrs, "initial_code", "")
    ~s(<.elixir_repl initial_code="#{escape_attr(code)}" />)
  end

  defp serialize_cell(%{type: "component", content: c}), do: String.trim(c)

  defp escape_attr(str) do
    str
    |> to_string()
    |> String.replace("\"", "&quot;")
    |> String.replace("\n", "\\n")
  end

  defp split_blocks(text) do
    lines = String.split(text, "\n")
    do_split(lines, [], [])
  end

  defp do_split([], md_acc, cells) do
    cells = flush_md(md_acc, cells)
    Enum.reverse(cells)
  end

  # Fenced code block
  defp do_split(["```" <> lang | rest], md_acc, cells) do
    cells = flush_md(md_acc, cells)
    {code_lines, remaining} = take_until_fence(rest, [])

    cell = %{
      type: "code",
      content: Enum.join(code_lines, "\n"),
      lang: String.trim(lang) |> then(&if(&1 == "", do: "elixir", else: &1)),
      component: "",
      attrs: %{},
      editing: false
    }

    do_split(remaining, [], [cell | cells])
  end

  # Self-closing HEEx component tag on its own line
  defp do_split([line | rest], md_acc, cells) do
    trimmed = String.trim(line)

    cond do
      Regex.match?(~r/^<\.(like_button|elixir_repl)\b[^>]*\/>$/, trimmed) ->
        cells = flush_md(md_acc, cells)
        [_, comp] = Regex.run(~r/^<\.(like_button|elixir_repl)\b/, trimmed)
        attrs = parse_attrs(trimmed)

        cell = %{
          type: "component",
          component: comp,
          attrs: attrs,
          content: "",
          lang: "",
          editing: false
        }

        do_split(rest, [], [cell | cells])

      Regex.match?(~r/^<\.callout\b[^>]*>$/, trimmed) ->
        cells = flush_md(md_acc, cells)
        attrs = parse_attrs(trimmed)
        {inner_lines, remaining} = take_until_tag_close(rest, "</.callout>", [])

        cell = %{
          type: "component",
          component: "callout",
          attrs: attrs,
          content: Enum.join(inner_lines, "\n") |> String.trim(),
          lang: "",
          editing: false
        }

        do_split(remaining, [], [cell | cells])

      true ->
        do_split(rest, [line | md_acc], cells)
    end
  end

  defp take_until_fence([], acc), do: {Enum.reverse(acc), []}
  defp take_until_fence(["```" <> _ | rest], acc), do: {Enum.reverse(acc), rest}
  defp take_until_fence([line | rest], acc), do: take_until_fence(rest, [line | acc])

  defp take_until_tag_close([], _closing, acc), do: {Enum.reverse(acc), []}

  defp take_until_tag_close([line | rest], closing, acc) do
    if String.trim(line) == closing do
      {Enum.reverse(acc), rest}
    else
      take_until_tag_close(rest, closing, [line | acc])
    end
  end

  defp flush_md([], cells), do: cells

  defp flush_md(lines, cells) do
    text = lines |> Enum.reverse() |> Enum.join("\n") |> String.trim()

    if text == "" do
      cells
    else
      cell = %{
        type: "markdown",
        content: text,
        lang: "",
        component: "",
        attrs: %{},
        editing: false
      }

      [cell | cells]
    end
  end

  defp parse_attrs(tag_str) do
    ~r/(\w+)="([^"]*)"/
    |> Regex.scan(tag_str)
    |> Enum.into(%{}, fn [_, k, v] ->
      {k, String.replace(v, "\\n", "\n") |> String.replace("&quot;", "\"")}
    end)
  end
end
