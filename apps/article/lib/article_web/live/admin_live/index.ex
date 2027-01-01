defmodule ArticleWeb.AdminLive.Index do
  use Phoenix.LiveView

  alias Article.Store
  import ArticleWeb.Components.UI

  @impl true
  def mount(_params, _session, socket) do
    {:ok,
     socket
     |> assign(:page_title, "CMS 后台")
     |> assign(:posts, Store.list_posts())}
  end

  @impl true
  def handle_event("toggle_status", %{"slug" => slug}, socket) do
    case Store.get_post(slug) do
      {:ok, post} ->
        next_status = if post.status == "published", do: "draft", else: "published"
        {:ok, _} = Store.save_post(%{post | status: next_status})
        {:noreply, assign(socket, :posts, Store.list_posts())}

      _ ->
        {:noreply, socket}
    end
  end

  def handle_event("delete", %{"slug" => slug}, socket) do
    _ = Store.delete_post(slug)
    {:noreply, assign(socket, :posts, Store.list_posts())}
  end

  @impl true
  def render(assigns) do
    ~H"""
    <div class="mb-6 flex flex-wrap items-center justify-between gap-4">
      <div>
        <h1 class="text-xl font-bold text-on-surface">文章管理</h1>
        <p class="mt-0.5 text-xs text-on-surface-variant">
          存储引擎：<span class="font-semibold text-primary"><%= Article.Store.adapter_name() %></span>
          · 共 <%= length(@posts) %> 篇
        </p>
      </div>
      <.link navigate="/admin/posts/new" class="fui-Button fui-Button--primary">
        + 新建文章
      </.link>
    </div>

    <div class="fui-Card !p-0 !gap-0 overflow-hidden">
      <div :if={@posts == []} class="p-10 text-center text-sm text-on-surface-variant">
        还没有文章，点击右上角「新建文章」开始创作。
      </div>

      <div
        :for={post <- @posts}
        class="flex flex-wrap items-center justify-between gap-4 border-b border-outline-variant/35 px-5 py-4 last:border-b-0"
      >
        <div class="min-w-0 flex-1">
          <div class="flex items-center gap-2">
            <.f_badge appearance={if post.status == "published", do: "tint", else: "subtle"}>
              <%= if post.status == "published", do: "已发布", else: "草稿" %>
            </.f_badge>
            <.link navigate={"/admin/posts/#{post.id}/edit"} class="truncate text-sm font-semibold text-on-surface no-underline hover:text-primary">
              <%= post.title %>
            </.link>
          </div>
          <div class="mt-1 text-xs text-on-surface-variant">
            <code>/posts/<%= post.id %></code> · ♥ <%= post.likes || 0 %> · 更新于 <%= String.slice(post.updated_at || "", 0, 16) %>
          </div>
        </div>

        <div class="flex items-center gap-2">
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
    """
  end
end
