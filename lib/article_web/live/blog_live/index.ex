defmodule ArticleWeb.BlogLive.Index do
  use Phoenix.LiveView

  alias Article.Store
  import ArticleWeb.Components.UI

  @impl true
  def mount(_params, _session, socket) do
    if connected?(socket) do
      Phoenix.PubSub.subscribe(Article.PubSub, "article:updates")
    end

    {:ok,
     socket
     |> assign(:page_title, "文章列表")
     |> assign(:meta_description, "用纯 Elixir + Phoenix LiveView + BeamJS 打造的个人博客与交互式文章系统")
     |> assign(:selected_tag, nil)
     |> assign(:query, "")
     |> load_posts()}
  end

  @impl true
  def handle_event("filter_tag", %{"tag" => ""}, socket) do
    {:noreply, socket |> assign(:selected_tag, nil) |> load_posts()}
  end

  def handle_event("filter_tag", %{"tag" => tag}, socket) do
    next_tag = if socket.assigns.selected_tag == tag, do: nil, else: tag
    {:noreply, socket |> assign(:selected_tag, next_tag) |> load_posts()}
  end

  def handle_event("search", %{"q" => q}, socket) do
    {:noreply, socket |> assign(:query, q) |> load_posts()}
  end

  @impl true
  def handle_info({event, _slug}, socket) when event in [:post_saved, :post_deleted] do
    {:noreply, load_posts(socket)}
  end

  defp load_posts(socket) do
    all_published = Store.list_posts(status: "published")

    posts =
      Store.list_posts(
        status: "published",
        tag: socket.assigns.selected_tag,
        query: socket.assigns.query
      )

    tags = Store.all_tags(status: "published")
    total_likes = Enum.reduce(all_published, 0, fn p, acc -> acc + (p.likes || 0) end)

    socket
    |> assign(:posts, posts)
    |> assign(:tags, tags)
    |> assign(:total_posts, length(all_published))
    |> assign(:total_likes, total_likes)
  end

  @impl true
  def render(assigns) do
    is_filtered = (assigns.selected_tag != nil) or (String.trim(assigns.query) != "")
    {featured, rest_posts} =
      case {is_filtered, assigns.posts} do
        {false, [first | rest]} -> {first, rest}
        {_, list} -> {nil, list}
      end

    assigns =
      assigns
      |> assign(:is_filtered, is_filtered)
      |> assign(:featured, featured)
      |> assign(:rest_posts, rest_posts)

    ~H"""
    <!-- Editorial Masthead directly on Tokamak Pastel Canvas -->
    <section class="mb-8 flex flex-wrap items-end justify-between gap-6 border-b border-outline-variant/35 pb-7">
      <div class="max-w-2xl">
        <div class="mb-3 flex flex-wrap items-center gap-2">
          <.f_badge appearance="tint">Phoenix LiveView + BeamJS</.f_badge>
          <.f_badge appearance="outline">0 Hand-Written App JS</.f_badge>
        </div>
        <h1 class="text-3xl font-bold tracking-tight text-on-surface md:text-4xl">
          YaArticle 个人博客
        </h1>
        <p class="mt-2 text-sm leading-relaxed text-on-surface-variant md:text-base">
          纯 Elixir 全栈交互式文章空间。融合 Material 3 动态色阶、Fluent UI 2 控件规范与 KDE Tokamak 材质分层，文章内嵌可运行的浏览器端 Elixir Actor 与 <code class="rounded bg-surface-container-high px-1.5 py-0.5 text-xs text-primary">defserver</code> 服务端动作。
        </p>
      </div>

      <div class="mat-well flex items-center gap-5 rounded-lg px-4 py-3 text-xs">
        <div>
          <div class="text-on-surface-variant">已发布</div>
          <div class="mt-0.5 text-lg font-bold text-on-surface"><%= @total_posts %></div>
        </div>
        <div class="h-7 w-px bg-outline-variant/50"></div>
        <div>
          <div class="text-on-surface-variant">总赞同</div>
          <div class="mt-0.5 text-lg font-bold text-primary"><%= @total_likes %></div>
        </div>
        <div class="h-7 w-px bg-outline-variant/50"></div>
        <.link navigate="/admin/posts/new" class="fui-Button fui-Button--primary fui-Button--small">
          写文章
        </.link>
      </div>
    </section>

    <!-- 2-Column Tokamak Workspace: Main Editorial Stream + Right Filter Sidebar -->
    <div class="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_280px]">
      <div class="min-w-0 space-y-5">
        <!-- Active Filter Banner -->
        <div :if={@is_filtered} class="mat-well flex items-center justify-between gap-3 rounded-lg px-3.5 py-2 text-xs">
          <div class="text-on-surface-variant">
            筛选结果：<strong class="text-on-surface"><%= length(@posts) %></strong> 篇文章
            <span :if={@selected_tag}> · 标签 <strong class="text-primary">#<%= @selected_tag %></strong></span>
            <span :if={@query != ""}> · 关键词 “<%= @query %>”</span>
          </div>
          <.f_button variant="subtle" size="small" phx-click="filter_tag" phx-value-tag="">
            清除筛选
          </.f_button>
        </div>

        <!-- Empty State -->
        <div :if={@posts == []} class="fui-Card fui-Card--subtle items-center py-12 text-center">
          <div class="text-sm font-semibold text-on-surface">没有找到匹配的文章</div>
          <p class="text-xs text-on-surface-variant">尝试更换搜索关键词或清除标签筛选。</p>
        </div>

        <!-- Featured Lead Article Card -->
        <.link
          :if={@featured}
          navigate={"/posts/#{@featured.id}"}
          class="fui-Card fui-Card--interactive group !p-0 !gap-0 overflow-hidden"
        >
          <div class="border-b border-outline-variant/30 bg-primary-container/35 px-6 py-3 flex items-center justify-between text-xs">
            <div class="inline-flex items-center gap-2">
              <.f_badge appearance="brand">最新推荐</.f_badge>
              <span class="text-on-surface-variant"><%= String.slice(@featured.published_at || @featured.updated_at || "", 0, 10) %></span>
            </div>
            <span class="inline-flex items-center gap-1 font-medium text-on-surface-variant">
              <.f_icon name="heart" class="h-3.5 w-3.5 text-primary" />
              <%= @featured.likes || 0 %>
            </span>
          </div>

          <div class="p-6 space-y-3">
            <h2 class="text-xl font-bold tracking-tight text-on-surface transition group-hover:text-primary md:text-2xl">
              <%= @featured.title %>
            </h2>
            <p class="text-sm leading-relaxed text-on-surface-variant">
              <%= @featured.summary %>
            </p>
            <div class="flex flex-wrap items-center justify-between gap-3 pt-2">
              <div class="flex flex-wrap gap-1.5">
                <.f_badge :for={tag <- @featured.tags} appearance="secondary" shape="rounded">
                  #<%= tag %>
                </.f_badge>
              </div>
              <span class="text-xs font-semibold text-primary">阅读全文 →</span>
            </div>
          </div>
        </.link>

        <!-- Secondary Article Stream -->
        <div :if={@rest_posts != []} class="grid gap-4 sm:grid-cols-2">
          <.link
            :for={post <- @rest_posts}
            navigate={"/posts/#{post.id}"}
            class="fui-Card fui-Card--interactive group justify-between !p-5"
          >
            <div class="space-y-2.5">
              <div class="flex items-center justify-between text-xs text-on-surface-variant">
                <span><%= String.slice(post.published_at || post.updated_at || "", 0, 10) %></span>
                <span class="inline-flex items-center gap-1">
                  <.f_icon name="heart" class="h-3 w-3 text-primary" />
                  <%= post.likes || 0 %>
                </span>
              </div>
              <h2 class="text-base font-semibold leading-snug text-on-surface transition group-hover:text-primary">
                <%= post.title %>
              </h2>
              <p class="text-xs leading-relaxed text-on-surface-variant">
                <%= post.summary %>
              </p>
            </div>

            <div class="flex flex-wrap items-center justify-between gap-2 border-t border-outline-variant/25 pt-3">
              <div class="flex flex-wrap gap-1">
                <.f_badge :for={tag <- post.tags} appearance="subtle" shape="rounded">
                  #<%= tag %>
                </.f_badge>
              </div>
              <span class="text-xs font-medium text-primary">阅读 →</span>
            </div>
          </.link>
        </div>
      </div>

      <!-- Right Tokamak Sidebar: Search Well + Topic Tags + Design System Card -->
      <aside class="space-y-4 lg:sticky lg:top-20">
        <div class="mat-well rounded-lg p-4 space-y-3.5">
          <div class="text-xs font-semibold uppercase tracking-wider text-on-surface-variant">
            检索与标签
          </div>
          <form id="blog-search-form" phx-change="search">
            <.f_input
              type="search"
              name="q"
              value={@query}
              phx-debounce="200"
              placeholder="搜索标题、摘要或正文..."
            >
              <:before><.f_icon name="search" class="h-3.5 w-3.5" /></:before>
            </.f_input>
          </form>

          <div class="flex flex-wrap gap-1.5">
            <.f_tag selected={@selected_tag == nil} phx-click="filter_tag" phx-value-tag="">
              全部
            </.f_tag>
            <.f_tag
              :for={tag <- @tags}
              selected={@selected_tag == tag}
              phx-click="filter_tag"
              phx-value-tag={tag}
            >
              #<%= tag %>
            </.f_tag>
          </div>
        </div>

        <div class="fui-Card fui-Card--subtle !p-4">
          <div class="flex items-center justify-between">
            <span class="text-xs font-semibold text-on-surface">设计系统与组件库</span>
            <.f_badge appearance="tint">v2</.f_badge>
          </div>
          <p class="text-xs leading-relaxed text-on-surface-variant">
            查看本站点全部 Material 3 色板、Fluent UI 2 控件、Tokamak 材质与实时 BeamJS 交互岛。
          </p>
          <.link navigate="/ui" class="fui-Button fui-Button--tonal fui-Button--small w-full">
            打开 /ui 组件库 →
          </.link>
        </div>
      </aside>
    </div>
    """
  end
end
