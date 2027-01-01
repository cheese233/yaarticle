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
    posts =
      Store.list_posts(
        status: "published",
        tag: socket.assigns.selected_tag,
        query: socket.assigns.query
      )

    tags = Store.all_tags(status: "published")

    socket
    |> assign(:posts, posts)
    |> assign(:tags, tags)
  end

  @impl true
  def render(assigns) do
    ~H"""
    <section class="mb-8">
      <div class="fui-Card !p-6 md:!p-8">
        <div class="flex flex-wrap items-center gap-2">
          <.f_badge appearance="tint">Phoenix LiveView + BeamJS</.f_badge>
          <.f_badge appearance="secondary">Material 3 + Fluent UI 2 + Tokamak</.f_badge>
        </div>

        <div>
          <h1 class="text-2xl font-bold tracking-tight text-on-surface md:text-3xl">
            YaArticle 个人博客
          </h1>
          <p class="mt-1.5 max-w-2xl text-sm leading-relaxed text-on-surface-variant">
            零手写业务 JS 的交互式文章系统：采用 Material 3 官方色阶、Fluent UI 2 控件规范与 KDE Tokamak 材质分层。每篇文章均可嵌入可运行的浏览器端 Elixir Actor 与 <code class="rounded bg-surface-container-high px-1 py-0.5 text-xs text-primary">defserver</code> 服务端动作。
          </p>
        </div>

        <div class="mat-well mt-2 flex flex-wrap items-center gap-3 rounded-lg p-3">
          <form id="blog-search-form" phx-change="search" class="flex-1 min-w-52">
            <.f_input
              type="search"
              name="q"
              value={@query}
              phx-debounce="200"
              placeholder="实时搜索文章标题、摘要或正文..."
            >
              <:before><.f_icon name="search" class="h-3.5 w-3.5" /></:before>
            </.f_input>
          </form>

          <div class="flex flex-wrap items-center gap-1.5">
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
      </div>
    </section>

    <section class="grid gap-4">
      <div :if={@posts == []} class="mat-well rounded-lg p-10 text-center text-sm text-on-surface-variant">
        没有找到匹配的文章。
      </div>

      <.link
        :for={post <- @posts}
        navigate={"/posts/#{post.id}"}
        class="fui-Card fui-Card--interactive group !p-5"
      >
        <div class="flex flex-wrap items-center justify-between gap-2 text-xs text-on-surface-variant">
          <div class="inline-flex items-center gap-2">
            <span><%= String.slice(post.published_at || post.updated_at || "", 0, 10) %></span>
            <span>·</span>
            <span class="inline-flex items-center gap-1">
              <.f_icon name="heart" class="h-3 w-3 text-primary" />
              <%= post.likes || 0 %>
            </span>
          </div>
          <div class="flex flex-wrap gap-1.5">
            <.f_badge :for={tag <- post.tags} appearance="secondary" shape="rounded">
              #<%= tag %>
            </.f_badge>
          </div>
        </div>

        <div>
          <h2 class="text-lg font-semibold text-on-surface transition group-hover:text-primary">
            <%= post.title %>
          </h2>
          <p class="mt-1 text-sm leading-relaxed text-on-surface-variant">
            <%= post.summary %>
          </p>
        </div>
      </.link>
    </section>
    """
  end
end
