defmodule ArticleWeb.BlogLive.Show do
  use Phoenix.LiveView

  alias Article.{Markdown, Store}
  import ArticleWeb.Components.UI
  import ArticleWeb.Components.ArticleEnhancer

  @impl true
  def mount(%{"slug" => slug}, _session, socket) do
    case Store.get_post(slug) do
      {:ok, post} ->
        rendered = Markdown.render_post(post)

        json_ld =
          Jason.encode!(%{
            "@context" => "https://schema.org",
            "@type" => "BlogPosting",
            "headline" => post.title,
            "description" => post.summary,
            "datePublished" => post.published_at || post.updated_at,
            "dateModified" => post.updated_at
          })

        {:ok,
         socket
         |> assign(:post, post)
         |> assign(:rendered, rendered)
         |> assign(:page_title, post.title)
         |> assign(:meta_description, post.summary)
         |> assign(:og_type, "article")
         |> assign(:json_ld, json_ld)}

      {:error, :not_found} ->
        {:ok,
         socket
         |> put_flash(:error, "文章不存在")
         |> push_navigate(to: "/")}
    end
  end

  @impl true
  def render(assigns) do
    ~H"""
    <!-- Editorial Reading Header directly on Tokamak Pastel -->
    <header class="mb-7 border-b border-outline-variant/35 pb-6">
      <div class="mb-4 flex flex-wrap items-center justify-between gap-2">
        <.link navigate="/" class="fui-Button fui-Button--subtle fui-Button--small -ml-2">
          <.f_icon name="arrow_left" class="h-3.5 w-3.5" />
          <span>返回文章列表</span>
        </.link>

        <.link navigate={"/admin/posts/#{@post.id}/edit"} class="fui-Button fui-Button--subtle fui-Button--small">
          在 Studio 中编辑
        </.link>
      </div>

      <div class="mb-3 flex flex-wrap gap-1.5">
        <.f_badge :for={tag <- @post.tags} appearance="tint" shape="rounded">
          #<%= tag %>
        </.f_badge>
      </div>

      <h1 class="max-w-3xl text-2xl font-bold tracking-tight text-on-surface md:text-4xl">
        <%= @post.title %>
      </h1>

      <p :if={@post.summary != ""} class="mt-3 max-w-3xl text-sm leading-relaxed text-on-surface-variant md:text-base">
        <%= @post.summary %>
      </p>

      <div class="mt-4 flex flex-wrap items-center gap-3 text-xs text-on-surface-variant">
        <span>发布于 <%= String.slice(@post.published_at || @post.updated_at || "", 0, 10) %></span>
        <span>·</span>
        <span>约 <%= @rendered.reading_time %> 分钟阅读</span>
        <span>·</span>
        <span class="inline-flex items-center gap-1">
          <.f_icon name="heart" class="h-3.5 w-3.5 text-primary" />
          <%= @post.likes || 0 %> 赞同
        </span>
      </div>
    </header>

    <!-- 2-Column Reading Surface + Sticky Frost TOC -->
    <div class="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_240px]">
      <article class="min-w-0 space-y-5">
        <div class="fui-Card article-prose !p-6 md:!p-10">
          <%= Phoenix.HTML.raw(@rendered.html) %>
        </div>

        <div class="mat-well flex flex-wrap items-center justify-between gap-3 rounded-lg px-4 py-3 text-xs">
          <div class="text-on-surface-variant">
            觉得有启发？欢迎点击上方点赞或在 Elixir REPL 中直接试运行代码。
          </div>
          <.link navigate="/" class="fui-Button fui-Button--tonal fui-Button--small">
            浏览更多文章 →
          </.link>
        </div>

        <.article_enhancer id={"enhancer-#{@post.id}"} />
      </article>

      <aside :if={@rendered.toc != []} class="hidden lg:block lg:sticky lg:top-20">
        <div class="mat-frost rounded-lg border p-4">
          <div class="mb-2.5 text-xs font-semibold uppercase tracking-wider text-on-surface-variant">
            目录导航
          </div>
          <nav class="space-y-0.5 border-l border-outline-variant/40 pl-2.5 text-xs">
            <a
              :for={item <- @rendered.toc}
              href={"##{item.id}"}
              class={[
                "block rounded-md px-2 py-1.5 text-on-surface-variant no-underline transition hover:bg-surface-container-high hover:text-on-surface",
                if(item.level == 3, do: "pl-4", else: "")
              ]}
            >
              <%= item.text %>
            </a>
          </nav>
        </div>
      </aside>
    </div>
    """
  end
end
