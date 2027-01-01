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
    <div class="grid gap-6 lg:grid-cols-[minmax(0,1fr)_224px]">
      <article class="min-w-0">
        <div class="mb-5">
          <.link navigate="/" class="fui-Button fui-Button--subtle fui-Button--small mb-3 -ml-2">
            <.f_icon name="arrow_left" class="h-3.5 w-3.5" />
            <span>返回文章列表</span>
          </.link>

          <h1 class="text-2xl font-bold tracking-tight text-on-surface md:text-3xl">
            <%= @post.title %>
          </h1>

          <div class="mt-3 flex flex-wrap items-center gap-2.5 text-xs text-on-surface-variant">
            <span>发布于 <%= String.slice(@post.published_at || @post.updated_at || "", 0, 10) %></span>
            <span>·</span>
            <span>约 <%= @rendered.reading_time %> 分钟阅读</span>
            <div class="flex flex-wrap gap-1.5">
              <.f_badge :for={tag <- @post.tags} appearance="secondary" shape="rounded">
                #<%= tag %>
              </.f_badge>
            </div>
          </div>
        </div>

        <div class="fui-Card article-prose !p-6 md:!p-8">
          <%= Phoenix.HTML.raw(@rendered.html) %>
        </div>

        <.article_enhancer id={"enhancer-#{@post.id}"} />
      </article>

      <aside :if={@rendered.toc != []} class="hidden lg:block">
        <div class="mat-frost sticky top-20 rounded-lg border p-3.5">
          <div class="mb-2.5 px-2 text-xs font-semibold uppercase tracking-wider text-on-surface-variant">
            目录导航
          </div>
          <nav class="space-y-0.5 text-xs">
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
