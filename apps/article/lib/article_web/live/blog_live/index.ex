defmodule ArticleWeb.BlogLive.Index do
  use Phoenix.LiveView

  alias Article.Store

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
      <div class="mat-well rounded-2xl p-6 md:p-8">
        <div class="mb-2 inline-flex items-center gap-2 rounded-full bg-primary-container/70 px-3 py-1 text-xs font-medium text-on-primary-container">
          <span>✦</span>
          <span>Phoenix LiveView + BeamJS · 0 Hand-Written App JS</span>
        </div>
        <h1 class="mb-2 text-3xl font-bold tracking-tight text-on-surface md:text-4xl">
          YaArticle 个人博客
        </h1>
        <p class="max-w-2xl text-sm leading-relaxed text-on-surface-variant">
          Tokamak 四层材质 + Fluent 2 几何质感 + Material 3 Expressive 色板。每篇文章都支持内嵌可运行的浏览器端 Elixir Actor 与同构 `defserver` 服务端动作。
        </p>

        <div class="mt-5 flex flex-wrap items-center gap-3">
          <form id="blog-search-form" phx-change="search" class="flex-1 min-w-52">
            <input
              type="search"
              name="q"
              value={@query}
              phx-debounce="200"
              placeholder="实时搜索文章标题、摘要或正文..."
              class="fluent-input w-full rounded-xl px-3.5 py-2 text-sm"
            />
          </form>

          <div class="flex flex-wrap items-center gap-1.5">
            <button
              :for={tag <- @tags}
              type="button"
              phx-click="filter_tag"
              phx-value-tag={tag}
              class={[
                "fluent-btn rounded-full px-3 py-1 text-xs font-medium transition",
                if(@selected_tag == tag,
                  do: "bg-primary text-on-primary",
                  else: "bg-surface-container-high text-on-surface-variant hover:text-on-surface"
                )
              ]}
            >
              #<%= tag %>
            </button>
          </div>
        </div>
      </div>
    </section>

    <section class="grid gap-4">
      <div :if={@posts == []} class="mat-well rounded-2xl p-10 text-center text-sm text-on-surface-variant">
        没有找到匹配的文章。
      </div>

      <.link
        :for={post <- @posts}
        navigate={"/posts/#{post.id}"}
        class="mat-well group block rounded-2xl p-6 transition hover:-translate-y-0.5 hover:border-primary/50"
      >
        <div class="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs text-on-surface-variant">
          <div class="flex items-center gap-2">
            <span><%= String.slice(post.published_at || post.updated_at || "", 0, 10) %></span>
            <span>·</span>
            <span>♥ <%= post.likes || 0 %></span>
          </div>
          <div class="flex flex-wrap gap-1.5">
            <span
              :for={tag <- post.tags}
              class="rounded-md bg-secondary-container/60 px-2 py-0.5 text-xs text-on-secondary-container"
            >
              #<%= tag %>
            </span>
          </div>
        </div>
        <h2 class="mb-2 text-xl font-bold text-on-surface transition group-hover:text-primary">
          <%= post.title %>
        </h2>
        <p class="text-sm leading-relaxed text-on-surface-variant">
          <%= post.summary %>
        </p>
      </.link>
    </section>
    """
  end
end
