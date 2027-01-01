defmodule ArticleWeb.AdminLive.Index do
  use Phoenix.LiveView

  alias Article.Store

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
    <div class="mb-6 flex items-center justify-between">
      <div>
        <h1 class="text-2xl font-bold text-on-surface">文章管理</h1>
        <p class="text-xs text-on-surface-variant">
          当前存储引擎：<span class="font-semibold text-primary"><%= Article.Store.adapter_name() %></span>
          · 共 <%= length(@posts) %> 篇
        </p>
      </div>
      <.link
        navigate="/admin/posts/new"
        class="fluent-btn rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-on-primary"
      >
        + 新建文章
      </.link>
    </div>

    <div class="mat-well overflow-hidden rounded-2xl">
      <div :if={@posts == []} class="p-10 text-center text-sm text-on-surface-variant">
        还没有文章，点击右上角「新建文章」开始创作。
      </div>

      <div
        :for={post <- @posts}
        class="flex flex-wrap items-center justify-between gap-4 border-b border-outline-variant/40 p-4 last:border-b-0"
      >
        <div class="min-w-0 flex-1">
          <div class="flex items-center gap-2">
            <span class={[
              "rounded-full px-2 py-0.5 text-xs font-medium",
              if(post.status == "published",
                do: "bg-primary-container text-on-primary-container",
                else: "bg-surface-container-high text-on-surface-variant"
              )
            ]}>
              <%= if post.status == "published", do: "已发布", else: "草稿" %>
            </span>
            <.link navigate={"/admin/posts/#{post.id}/edit"} class="truncate font-semibold text-on-surface hover:text-primary">
              <%= post.title %>
            </.link>
          </div>
          <div class="mt-1 text-xs text-on-surface-variant">
            <code>/posts/<%= post.id %></code> · ♥ <%= post.likes || 0 %> · 更新于 <%= String.slice(post.updated_at || "", 0, 16) %>
          </div>
        </div>

        <div class="flex items-center gap-2">
          <.link
            navigate={"/admin/posts/#{post.id}/edit"}
            class="fluent-btn rounded-lg bg-surface-container-high px-3 py-1.5 text-xs text-on-surface"
          >
            编辑
          </.link>
          <button
            type="button"
            phx-click="toggle_status"
            phx-value-slug={post.id}
            class="fluent-btn rounded-lg bg-secondary-container/70 px-3 py-1.5 text-xs text-on-secondary-container"
          >
            <%= if post.status == "published", do: "转草稿", else: "发布" %>
          </button>
          <button
            type="button"
            phx-click="delete"
            phx-value-slug={post.id}
            data-confirm="确定删除这篇文章吗？"
            class="fluent-btn rounded-lg bg-tertiary-container/60 px-3 py-1.5 text-xs text-on-surface"
          >
            删除
          </button>
        </div>
      </div>
    </div>
    """
  end
end
