defmodule Article.Markdown do
  @moduledoc """
  AST-safe Markdown + HEEx component renderer.

  Parses Markdown with `EarmarkParser.as_ast/2`, walks the AST while **skipping**
  `pre`/`code` nodes (applying `Makeup` syntax highlighting to Elixir blocks),
  extracts heading TOC items, and expands allowlisted HEEx component tags
  (`<.callout>`, `<.like_button>`, `<.elixir_repl>`) into full SSR HTML +
  `<.beam_island>` mount points.
  """

  import Phoenix.Component, only: [sigil_H: 2]

  alias Article.Cache
  alias ArticleWeb.Components.{Callout, ElixirRepl, LikeButton}

  def render_post(%{id: slug, rev: rev, body: body}) do
    Cache.fetch({:rendered, slug, rev}, fn ->
      render(body)
    end)
  end

  def render(markdown) when is_binary(markdown) do
    # Split into structured blocks (code fences, component tags, and markdown prose)
    # so fenced code blocks are NEVER scanned for component tags!
    cells = Article.Cells.parse(markdown)

    {html_parts, toc_rev} =
      Enum.reduce(cells, {[], []}, fn cell, {html_acc, toc_acc} ->
        case cell.type do
          "code" ->
            {[render_code_cell(cell.lang, cell.content) | html_acc], toc_acc}

          "component" ->
            {[render_component_cell(cell) | html_acc], toc_acc}

          "markdown" ->
            {md_html, md_toc} = render_markdown_prose(cell.content)
            {[md_html | html_acc], Enum.reverse(md_toc) ++ toc_acc}
        end
      end)

    word_count =
      markdown
      |> String.replace(~r/[`#*>\[\]()_~-]/, " ")
      |> String.split(~r/\s+/, trim: true)
      |> length()

    reading_time = max(1, ceil(word_count / 220))

    %{
      html: html_parts |> Enum.reverse() |> Enum.join("\n"),
      toc: Enum.reverse(toc_rev),
      reading_time: reading_time
    }
  end

  defp render_markdown_prose(text) do
    case EarmarkParser.as_ast(text, code_class_prefix: "language-") do
      {:ok, ast, _warnings} ->
        {transformed, toc_rev} = walk_ast(ast, [])
        {ast_to_html(transformed), Enum.reverse(toc_rev)}

      {:error, ast, _errors} ->
        {ast_to_html(ast), []}
    end
  end

  @void_tags ~w(br hr img input meta link)

  defp ast_to_html(nodes) when is_list(nodes) do
    Enum.map_join(nodes, "", &ast_to_html/1)
  end

  defp ast_to_html(str) when is_binary(str) do
    Phoenix.HTML.html_escape(str) |> Phoenix.HTML.safe_to_string()
  end

  defp ast_to_html({:comment, _, lines, _}) do
    "<!--#{Enum.join(lines, "\n")}-->"
  end

  defp ast_to_html({tag, attrs, children, _meta}) do
    attr_str =
      attrs
      |> Enum.map(fn {k, v} ->
        escaped = Phoenix.HTML.html_escape(to_string(v)) |> Phoenix.HTML.safe_to_string()
        ~s( #{k}="#{escaped}")
      end)
      |> Enum.join("")

    if tag in @void_tags do
      "<#{tag}#{attr_str} />"
    else
      "<#{tag}#{attr_str}>#{ast_to_html(children)}</#{tag}>"
    end
  end

  defp ast_to_html(_), do: ""

  defp walk_ast(nodes, toc) when is_list(nodes) do
    Enum.map_reduce(nodes, toc, &walk_node/2)
  end

  defp walk_node({tag, attrs, children, meta}, toc) when tag in ["h2", "h3"] do
    plain = extract_plain_text(children)
    anchor = Article.Post.slugify(plain)
    item = %{level: if(tag == "h2", do: 2, else: 3), id: anchor, text: plain}
    new_attrs = [{"id", anchor} | List.keydelete(attrs, "id", 0)]
    {{tag, new_attrs, children, meta}, [item | toc]}
  end

  defp walk_node({tag, attrs, children, meta}, toc) when is_list(children) do
    {new_children, new_toc} = walk_ast(children, toc)
    {{tag, attrs, new_children, meta}, new_toc}
  end

  defp walk_node(other, toc), do: {other, toc}

  defp extract_plain_text(children) when is_list(children) do
    Enum.map_join(children, "", &extract_plain_text/1)
  end

  defp extract_plain_text(str) when is_binary(str), do: str
  defp extract_plain_text({_tag, _attrs, children, _meta}), do: extract_plain_text(children)
  defp extract_plain_text(_), do: ""

  defp render_code_cell(lang, code) do
    highlighted =
      if String.downcase(lang) in ["elixir", "ex", "exs"] do
        Makeup.highlight_inner_html(code, lexer: Makeup.Lexers.ElixirLexer)
      else
        Phoenix.HTML.html_escape(code) |> Phoenix.HTML.safe_to_string()
      end

    ~s(<pre class="mat-well overflow-x-auto rounded-xl p-4 text-sm font-mono"><code class="language-#{lang}">#{highlighted}</code></pre>)
  end

  defp render_component_cell(%{component: "callout", attrs: attrs, content: content}) do
    {inner_html, _} = render_markdown_prose(content)

    assigns = %{
      type: Map.get(attrs, "type", "info"),
      title: Map.get(attrs, "title"),
      inner_html: inner_html
    }

    render_heex_to_string(
      ~H"""
      <Callout.callout type={@type} title={@title}>
        <%= Phoenix.HTML.raw(@inner_html) %>
      </Callout.callout>
      """,
      assigns
    )
  end

  defp render_component_cell(%{component: "like_button", attrs: attrs}) do
    assigns = %{slug: Map.get(attrs, "slug", "")}

    render_heex_to_string(
      ~H"""
      <LikeButton.like_button slug={@slug} />
      """,
      assigns
    )
  end

  defp render_component_cell(%{component: "elixir_repl", attrs: attrs}) do
    assigns = %{initial_code: Map.get(attrs, "initial_code", "1 + 2")}

    render_heex_to_string(
      ~H"""
      <ElixirRepl.elixir_repl initial_code={@initial_code} />
      """,
      assigns
    )
  end

  defp render_component_cell(%{content: content}), do: content

  defp render_heex_to_string(rendered, _assigns) do
    rendered
    |> Phoenix.HTML.Safe.to_iodata()
    |> IO.iodata_to_binary()
  end
end
