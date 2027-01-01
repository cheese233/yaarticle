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
    <html lang="zh-CN" data-theme="dark" data-accent="violet" data-beam-runtime="/assets/beam-js-runtime.js">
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
        <div id="top-progress-bar" class="fixed left-0 top-0 z-50 h-0.5 w-0 bg-primary transition-all duration-200"></div>
        <%= @inner_content %>
      </body>
    </html>
    """
  end

  def app(assigns) do
    ~H"""
    <div class="min-h-screen flex flex-col">
      <header class="mat-frost sticky top-0 z-40 border-b border-outline-variant/60">
        <div class="mx-auto flex max-w-5xl items-center justify-between px-4 py-3">
          <div class="flex items-center gap-6">
            <.link navigate="/" class="flex items-center gap-2 text-base font-bold tracking-tight text-on-surface">
              <span class="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-primary text-xs font-bold text-on-primary">λ</span>
              <span>YaArticle</span>
            </.link>
            <nav class="flex items-center gap-1 text-sm">
              <.link
                navigate="/"
                class={[
                  "relative rounded-lg px-3 py-1.5 transition",
                  if(@current_path == "/", do: "bg-primary-container/60 font-medium text-on-primary-container", else: "text-on-surface-variant hover:bg-surface-container-high")
                ]}
              >
                文章
              </.link>
              <a href="/rss.xml" class="rounded-lg px-3 py-1.5 text-on-surface-variant transition hover:bg-surface-container-high">
                RSS
              </a>
              <.link
                navigate="/admin"
                class="rounded-lg px-3 py-1.5 text-on-surface-variant transition hover:bg-surface-container-high"
              >
                CMS 后台
              </.link>
            </nav>
          </div>

          <.theme_toggle />
        </div>
      </header>

      <main class="mx-auto w-full max-w-5xl flex-1 px-4 py-8">
        <%= @inner_content %>
      </main>

      <footer class="border-t border-outline-variant/40 py-6 text-center text-xs text-on-surface-variant">
        Powered by Phoenix LiveView + BeamJS (0 Hand-Written App JS) · Store: <%= Article.Store.adapter_name() %>
      </footer>
    </div>
    """
  end

  def admin(assigns) do
    ~H"""
    <div class="min-h-screen flex flex-col">
      <header class="mat-frost sticky top-0 z-40 border-b border-outline-variant/60">
        <div class="mx-auto flex max-w-6xl items-center justify-between px-4 py-3">
          <div class="flex items-center gap-5">
            <.link navigate="/admin" class="flex items-center gap-2 text-base font-bold text-on-surface">
              <span class="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-primary text-xs font-bold text-on-primary">CMS</span>
              <span>YaArticle Studio</span>
            </.link>
            <nav class="flex items-center gap-1 text-sm">
              <.link navigate="/admin" class="rounded-lg px-3 py-1.5 text-on-surface-variant hover:bg-surface-container-high">
                文章管理
              </.link>
              <.link navigate="/admin/posts/new" class="rounded-lg bg-primary-container/60 px-3 py-1.5 font-medium text-on-primary-container">
                + 新建文章
              </.link>
              <.link navigate="/" class="rounded-lg px-3 py-1.5 text-on-surface-variant hover:bg-surface-container-high">
                查看前台 ↗
              </.link>
            </nav>
          </div>

          <div class="flex items-center gap-3">
            <.theme_toggle id="admin-theme-toggle" />
            <form action="/admin/logout" method="post" class="inline">
              <input type="hidden" name="_csrf_token" value={get_csrf_token()} />
              <input type="hidden" name="_method" value="delete" />
              <button type="submit" class="fluent-btn rounded-lg bg-surface-container-high px-3 py-1 text-xs text-on-surface-variant">
                退出登录
              </button>
            </form>
          </div>
        </div>
      </header>

      <main class="mx-auto w-full max-w-6xl flex-1 px-4 py-6">
        <%= @inner_content %>
      </main>
    </div>
    """
  end
end
