defmodule ArticleWeb.Layouts do
  use Phoenix.Component
  import Phoenix.Controller, only: [get_csrf_token: 0]
  import ArticleWeb.Components.ThemeToggle

  def root(assigns) do
    assigns =
      assigns
      |> assign_new(:page_title, fn -> "YaArticle" end)
      |> assign_new(:meta_description, fn ->
        "Full-stack Phoenix LiveView + BeamJS personal blog & CMS"
      end)
      |> assign_new(:og_type, fn -> "website" end)
      |> assign_new(:json_ld, fn -> nil end)

    ~H"""
    <!doctype html>
    <html lang="zh-CN" data-theme="light" data-accent="violet" data-beam-runtime="/assets/beam-js-runtime.js">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="csrf-token" content={get_csrf_token()} />
        <meta name="description" content={@meta_description} />
        <meta property="og:title" content={@page_title} />
        <meta property="og:description" content={@meta_description} />
        <meta property="og:type" content={@og_type} />
        <title><%= @page_title %> · YaArticle</title>
        <link rel="alternate" type="application/rss+xml" title="YaArticle RSS" href="/rss.xml" />
        <link rel="stylesheet" href="/assets/app.css" />
        <script :if={@json_ld} type="application/ld+json"><%= Phoenix.HTML.raw(@json_ld) %></script>
        <script defer type="module" src="/assets/main.js"></script>
      </head>
      <body class="mat-pastel min-h-screen text-on-surface antialiased">
        <div id="top-progress-bar" class="fixed left-0 top-0 z-50 h-0.5 w-0 bg-primary transition-all duration-150"></div>
        <%= @inner_content %>
      </body>
    </html>
    """
  end

  def app(assigns) do
    ~H"""
    <div class="min-h-screen flex flex-col">
      <header class="mat-frost sticky top-0 z-40 border-b">
        <div class="mx-auto flex h-14 max-w-5xl items-center justify-between px-4 sm:px-6">
          <div class="flex items-center gap-6">
            <.link navigate="/" class="flex items-center gap-2.5 text-sm font-semibold tracking-tight text-on-surface no-underline">
              <span class="inline-flex h-7 w-7 items-center justify-center rounded-md bg-primary text-xs font-bold text-on-primary shadow-sm">λ</span>
              <span>YaArticle</span>
            </.link>
            <nav class="flex items-center gap-1" aria-label="主导航">
              <.link navigate="/" class="fui-Tab" data-selected={to_string(@current_path == "/")}>
                文章
              </.link>
              <.link navigate="/ui" class="fui-Tab" data-selected={to_string(@current_path == "/ui")}>
                组件库
              </.link>
              <a href="/rss.xml" class="fui-Tab">
                RSS
              </a>
              <.link navigate="/admin" class="fui-Tab" data-selected={to_string(String.starts_with?(@current_path || "", "/admin"))}>
                CMS 后台
              </.link>
            </nav>
          </div>

          <.theme_toggle />
        </div>
      </header>

      <main class="mx-auto w-full max-w-5xl flex-1 px-4 py-8 sm:px-6">
        <%= @inner_content %>
      </main>

      <footer class="border-t border-outline-variant/40 py-6 text-center text-xs text-on-surface-variant">
        YaArticle · Phoenix LiveView + BeamJS · Material 3 + Fluent UI 2 + Tokamak · Store: <%= Article.Store.adapter_name() %>
      </footer>
    </div>
    """
  end

  def admin(assigns) do
    ~H"""
    <div class="min-h-screen flex flex-col">
      <header class="mat-frost sticky top-0 z-40 border-b">
        <div class="mx-auto flex h-14 max-w-6xl items-center justify-between px-4 sm:px-6">
          <div class="flex items-center gap-6">
            <.link navigate="/admin" class="flex items-center gap-2.5 text-sm font-semibold text-on-surface no-underline">
              <span class="inline-flex h-7 w-7 items-center justify-center rounded-md bg-primary text-xs font-bold text-on-primary shadow-sm">CMS</span>
              <span>YaArticle Studio</span>
            </.link>
            <nav class="flex items-center gap-1" aria-label="后台导航">
              <.link navigate="/admin" class="fui-Tab" data-selected={to_string(@current_path == "/admin")}>
                文章管理
              </.link>
              <.link navigate="/admin/posts/new" class="fui-Tab" data-selected={to_string(@current_path == "/admin/posts/new")}>
                新建文章
              </.link>
              <.link navigate="/" class="fui-Tab">
                前台 ↗
              </.link>
            </nav>
          </div>

          <div class="flex items-center gap-2.5">
            <.theme_toggle id="admin-theme-toggle" />
            <form action="/admin/logout" method="post" class="inline">
              <input type="hidden" name="_csrf_token" value={get_csrf_token()} />
              <input type="hidden" name="_method" value="delete" />
              <button type="submit" class="fui-Button fui-Button--subtle fui-Button--small">
                退出登录
              </button>
            </form>
          </div>
        </div>
      </header>

      <main class="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6">
        <%= @inner_content %>
      </main>
    </div>
    """
  end
end
