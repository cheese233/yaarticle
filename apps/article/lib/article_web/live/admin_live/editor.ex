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
    <div class="mb-5 flex flex-wrap items-center justify-between gap-3">
      <div class="flex items-center gap-3">
        <h1 class="text-xl font-bold text-on-surface">
          <%= if @is_new, do: "新建文章", else: "编辑文章" %>
        </h1>
        <span :if={@notice} class="rounded-full bg-primary-container px-3 py-0.5 text-xs font-medium text-on-primary-container">
          <%= @notice %>
        </span>
      </div>

      <div class="flex flex-wrap items-center gap-2">
        <div class="mat-well inline-flex rounded-lg p-0.5 text-xs">
          <button
            type="button"
            phx-click="toggle_mode"
            phx-value-mode="cells"
            class={["rounded-md px-2.5 py-1", if(@mode == :cells, do: "bg-primary text-on-primary font-medium", else: "text-on-surface-variant")]}
          >
            Livebook Cells
          </button>
          <button
            type="button"
            phx-click="toggle_mode"
            phx-value-mode="raw"
            class={["rounded-md px-2.5 py-1", if(@mode == :raw, do: "bg-primary text-on-primary font-medium", else: "text-on-surface-variant")]}
          >
            Raw Markdown
          </button>
        </div>

        <button
          type="button"
          phx-click="save"
          phx-value-status="draft"
          class="fluent-btn rounded-lg bg-surface-container-high px-3.5 py-1.5 text-xs font-medium text-on-surface"
        >
          保存草稿
        </button>
        <button
          type="button"
          phx-click="save"
          phx-value-status="published"
          class="fluent-btn rounded-lg bg-primary px-4 py-1.5 text-xs font-semibold text-on-primary"
        >
          发布文章
        </button>
        <.link
          :if={not @is_new}
          navigate={"/posts/#{@post.id}"}
          class="fluent-btn rounded-lg bg-secondary-container/70 px-3 py-1.5 text-xs text-on-secondary-container"
        >
          预览页面 ↗
        </.link>
      </div>
    </div>

    <!-- Article Metadata Bar -->
    <form id="editor-meta-form" phx-change="update_meta" class="mat-well mb-6 grid gap-3 rounded-2xl p-4 md:grid-cols-2">
      <div>
        <label class="mb-1 block text-xs text-on-surface-variant">标题</label>
        <input type="text" name="title" value={@title_input} placeholder="输入文章标题..." class="fluent-input w-full rounded-lg px-3 py-2 text-sm font-semibold" />
      </div>
      <div>
        <label class="mb-1 block text-xs text-on-surface-variant">Slug（URL 路径）</label>
        <input type="text" name="slug" value={@slug_input} placeholder="auto-generated-slug" class="fluent-input w-full rounded-lg px-3 py-2 font-mono text-sm" />
      </div>
      <div>
        <label class="mb-1 block text-xs text-on-surface-variant">摘要</label>
        <input type="text" name="summary" value={@summary_input} placeholder="一句话简介..." class="fluent-input w-full rounded-lg px-3 py-2 text-sm" />
      </div>
      <div>
        <label class="mb-1 block text-xs text-on-surface-variant">标签（逗号分隔）</label>
        <input type="text" name="tags" value={@tags_input} placeholder="elixir, phoenix, beamjs" class="fluent-input w-full rounded-lg px-3 py-2 text-sm" />
      </div>
    </form>

    <!-- Livebook-Style WYSIWYG Cells Mode -->
    <div :if={@mode == :cells} class="space-y-3">
      <div :for={{cell, idx} <- Enum.with_index(@cells)} class="group">
        <div class="mat-well rounded-2xl p-4 transition hover:border-primary/40">
          <div class="mb-2 flex items-center justify-between text-xs text-on-surface-variant">
            <span class="font-mono font-semibold uppercase text-primary">
              <%= cell.type %><%= if cell.component != "", do: " · <.#{cell.component}>" %><%= if cell.lang != "", do: " · #{cell.lang}" %>
            </span>
            <div class="flex items-center gap-1.5">
              <button
                :if={not cell.editing}
                type="button"
                phx-click="edit_cell"
                phx-value-id={cell.id}
                class="rounded-md bg-surface-container-high px-2 py-0.5 hover:text-on-surface"
              >
                编辑
              </button>
              <button
                :if={cell.editing}
                type="button"
                phx-click="done_cell"
                phx-value-id={cell.id}
                class="rounded-md bg-primary-container px-2 py-0.5 font-medium text-on-primary-container"
              >
                完成预览
              </button>
              <button type="button" phx-click="move_cell" phx-value-idx={idx} phx-value-dir="up" class="rounded-md px-1.5 py-0.5 hover:bg-surface-container-high">↑</button>
              <button type="button" phx-click="move_cell" phx-value-idx={idx} phx-value-dir="down" class="rounded-md px-1.5 py-0.5 hover:bg-surface-container-high">↓</button>
              <button type="button" phx-click="delete_cell" phx-value-id={cell.id} class="rounded-md px-1.5 py-0.5 text-tertiary hover:bg-tertiary-container/40">✕</button>
            </div>
          </div>

          <!-- Editing Form -->
          <form :if={cell.editing} id={"cell-form-#{cell.id}"} phx-change="update_cell" class="space-y-2">
            <input type="hidden" name="cell_id" value={cell.id} />

            <div :if={cell.type == "code"} class="flex items-center gap-2">
              <label class="text-xs text-on-surface-variant">语言:</label>
              <select name="lang" class="fluent-input rounded-md px-2 py-1 text-xs">
                <option value="elixir" selected={cell.lang == "elixir"}>elixir</option>
                <option value="heex" selected={cell.lang == "heex"}>heex</option>
                <option value="bash" selected={cell.lang == "bash"}>bash</option>
                <option value="json" selected={cell.lang == "json"}>json</option>
              </select>
            </div>

            <div :if={cell.type == "component" and cell.component == "callout"} class="grid gap-2 sm:grid-cols-2">
              <select name="attr_type" class="fluent-input rounded-lg px-2.5 py-1.5 text-xs">
                <option value="tip" selected={cell.attrs["type"] == "tip"}>tip</option>
                <option value="info" selected={cell.attrs["type"] == "info"}>info</option>
                <option value="warning" selected={cell.attrs["type"] == "warning"}>warning</option>
              </select>
              <input type="text" name="attr_title" value={cell.attrs["title"] || ""} placeholder="Callout 标题" class="fluent-input rounded-lg px-2.5 py-1.5 text-xs" />
            </div>

            <div :if={cell.type == "component" and cell.component == "like_button"}>
              <input type="text" name="attr_slug" value={cell.attrs["slug"] || @slug_input} placeholder="文章 Slug" class="fluent-input w-full rounded-lg px-2.5 py-1.5 font-mono text-xs" />
            </div>

            <div :if={cell.type == "component" and cell.component == "elixir_repl"}>
              <textarea name="attr_initial_code" rows="3" class="fluent-input w-full rounded-lg p-2.5 font-mono text-xs" placeholder="初始 Elixir 代码..."><%= cell.attrs["initial_code"] || "" %></textarea>
            </div>

            <textarea
              :if={cell.type in ["markdown", "code"] or cell.component == "callout"}
              name="content"
              rows={max(3, length(String.split(cell.content, "\n")) + 1)}
              class="fluent-input w-full rounded-lg p-3 font-mono text-sm"
              placeholder={if cell.type == "markdown", do: "输入 Markdown 内容...", else: "输入代码..."}
            ><%= cell.content %></textarea>
          </form>

          <!-- WYSIWYG Rendered Preview (click to edit!) -->
          <div
            :if={not cell.editing}
            phx-click="edit_cell"
            phx-value-id={cell.id}
            class="article-prose cursor-text rounded-xl p-2 transition hover:bg-surface-container-high/30"
          >
            <%= Phoenix.HTML.raw(preview_cell_html(cell)) %>
          </div>
        </div>

        <!-- Between-cell insert bar (Livebook style) -->
        <div class="mt-2 flex flex-wrap items-center justify-center gap-2 opacity-70 transition group-hover:opacity-100">
          <button type="button" phx-click="add_cell" phx-value-kind="markdown" phx-value-after={idx} class="rounded-full bg-surface-container-high px-3 py-1 text-xs text-on-surface-variant hover:text-on-surface">
            + Markdown
          </button>
          <button type="button" phx-click="add_cell" phx-value-kind="code" phx-value-after={idx} class="rounded-full bg-surface-container-high px-3 py-1 text-xs text-on-surface-variant hover:text-on-surface">
            + Code
          </button>
          <button type="button" phx-click="add_cell" phx-value-kind="component" phx-value-component="callout" phx-value-after={idx} class="rounded-full bg-primary-container/60 px-3 py-1 text-xs text-on-primary-container">
            + Callout
          </button>
          <button type="button" phx-click="add_cell" phx-value-kind="component" phx-value-component="elixir_repl" phx-value-after={idx} class="rounded-full bg-primary-container/60 px-3 py-1 text-xs text-on-primary-container">
            + Elixir REPL
          </button>
          <button type="button" phx-click="add_cell" phx-value-kind="component" phx-value-component="like_button" phx-value-after={idx} class="rounded-full bg-primary-container/60 px-3 py-1 text-xs text-on-primary-container">
            + Like Button
          </button>
        </div>
      </div>
    </div>

    <!-- Raw Markdown Mode -->
    <div :if={@mode == :raw} class="grid gap-4 lg:grid-cols-2">
      <form id="editor-raw-form" phx-change="update_raw" class="mat-well rounded-2xl p-4">
        <div class="mb-2 text-xs font-semibold text-on-surface-variant">Raw Markdown + HEEx</div>
        <textarea name="body" rows="22" class="fluent-input w-full rounded-xl p-3 font-mono text-sm"><%= @raw_body %></textarea>
      </form>
      <div class="mat-well article-prose rounded-2xl p-5">
        <div class="mb-2 text-xs font-semibold text-on-surface-variant">实时预览</div>
        <%= Phoenix.HTML.raw(Markdown.render(@raw_body).html) %>
      </div>
    </div>

    <!-- Image Attachment Upload (CouchDB Attachment) -->
    <form id="editor-upload-form" phx-submit="upload_image" phx-change="validate_upload" class="mat-well mt-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl p-4">
      <div class="text-xs text-on-surface-variant">
        <span class="font-semibold text-on-surface">文章配图附件</span>（直存 CouchDB Attachment）
      </div>
      <div class="flex items-center gap-3">
        <.live_file_input upload={@uploads.image} class="text-xs" />
        <button type="submit" class="fluent-btn rounded-lg bg-secondary-container px-3 py-1.5 text-xs font-medium text-on-secondary-container">
          上传并插入
        </button>
      </div>
    </form>
    """
  end
end
