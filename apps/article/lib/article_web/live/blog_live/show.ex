defmodule ArticleWeb.BlogLive.Show do
  use Phoenix.LiveView

  alias Article.{Markdown, Store}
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
    <div class="grid gap-8 lg:grid-cols-[minmax(0,1fr)_220px]">
      <article class="min-w-0">
        <div class="mb-6">
          <.link navigate="/" class="mb-4 inline-flex items-center gap-1 text-xs text-on-surface-variant hover:text-primary">
            ← 返回文章列表
          </.link>
          <h1 class="mb-3 text-3xl font-bold tracking-tight text-on-surface md:text-4xl">
            <%= @post.title %>
          </h1>
          <div class="flex flex-wrap items-center gap-3 text-xs text-on-surface-variant">
            <span>发布于 <%= String.slice(@post.published_at || @post.updated_at || "", 0, 10) %></span>
            <span>·</span>
            <span>约 <%= @rendered.reading_time %> 分钟阅读</span>
            <div class="flex flex-wrap gap-1.5">
              <span
                :for={tag <- @post.tags}
                class="rounded-md bg-secondary-container/60 px-2 py-0.5 text-on-secondary-container"
              >
                #<%= tag %>
              </span>
            </div>
          </div>
        </div>

        <div class="article-prose mat-well rounded-2xl p-6 md:p-8">
          <%= Phoenix.HTML.raw(@rendered.html) %>
        </div>

        <.article_enhancer id={"enhancer-#{@post.id}"} />
      </article>

      <aside :if={@rendered.toc != []} class="hidden lg:block">
        <div class="mat-frost sticky top-20 rounded-2xl p-4">
          <div class="mb-3 text-xs font-semibold uppercase tracking-wider text-on-surface-variant">
            目录
          </div>
          <nav class="space-y-1.5 text-xs">
            <a
              :for={item <- @rendered.toc}
              href={"##{item.id}"}
              class={[
                "block rounded-md px-2 py-1 text-on-surface-variant transition hover:bg-surface-container-high hover:text-on-surface",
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
