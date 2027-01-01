defmodule Article.Store.Memory do
  @moduledoc """
  ETS-backed in-memory `Article.Store` adapter for zero-container local dev & testing.
  Pre-seeded with interactive Markdown + HEEx + BeamJS demo articles.
  """

  @behaviour Article.Store
  use GenServer

  alias Article.Post

  @posts_table :article_mem_posts
  @attachments_table :article_mem_attachments

  def start_link(_opts) do
    GenServer.start_link(__MODULE__, :ok, name: __MODULE__)
  end

  def reset! do
    if :ets.whereis(@posts_table) != :undefined do
      :ets.delete_all_objects(@posts_table)
      :ets.delete_all_objects(@attachments_table)
      seed_defaults()
    end

    :ok
  end

  @impl true
  def init(:ok) do
    :ets.new(@posts_table, [:named_table, :public, :set, read_concurrency: true])
    :ets.new(@attachments_table, [:named_table, :public, :set, read_concurrency: true])
    seed_defaults()
    {:ok, %{}}
  end

  @impl true
  def list_posts(opts \\ []) do
    status = Keyword.get(opts, :status)
    tag = Keyword.get(opts, :tag)
    query = Keyword.get(opts, :query)

    @posts_table
    |> :ets.tab2list()
    |> Enum.map(fn {_id, post} -> post end)
    |> then(fn list -> if status, do: Enum.filter(list, &(&1.status == status)), else: list end)
    |> then(fn list -> if tag && tag != "", do: Enum.filter(list, &(tag in &1.tags)), else: list end)
    |> then(fn list ->
      if query && String.trim(query) != "" do
        q = String.downcase(String.trim(query))

        Enum.filter(list, fn p ->
          String.contains?(String.downcase(p.title), q) or
            String.contains?(String.downcase(p.summary), q) or
            String.contains?(String.downcase(p.body), q)
        end)
      else
        list
      end
    end)
    |> Enum.sort_by(&(&1.published_at || &1.updated_at || ""), :desc)
  end

  @impl true
  def get_post(slug) do
    case :ets.lookup(@posts_table, slug) do
      [{^slug, post}] -> {:ok, post}
      [] -> {:error, :not_found}
    end
  end

  @impl true
  def save_post(%Post{} = post) do
    case :ets.lookup(@posts_table, post.id) do
      [{_, existing}] when not is_nil(post.rev) and existing.rev != post.rev ->
        {:error, :conflict}

      [{_, existing}] ->
        next_rev = bump_rev(existing.rev)
        saved = %{post | rev: next_rev, likes: post.likes || existing.likes || 0}
        :ets.insert(@posts_table, {saved.id, saved})
        {:ok, saved}

      [] ->
        saved = %{post | rev: "1-#{System.unique_integer([:positive])}"}
        :ets.insert(@posts_table, {saved.id, saved})
        {:ok, saved}
    end
  end

  @impl true
  def delete_post(slug, _rev) do
    :ets.delete(@posts_table, slug)
    :ets.match_delete(@attachments_table, {{slug, :_}, :_, :_})
    :ok
  end

  @impl true
  def increment_likes(slug) do
    case get_post(slug) do
      {:ok, post} ->
        next = (post.likes || 0) + 1
        updated = %{post | likes: next, rev: bump_rev(post.rev)}
        :ets.insert(@posts_table, {slug, updated})
        {:ok, next}

      err ->
        err
    end
  end

  @impl true
  def put_attachment(slug, filename, content_type, binary) do
    :ets.insert(@attachments_table, {{slug, filename}, content_type, binary})

    case get_post(slug) do
      {:ok, post} ->
        atts = Map.put(post.attachments || %{}, filename, %{"content_type" => content_type, "length" => byte_size(binary)})
        :ets.insert(@posts_table, {slug, %{post | attachments: atts, rev: bump_rev(post.rev)}})

      _ ->
        :ok
    end

    {:ok, "/media/#{URI.encode_www_form(slug)}/#{URI.encode_www_form(filename)}"}
  end

  @impl true
  def get_attachment(slug, filename) do
    case :ets.lookup(@attachments_table, {slug, filename}) do
      [{_, content_type, binary}] -> {:ok, content_type, binary}
      [] -> {:error, :not_found}
    end
  end

  defp bump_rev(nil), do: "1-#{System.unique_integer([:positive])}"

  defp bump_rev(rev) do
    case String.split(rev, "-", parts: 2) do
      [n, _] -> "#{String.to_integer(n) + 1}-#{System.unique_integer([:positive])}"
      _ -> "2-#{System.unique_integer([:positive])}"
    end
  end

  defp seed_defaults do
    seeds = [
      %Post{
        id: "hello-beamjs-phoenix",
        rev: "1-seed1",
        title: "用纯 Elixir + BeamJS 打造全栈博客与交互式文章",
        summary: "零手写业务 JS：Phoenix LiveView 软路由 + BeamJS 浏览器端 Actor + defserver 服务端动作 + CouchDB 文档存储。",
        tags: ["elixir", "phoenix", "beamjs"],
        status: "published",
        likes: 12,
        published_at: "2027-01-01T10:00:00Z",
        updated_at: "2027-01-01T10:00:00Z",
        body: """
        ## 为什么是 Phoenix LiveView + BeamJS？

        传统前端博客要么是纯静态 HTML 缺乏交互，要么要引入庞大的 React/Next.js 运行时。**YaArticle** 采用混合架构：

        <.callout type="tip" title="零手写业务 JS">
        这篇文章里的点赞按钮、主题切换、代码复制按钮，以及下面可以直接运行的 Elixir REPL，全部由 Elixir 编写并通过 `BeamJS` 编译到浏览器里的纯 JS BEAM VM 中运行。
        </.callout>

        ## 文章内嵌可运行 Elixir REPL

        你可以直接在下面修改并运行 Elixir 表达式（支持跨次保留变量绑定，底层走 Phoenix Channel 远端编译为 ESTree AST）：

        <.elixir_repl initial_code="x = 21\\nx * 2" />

        ## 同构 `defserver` 服务端动作

        点击下面的点赞按钮，浏览器里的 BeamJS Actor 会先做乐观 UI 更新（+1），再通过 Phoenix Channel 调用 `defserver increment/1` 写入 CouchDB：

        <.like_button slug="hello-beamjs-phoenix" />

        ## 代码块安全示例

        AST 级 Markdown 解析器会跳过代码块，下面这段展示语法的代码不会被误展开为组件：

        ```elixir
        # 这段代码里的 <.callout> 只是纯代码展示，不会被误渲染
        def hello(name), do: "Hello, " <> name
        ```
        """
      },
      %Post{
        id: "tokamak-fluent-m3-design",
        rev: "1-seed2",
        title: "Tokamak 材质 + Fluent 2 组件 + Material 3 Expressive 色彩系统",
        summary: "在个人博客与 Livebook 风格 WYSIWYG 编辑器中融合四种桌面级材质与双引擎 UnoCSS。",
        tags: ["design", "unocss", "cms"],
        status: "published",
        likes: 7,
        published_at: "2027-01-01T08:00:00Z",
        updated_at: "2027-01-01T08:00:00Z",
        body: """
        ## 四层材质层次

        整个站点采用 **Tokamak** 的材质层级哲学，并偏向 **Fluent Design 2** 的利落几何感：

        - **Pastel / Mica**：底层画布，带轻微主色倾向的温和表面；
        - **Frost / Acrylic**：顶部导航栏与右侧浮层目录采用高饱和度毛玻璃；
        - **Wells**：卡片、输入框、代码块下沉一阶并配 1px 极细高光边框；
        - **Material 3 Expressive**：点击右上角主题按钮，可在亮/暗模式与 `Violet` / `Teal` / `Amber` 表现力色板间即时切换（由 BeamJS 持久化到 `localStorage`）。

        <.callout type="info" title="Livebook 风格 WYSIWYG 后台">
        前往右上角 Admin 后台（开发默认密码 `admin`），即可体验按 Cell 组织的 WYSIWYG 编辑器：点击 Markdown 块直接编辑、失焦即时预览，还能一键插入组件块与可运行代码块。
        </.callout>

        <.like_button slug="tokamak-fluent-m3-design" />
        """
      }
    ]

    Enum.each(seeds, fn p -> :ets.insert(@posts_table, {p.id, p}) end)
  end
end
