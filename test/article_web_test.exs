defmodule ArticleWebTest do
  use ExUnit.Case
  import Phoenix.ConnTest
  import Phoenix.ChannelTest
  import Phoenix.LiveViewTest, except: [assert_reply: 3]

  alias Article.{Cells, Markdown, Post, Store}

  @endpoint ArticleWeb.Endpoint

  setup do
    Article.Store.Memory.reset!()
    Article.Cache.revalidate_all()
    :ok
  end

  test "Article.Store.Memory supports CRUD, _rev conflict detection, likes, and attachments" do
    post = %Post{id: "unit-post", title: "Unit Post", summary: "s", body: "hi", tags: ["test"], status: "published"}
    {:ok, saved} = Store.save_post(post)
    assert saved.rev != nil

    # Optimistic _rev conflict check
    assert {:error, :conflict} = Store.save_post(%{saved | rev: "99-wrong", title: "Bad"})

    # Increment likes
    assert {:ok, 1} = Store.increment_likes("unit-post")

    # Attachments
    {:ok, url} = Store.put_attachment("unit-post", "pic.png", "image/png", <<1, 2, 3>>)
    assert url == "/media/unit-post/pic.png"
    assert {:ok, "image/png", <<1, 2, 3>>} = Store.get_attachment("unit-post", "pic.png")

    # Delete
    assert :ok = Store.delete_post("unit-post")
    assert {:error, :not_found} = Store.get_post("unit-post")
  end

  test "Article.Cells round-trips Markdown, Code, and HEEx Component cells cleanly" do
    src = """
    ## Intro

    Hello **world**

    <.callout type="tip" title="Note">
    Inside callout
    </.callout>

    ```elixir
    def add(a, b), do: a + b
    ```

    <.like_button slug="demo" />
    """

    cells = Cells.parse(src)
    assert Enum.map(cells, & &1.type) == ["markdown", "component", "code", "component"]
    rebuilt = Cells.serialize(cells)
    assert rebuilt =~ "<.callout type=\"tip\" title=\"Note\">"
    assert rebuilt =~ "<.like_button slug=\"demo\" />"
    assert rebuilt =~ "```elixir"
  end

  test "Article.Markdown expands allowlisted HEEx components while skipping fenced code blocks" do
    md = """
    ## Section One

    <.callout type="tip" title="Real Callout">
    Expanded!
    </.callout>

    ```elixir
    # <.callout type="tip" title="Fake">Should stay code</.callout>
    IO.puts("ok")
    ```

    <.like_button slug="hello-beamjs-phoenix" />
    """

    %{html: html, toc: toc, reading_time: rt} = Markdown.render(md)
    assert rt >= 1
    assert [%{level: 2, id: "section-one", text: "Section One"}] = toc
    assert html =~ "Real Callout"
    assert html =~ ~s(phx-hook="BeamJSIsland")
    # The callout inside the fenced code block must NOT be rendered as an <aside>
    refute html =~ "Should stay code</aside>"
  end

  test "BlogLive.Index & BlogLive.Show render articles, search, filter, and SEO metadata" do
    {:ok, view, html} = live(build_conn(), "/")
    assert html =~ "YaArticle 个人博客"
    assert html =~ "用纯 Elixir + BeamJS 打造全栈博客与交互式文章"

    # Filter by tag
    html_filtered = view |> element("button", "#design") |> render_click()
    assert html_filtered =~ "Tokamak 材质"
    refute html_filtered =~ "用纯 Elixir + BeamJS 打造全栈博客与交互式文章"

    # Visit article detail page
    {:ok, _show_view, show_html} = live(build_conn(), "/posts/hello-beamjs-phoenix")
    assert show_html =~ "application/ld+json"
    assert show_html =~ "BlogPosting"
    assert show_html =~ ~s(phx-hook="BeamJSIsland")
    assert show_html =~ ~s(beam-click="like")
    assert show_html =~ ~s(beam-click="run")
  end

  test "Admin CMS requires auth and supports Livebook-style WYSIWYG cell editing & publishing" do
    # Unauthenticated /admin redirects to /admin/login
    conn = get(build_conn(), "/admin")
    assert redirected_to(conn) == "/admin/login"

    # Login via POST /admin/login
    conn = post(build_conn(), "/admin/login", %{"password" => "admin"})
    assert redirected_to(conn) == "/admin"

    # Mount AdminLive.Index
    {:ok, _admin_view, admin_html} = live(conn, "/admin")
    assert admin_html =~ "文章管理"

    # Mount AdminLive.Editor, add a cell, and publish a new post
    {:ok, editor_view, _html} = live(conn, "/admin/posts/new")

    editor_view
    |> element("form[phx-change='update_meta']")
    |> render_change(%{"title" => "My Livebook Post", "slug" => "my-livebook-post", "summary" => "Sum", "tags" => "elixir"})

    editor_view
    |> element("button", "+ Callout")
    |> render_click()

    editor_view
    |> element("button", "发布文章")
    |> render_click()

    assert {:ok, saved} = Store.get_post("my-livebook-post")
    assert saved.status == "published"
    assert saved.body =~ "<.callout"
  end

  test "RSS, Sitemap, Robots, and 404 endpoints work cleanly" do
    rss = get(build_conn(), "/rss.xml")
    assert rss.status == 200
    assert rss.resp_body =~ "<rss version=\"2.0\">"

    sitemap = get(build_conn(), "/sitemap.xml")
    assert sitemap.status == 200
    assert sitemap.resp_body =~ "<urlset"

    robots = get(build_conn(), "/robots.txt")
    assert robots.status == 200
    assert robots.resp_body =~ "Sitemap:"

    not_found = get(build_conn(), "/favicon.ico")
    assert not_found.status == 404
  end

  test "ArticleWeb.Endpoint serves BeamJS.Phoenix.Channel for remote Code.eval_string" do
    {:ok, _, socket} =
      socket(BeamJS.Phoenix.Socket, nil, %{})
      |> subscribe_and_join(BeamJS.Phoenix.Channel, "beam_js:eval")

    ref =
      push(socket, "eval", %{
        "code" => "x = 21\nx * 2",
        "vars" => [],
        "aliases" => ["BeamJS.DOM"]
      })

    assert_reply ref, :ok, %{"module" => mod, "ast" => ast}
    assert String.starts_with?(mod, "Elixir.BeamJS.Eval.M")
    assert ast["type"] == "Program"
  end
end
