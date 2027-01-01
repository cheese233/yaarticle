defmodule ArticleWeb.AdminLive.Editor do
  @moduledoc """
  Livebook-style WYSIWYG Cell Editor for creating & editing Markdown + HEEx posts.

  - **Markdown Cells**: Click to edit inline; click Done to flip back to rendered preview.
  - **Component (HEEx) Cells**: Visual form for `<.callout>`, `<.like_button>`, `<.elixir_repl>` + live preview.
  - **Code Cells**: Language selector + syntax-highlighted preview + inline runnable Elixir preview.
  - **Raw Markdown Toggle**: Switch seamlessly between Livebook Cells and raw Markdown source.
  - **Image Uploads**: LiveView uploads stored directly as CouchDB document attachments.
  """

  use Phoenix.LiveView

  alias Article.{Cells, Markdown, Post, Store}
  import ArticleWeb.Components.UI

  @impl true
  def mount(params, _session, socket) do
    {post, is_new} =
      case params do
        %{"slug" => slug} ->
          case Store.get_post(slug) do
            {:ok, existing} -> {existing, false}
            _ -> {%Post{id: slug, title: "", status: "draft", body: ""}, true}
          end

        _ ->
          {%Post{id: "", title: "", summary: "", tags: [], status: "draft", body: ""}, true}
      end

    cells = Cells.parse(post.body)

    {:ok,
     socket
     |> assign(:page_title, if(is_new, do: "新建文章", else: "编辑: #{post.title}"))
     |> assign(:is_new, is_new)
     |> assign(:post, post)
     |> assign(:slug_input, post.id || "")
     |> assign(:title_input, post.title || "")
     |> assign(:summary_input, post.summary || "")
     |> assign(:tags_input, Enum.join(post.tags || [], ", "))
     |> assign(:status_input, post.status || "draft")
     |> assign(:cells, cells)
     |> assign(:mode, :cells)
     |> assign(:raw_body, Cells.serialize(cells))
     |> assign(:notice, nil)
     |> allow_upload(:image, accept: ~w(.jpg .jpeg .png .gif .webp), max_entries: 3, max_file_size: 5_000_000)}
  end

  @impl true
  def handle_event("update_meta", params, socket) do
    title = Map.get(params, "title", socket.assigns.title_input)
    slug =
      case Map.get(params, "slug", socket.assigns.slug_input) do
        "" when socket.assigns.is_new -> Post.slugify(title)
        other -> other
      end

    {:noreply,
     socket
     |> assign(:title_input, title)
     |> assign(:slug_input, slug)
     |> assign(:summary_input, Map.get(params, "summary", socket.assigns.summary_input))
     |> assign(:tags_input, Map.get(params, "tags", socket.assigns.tags_input))
     |> assign(:status_input, Map.get(params, "status", socket.assigns.status_input))}
  end

  def handle_event("toggle_mode", %{"mode" => "raw"}, socket) do
    {:noreply,
     socket
     |> assign(:mode, :raw)
     |> assign(:raw_body, Cells.serialize(socket.assigns.cells))}
  end

  def handle_event("toggle_mode", %{"mode" => "cells"}, socket) do
    {:noreply,
     socket
     |> assign(:mode, :cells)
     |> assign(:cells, Cells.parse(socket.assigns.raw_body))}
  end

  def handle_event("update_raw", %{"body" => body}, socket) do
    {:noreply, assign(socket, :raw_body, body)}
  end

  def handle_event("edit_cell", %{"id" => id}, socket) do
    cells =
      Enum.map(socket.assigns.cells, fn c ->
        if c.id == id, do: %{c | editing: true}, else: c
      end)

    {:noreply, assign(socket, :cells, cells)}
  end

  def handle_event("done_cell", %{"id" => id}, socket) do
    cells =
      Enum.map(socket.assigns.cells, fn c ->
        if c.id == id, do: %{c | editing: false}, else: c
      end)

    {:noreply, assign(socket, :cells, cells)}
  end

  def handle_event("update_cell", %{"cell_id" => id} = params, socket) do
    cells =
      Enum.map(socket.assigns.cells, fn c ->
        if c.id == id do
          attrs =
            case c.component do
              "callout" ->
                %{
                  "type" => Map.get(params, "attr_type", c.attrs["type"] || "tip"),
                  "title" => Map.get(params, "attr_title", c.attrs["title"] || "")
                }

              "like_button" ->
                %{"slug" => Map.get(params, "attr_slug", c.attrs["slug"] || socket.assigns.slug_input)}

              "elixir_repl" ->
                %{"initial_code" => Map.get(params, "attr_initial_code", c.attrs["initial_code"] || "")}

              _ ->
                c.attrs
            end

          %{
            c
            | content: Map.get(params, "content", c.content),
              lang: Map.get(params, "lang", c.lang),
              attrs: attrs
          }
        else
          c
        end
      end)

    {:noreply, assign(socket, :cells, cells)}
  end

  def handle_event("add_cell", %{"kind" => kind, "after" => after_idx} = params, socket) do
    idx = String.to_integer(after_idx)

    new_cell =
      case kind do
        "markdown" -> Cells.new_cell("markdown", "", true)
        "code" -> Cells.new_cell("code", "# Elixir code\n", true)
        "component" -> Cells.new_cell("component", Map.get(params, "component", "callout"), true)
      end

    cells = List.insert_at(socket.assigns.cells, idx + 1, new_cell)
    {:noreply, assign(socket, :cells, cells)}
  end

  def handle_event("move_cell", %{"idx" => idx_str, "dir" => dir}, socket) do
    idx = String.to_integer(idx_str)
    cells = socket.assigns.cells
    target = if dir == "up", do: idx - 1, else: idx + 1

    if target >= 0 and target < length(cells) do
      a = Enum.at(cells, idx)
      b = Enum.at(cells, target)
      updated = cells |> List.replace_at(idx, b) |> List.replace_at(target, a)
      {:noreply, assign(socket, :cells, updated)}
    else
      {:noreply, socket}
    end
  end

  def handle_event("delete_cell", %{"id" => id}, socket) do
    cells =
      socket.assigns.cells
      |> Enum.reject(&(&1.id == id))
      |> case do
        [] -> [Cells.new_cell("markdown", "", true)]
        list -> list
      end

    {:noreply, assign(socket, :cells, cells)}
  end

  def handle_event("validate_upload", _params, socket), do: {:noreply, socket}

  def handle_event("upload_image", _params, socket) do
    slug = ensure_slug(socket)

    uploaded_urls =
      consume_uploaded_entries(socket, :image, fn %{path: path}, entry ->
        bin = File.read!(path)
        {:ok, url} = Store.put_attachment(slug, entry.client_name, entry.client_type, bin)
        {:ok, url}
      end)

    new_cells =
      Enum.map(uploaded_urls, fn url ->
        Cells.new_cell("markdown", "![image](#{url})", false)
      end)

    {:noreply,
     socket
     |> assign(:cells, socket.assigns.cells ++ new_cells)
     |> assign(:notice, "已上传 #{length(uploaded_urls)} 张图片并插入文章")}
  end

  def handle_event("save", %{"status" => status}, socket) do
    slug = ensure_slug(socket)

    body =
      case socket.assigns.mode do
        :raw -> socket.assigns.raw_body
        :cells -> Cells.serialize(socket.assigns.cells)
      end

    tags =
      socket.assigns.tags_input
      |> String.split([",", "，"], trim: true)
      |> Enum.map(&String.trim/1)
      |> Enum.reject(&(&1 == ""))
      |> Enum.uniq()

    post = %{
      socket.assigns.post
      | id: slug,
        title: if(socket.assigns.title_input == "", do: "未命名文章", else: socket.assigns.title_input),
        summary: socket.assigns.summary_input,
        tags: tags,
        status: status,
        body: body
    }

    case Store.save_post(post) do
      {:ok, saved} ->
        {:noreply,
         socket
         |> assign(:post, saved)
         |> assign(:is_new, false)
         |> assign(:slug_input, saved.id)
         |> assign(:status_input, saved.status)
         |> assign(:raw_body, saved.body)
         |> assign(:notice, "已保存（#{if saved.status == "published", do: "已发布", else: "草稿"}）")}

      {:error, reason} ->
        {:noreply, assign(socket, :notice, "保存失败: #{inspect(reason)}")}
    end
  end

  defp ensure_slug(socket) do
    case String.trim(socket.assigns.slug_input) do
      "" -> Post.slugify(socket.assigns.title_input)
      s -> Post.slugify(s)
    end
  end

  defp preview_cell_html(cell) do
    cell
    |> then(&Cells.serialize([&1]))
    |> Markdown.render()
    |> Map.get(:html)
  end

  @impl true
  def render(assigns) do
    ~H"""
    <!-- Sticky Tokamak Frost Editor Command Bar -->
    <div class="mat-frost sticky top-14 z-30 -mx-4 mb-6 border-b px-4 py-3 sm:-mx-6 sm:px-6">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div class="flex items-center gap-2.5">
          <.link navigate="/admin" class="fui-Button fui-Button--subtle fui-Button--small -ml-2">
            <.f_icon name="arrow_left" class="h-3.5 w-3.5" />
            <span>列表</span>
          </.link>
          <span class="h-4 w-px bg-outline-variant/50"></span>
          <h1 class="text-sm font-semibold text-on-surface">
            <%= if @is_new, do: "新建文章", else: @title_input %>
          </h1>
          <.f_badge appearance={if @status_input == "published", do: "tint", else: "subtle"}>
            <%= if @status_input == "published", do: "已发布", else: "草稿" %>
          </.f_badge>
          <.f_badge :if={@notice} appearance="brand"><%= @notice %></.f_badge>
        </div>

        <div class="flex flex-wrap items-center gap-2">
          <div class="fui-Segmented">
            <button type="button" phx-click="toggle_mode" phx-value-mode="cells" data-active={to_string(@mode == :cells)} class="fui-Segmented__item">
              Livebook Cells
            </button>
            <button type="button" phx-click="toggle_mode" phx-value-mode="raw" data-active={to_string(@mode == :raw)} class="fui-Segmented__item">
              Raw Markdown
            </button>
          </div>

          <.f_button variant="secondary" size="small" phx-click="save" phx-value-status="draft">
            保存草稿
          </.f_button>
          <.f_button variant="primary" size="small" phx-click="save" phx-value-status="published">
            发布文章
          </.f_button>
          <.link :if={not @is_new} navigate={"/posts/#{@post.id}"} class="fui-Button fui-Button--tonal fui-Button--small">
            预览 ↗
          </.link>
        </div>
      </div>
    </div>

    <!-- 2-Column Studio Workspace: Livebook Canvas + Right Inspector Sidebar -->
    <div class="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_310px]">
      <!-- Main Editor Canvas -->
      <div class="min-w-0">
        <!-- Livebook-Style WYSIWYG Cells Mode -->
        <div :if={@mode == :cells} class="space-y-3">
          <div :for={{cell, idx} <- Enum.with_index(@cells)} class="group">
            <div class="fui-Card !p-4">
              <div class="flex items-center justify-between text-xs text-on-surface-variant">
                <.f_badge appearance="secondary" shape="rounded">
                  <%= cell.type %><%= if cell.component != "", do: " · <.#{cell.component}>" %><%= if cell.lang != "", do: " · #{cell.lang}" %>
                </.f_badge>
                <div class="flex items-center gap-1">
                  <.f_button :if={not cell.editing} variant="subtle" size="small" phx-click="edit_cell" phx-value-id={cell.id}>
                    编辑
                  </.f_button>
                  <.f_button :if={cell.editing} variant="tonal" size="small" phx-click="done_cell" phx-value-id={cell.id}>
                    完成预览
                  </.f_button>
                  <.f_button variant="subtle" size="small" phx-click="move_cell" phx-value-idx={idx} phx-value-dir="up">↑</.f_button>
                  <.f_button variant="subtle" size="small" phx-click="move_cell" phx-value-idx={idx} phx-value-dir="down">↓</.f_button>
                  <.f_button variant="danger" size="small" phx-click="delete_cell" phx-value-id={cell.id}>✕</.f_button>
                </div>
              </div>

              <!-- Editing Form -->
              <form :if={cell.editing} id={"cell-form-#{cell.id}"} phx-change="update_cell" class="space-y-2.5">
                <input type="hidden" name="cell_id" value={cell.id} />

                <div :if={cell.type == "code"} class="flex items-center gap-2">
                  <label class="text-xs font-medium text-on-surface-variant">语言:</label>
                  <div class="fui-Input !w-auto">
                    <select name="lang" class="fui-Input__input !py-1 text-xs">
                      <option value="elixir" selected={cell.lang == "elixir"}>elixir</option>
                      <option value="heex" selected={cell.lang == "heex"}>heex</option>
                      <option value="bash" selected={cell.lang == "bash"}>bash</option>
                      <option value="json" selected={cell.lang == "json"}>json</option>
                    </select>
                  </div>
                </div>

                <div :if={cell.type == "component" and cell.component == "callout"} class="grid gap-2 sm:grid-cols-2">
                  <div class="fui-Input">
                    <select name="attr_type" class="fui-Input__input text-xs">
                      <option value="tip" selected={cell.attrs["type"] == "tip"}>tip</option>
                      <option value="info" selected={cell.attrs["type"] == "info"}>info</option>
                      <option value="warning" selected={cell.attrs["type"] == "warning"}>warning</option>
                    </select>
                  </div>
                  <.f_input name="attr_title" value={cell.attrs["title"] || ""} placeholder="Callout 标题" input_class="text-xs" />
                </div>

                <div :if={cell.type == "component" and cell.component == "like_button"}>
                  <.f_input name="attr_slug" value={cell.attrs["slug"] || @slug_input} placeholder="文章 Slug" input_class="font-mono text-xs" />
                </div>

                <div :if={cell.type == "component" and cell.component == "elixir_repl"}>
                  <.f_textarea name="attr_initial_code" value={cell.attrs["initial_code"] || ""} rows={3} placeholder="初始 Elixir 代码..." input_class="font-mono text-xs" />
                </div>

                <.f_textarea
                  :if={cell.type in ["markdown", "code"] or cell.component == "callout"}
                  name="content"
                  value={cell.content}
                  rows={max(3, length(String.split(cell.content, "\n")) + 1)}
                  placeholder={if cell.type == "markdown", do: "输入 Markdown 内容...", else: "输入代码..."}
                  input_class="font-mono text-xs"
                />
              </form>

              <!-- WYSIWYG Rendered Preview (click to edit!) -->
              <div
                :if={not cell.editing}
                phx-click="edit_cell"
                phx-value-id={cell.id}
                class="article-prose cursor-text rounded-md p-2 transition hover:bg-surface-container-low"
              >
                <%= Phoenix.HTML.raw(preview_cell_html(cell)) %>
              </div>
            </div>

            <!-- Between-cell insert bar (Livebook style) -->
            <div class="mt-2 flex flex-wrap items-center justify-center gap-1.5 opacity-75 transition group-hover:opacity-100">
              <.f_button variant="subtle" size="small" phx-click="add_cell" phx-value-kind="markdown" phx-value-after={idx}>+ Markdown</.f_button>
              <.f_button variant="subtle" size="small" phx-click="add_cell" phx-value-kind="code" phx-value-after={idx}>+ Code</.f_button>
              <.f_button variant="tonal" size="small" phx-click="add_cell" phx-value-kind="component" phx-value-component="callout" phx-value-after={idx}>+ Callout</.f_button>
              <.f_button variant="tonal" size="small" phx-click="add_cell" phx-value-kind="component" phx-value-component="elixir_repl" phx-value-after={idx}>+ Elixir REPL</.f_button>
              <.f_button variant="tonal" size="small" phx-click="add_cell" phx-value-kind="component" phx-value-component="like_button" phx-value-after={idx}>+ Like Button</.f_button>
            </div>
          </div>
        </div>

        <!-- Raw Markdown Mode -->
        <div :if={@mode == :raw} class="grid gap-4 lg:grid-cols-2">
          <form id="editor-raw-form" phx-change="update_raw" class="fui-Card !p-4">
            <div class="text-xs font-semibold text-on-surface-variant">Raw Markdown + HEEx</div>
            <.f_textarea name="body" value={@raw_body} rows={22} input_class="font-mono text-xs" />
          </form>
          <div class="fui-Card article-prose !p-5">
            <div class="text-xs font-semibold text-on-surface-variant">实时预览</div>
            <%= Phoenix.HTML.raw(Markdown.render(@raw_body).html) %>
          </div>
        </div>
      </div>

      <!-- Right Tokamak Inspector Sidebar: Metadata + Attachments -->
      <aside class="space-y-4 xl:sticky xl:top-32">
        <form id="editor-meta-form" phx-change="update_meta" class="mat-well rounded-lg p-4 space-y-3.5">
          <div class="text-xs font-semibold uppercase tracking-wider text-on-surface-variant">
            文章元数据
          </div>
          <div>
            <label class="mb-1 block text-xs font-medium text-on-surface-variant">标题</label>
            <.f_input name="title" value={@title_input} placeholder="输入文章标题..." input_class="font-semibold" />
          </div>
          <div>
            <label class="mb-1 block text-xs font-medium text-on-surface-variant">Slug（URL 路径）</label>
            <.f_input name="slug" value={@slug_input} placeholder="auto-generated-slug" input_class="font-mono text-xs" />
          </div>
          <div>
            <label class="mb-1 block text-xs font-medium text-on-surface-variant">摘要</label>
            <.f_textarea name="summary" value={@summary_input} rows={3} placeholder="一句话简介..." input_class="text-xs" />
          </div>
          <div>
            <label class="mb-1 block text-xs font-medium text-on-surface-variant">标签（逗号分隔）</label>
            <.f_input name="tags" value={@tags_input} placeholder="elixir, phoenix, beamjs" input_class="text-xs" />
          </div>
        </form>

        <form id="editor-upload-form" phx-submit="upload_image" phx-change="validate_upload" class="fui-Card fui-Card--subtle !p-4">
          <div class="text-xs font-semibold text-on-surface">文章配图附件</div>
          <p class="text-xs text-on-surface-variant">直存 CouchDB Attachment，上传后自动追加为 Markdown 图片块。</p>
          <.live_file_input upload={@uploads.image} class="text-xs" />
          <.f_button variant="tonal" size="small" type="submit" class="w-full">
            上传并插入图片
          </.f_button>
        </form>
      </aside>
    </div>
    """
  end
end
