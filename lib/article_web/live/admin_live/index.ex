defmodule ArticleWeb.AdminLive.Index do
  use Phoenix.LiveView

  alias Article.Store
  import ArticleWeb.Components.UI

  @impl true
  def mount(_params, _session, socket) do
    {:ok,
     socket
     |> assign(:page_title, "CMS 后台")
     |> assign(:status_filter, "all")
     |> reload_posts()}
  end

  @impl true
  def handle_event("filter_status", %{"status" => status}, socket) do
    {:noreply, socket |> assign(:status_filter, status) |> reload_posts()}
  end

  def handle_event("toggle_status", %{"slug" => slug}, socket) do
    case Store.get_post(slug) do
      {:ok, post} ->
        next_status = if post.status == "published", do: "draft", else: "published"
        {:ok, _} = Store.save_post(%{post | status: next_status})
        {:noreply, reload_posts(socket)}

      _ ->
        {:noreply, socket}
    end
  end

  def handle_event("delete", %{"slug" => slug}, socket) do
    _ = Store.delete_post(slug)
    {:noreply, reload_posts(socket)}
  end

  defp reload_posts(socket) do
    all = Store.list_posts()
    published_count = Enum.count(all, &(&1.status == "published"))
    draft_count = Enum.count(all, &(&1.status != "published"))
    total_likes = Enum.reduce(all, 0, fn p, acc -> acc + (p.likes || 0) end)

    visible =
      case socket.assigns.status_filter do
        "published" -> Enum.filter(all, &(&1.status == "published"))
        "draft" -> Enum.filter(all, &(&1.status != "published"))
        _ -> all
      end

    socket
    |> assign(:posts, visible)
    |> assign(:published_count, published_count)
    |> assign(:draft_count, draft_count)
    |> assign(:total_likes, total_likes)
  end

  @impl true
  def render(assigns) do
    ~H"""
    <div class="space-y-6">
      <!-- Studio Header + Command Bar -->
      <div class="flex flex-wrap items-end justify-between gap-4 border-b border-outline-variant/35 pb-5">
        <div>
          <div class="mb-1.5 flex items-center gap-2">
            <.f_badge appearance="tint">YaArticle Studio</.f_badge>
            <.f_badge appearance="outline">Store: <%= Article.Store.adapter_name() %></.f_badge>
          </div>
          <h1 class="text-2xl font-bold tracking-tight text-on-surface">文章管理</h1>
        </div>

        <div class="flex flex-wrap items-center gap-3">
          <div class="fui-Segmented">
            <button type="button" phx-click="filter_status" phx-value-status="all" data-active={to_string(@status_filter == "all")} class="fui-Segmented__item">
              全部 (<%= @published_count + @draft_count %>)
            </button>
            <button type="button" phx-click="filter_status" phx-value-status="published" data-active={to_string(@status_filter == "published")} class="fui-Segmented__item">
              已发布 (<%= @published_count %>)
            </button>
            <button type="button" phx-click="filter_status" phx-value-status="draft" data-active={to_string(@status_filter == "draft")} class="fui-Segmented__item">
              草稿 (<%= @draft_count %>)
            </button>
          </div>

          <.link navigate="/admin/posts/new" class="fui-Button fui-Button--primary">
            + 新建文章
          </.link>
        </div>
      </div>

      <!-- KPI Summary Strip (Tokamak Wells) -->
      <div class="grid gap-3 sm:grid-cols-3">
        <div class="mat-well rounded-lg px-4 py-3.5">
          <div class="text-xs text-on-surface-variant">已发布文章</div>
          <div class="mt-1 text-2xl font-bold text-on-surface"><%= @published_count %></div>
        </div>
        <div class="mat-well rounded-lg px-4 py-3.5">
          <div class="text-xs text-on-surface-variant">草稿箱</div>
          <div class="mt-1 text-2xl font-bold text-on-surface"><%= @draft_count %></div>
        </div>
        <div class="mat-well rounded-lg px-4 py-3.5">
          <div class="text-xs text-on-surface-variant">累计赞同</div>
          <div class="mt-1 text-2xl font-bold text-primary"><%= @total_likes %></div>
        </div>
      </div>

      <!-- Fluent UI 2 Structured Data List -->
      <div class="fui-Card !p-0 !gap-0 overflow-hidden">
        <div class="grid grid-cols-[minmax(0,1fr)_auto] items-center border-b border-outline-variant/40 bg-surface-container-low px-5 py-2.5 text-xs font-semibold text-on-surface-variant">
          <span>文章标题与路径</span>
          <span>操作</span>
        </div>

        <div :if={@posts == []} class="p-12 text-center text-sm text-on-surface-variant">
          当前筛选下没有文章。
        </div>

        <div
          :for={post <- @posts}
          class="flex flex-wrap items-center justify-between gap-4 border-b border-outline-variant/30 px-5 py-4 transition hover:bg-surface-container-low/60 last:border-b-0"
        >
          <div class="min-w-0 flex-1 space-y-1">
            <div class="flex flex-wrap items-center gap-2">
              <.f_badge appearance={if post.status == "published", do: "tint", else: "subtle"}>
                <%= if post.status == "published", do: "已发布", else: "草稿" %>
              </.f_badge>
              <.link navigate={"/admin/posts/#{post.id}/edit"} class="truncate text-sm font-semibold text-on-surface no-underline hover:text-primary">
                <%= post.title %>
              </.link>
            </div>
            <div class="flex flex-wrap items-center gap-2.5 text-xs text-on-surface-variant">
              <code class="rounded bg-surface-container px-1.5 py-0.5 text-[11px]">/posts/<%= post.id %></code>
              <span class="inline-flex items-center gap-1">
                <.f_icon name="heart" class="h-3 w-3 text-primary" />
                <%= post.likes || 0 %>
              </span>
              <span>更新于 <%= String.slice(post.updated_at || "", 0, 16) %></span>
            </div>
          </div>

          <div class="flex items-center gap-1.5">
            <.link navigate={"/posts/#{post.id}"} class="fui-Button fui-Button--subtle fui-Button--small">
              查看
            </.link>
            <.link navigate={"/admin/posts/#{post.id}/edit"} class="fui-Button fui-Button--small">
              编辑
            </.link>
            <.f_button variant="tonal" size="small" phx-click="toggle_status" phx-value-slug={post.id}>
              <%= if post.status == "published", do: "转草稿", else: "发布" %>
            </.f_button>
            <.f_button variant="danger" size="small" phx-click="delete" phx-value-slug={post.id} data-confirm="确定删除这篇文章吗？">
              删除
            </.f_button>
          </div>
        </div>
      </div>
    </div>
    """
  end
end
