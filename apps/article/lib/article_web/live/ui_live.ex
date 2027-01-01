defmodule ArticleWeb.UiLive do
  @moduledoc """
  Live component library showcase (`/ui`) demonstrating Material 3 v0.192 tonal
  color roles, KDE Tokamak 4-layer materials, Microsoft Fluent UI 2 v9 controls,
  and live BeamJS islands.
  """

  use Phoenix.LiveView

  import ArticleWeb.Components.UI
  import ArticleWeb.Components.LikeButton
  import ArticleWeb.Components.ElixirRepl

  @impl true
  def mount(_params, _session, socket) do
    {:ok,
     socket
     |> assign(:page_title, "UI 组件库")
     |> assign(:active_tab, "components")
     |> assign(:selected_tags, ["fluent-2", "material-3"])}
  end

  @impl true
  def handle_event("select_tab", %{"tab" => tab}, socket) do
    {:noreply, assign(socket, :active_tab, tab)}
  end

  def handle_event("toggle_tag", %{"tag" => tag}, socket) do
    tags = socket.assigns.selected_tags
    next = if tag in tags, do: List.delete(tags, tag), else: [tag | tags]
    {:noreply, assign(socket, :selected_tags, next)}
  end

  @impl true
  def render(assigns) do
    ~H"""
    <div class="space-y-8">
      <!-- Page Header -->
      <section class="fui-Card">
        <div class="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div class="mb-2 flex flex-wrap items-center gap-2">
              <.f_badge appearance="tint">Material 3 v0.192</.f_badge>
              <.f_badge appearance="secondary">Fluent UI 2 v9</.f_badge>
              <.f_badge appearance="outline">KDE Tokamak</.f_badge>
            </div>
            <h1 class="text-2xl font-bold tracking-tight text-on-surface">
              YaArticle Design System
            </h1>
            <p class="mt-1 max-w-2xl text-sm text-on-surface-variant">
              直接对齐 Google Material 3 色阶规范、Microsoft Fluent UI 2 组件几何与交互反馈，以及 KDE Tokamak 四层材质（Pastel / Well / Frost / Glaze / Veil）。点击右上角即可切换亮暗模式与 M3 动态色板。
            </p>
          </div>
          <div class="fui-Segmented">
            <button type="button" phx-click="select_tab" phx-value-tab="components" data-active={to_string(@active_tab == "components")} class="fui-Segmented__item">
              全部组件
            </button>
            <button type="button" phx-click="select_tab" phx-value-tab="tokens" data-active={to_string(@active_tab == "tokens")} class="fui-Segmented__item">
              仅看色板与材质
            </button>
          </div>
        </div>
      </section>

      <!-- 1. Material 3 Color Roles -->
      <section class="space-y-3">
        <h2 class="text-base font-semibold text-on-surface">1. Material 3 Tonal Color Roles</h2>
        <div class="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
          <div class="fui-Card !p-0 overflow-hidden">
            <div class="h-14 bg-primary"></div>
            <div class="p-2.5 text-xs">
              <div class="font-semibold text-on-surface">Primary</div>
              <div class="text-on-surface-variant">Tone 40 / 80</div>
            </div>
          </div>
          <div class="fui-Card !p-0 overflow-hidden">
            <div class="h-14 bg-primary-container"></div>
            <div class="p-2.5 text-xs">
              <div class="font-semibold text-on-surface">Primary Container</div>
              <div class="text-on-surface-variant">Tone 90 / 30</div>
            </div>
          </div>
          <div class="fui-Card !p-0 overflow-hidden">
            <div class="h-14 bg-secondary"></div>
            <div class="p-2.5 text-xs">
              <div class="font-semibold text-on-surface">Secondary</div>
              <div class="text-on-surface-variant">Tone 40 / 80</div>
            </div>
          </div>
          <div class="fui-Card !p-0 overflow-hidden">
            <div class="h-14 bg-secondary-container"></div>
            <div class="p-2.5 text-xs">
              <div class="font-semibold text-on-surface">Secondary Container</div>
              <div class="text-on-surface-variant">Tone 90 / 30</div>
            </div>
          </div>
          <div class="fui-Card !p-0 overflow-hidden">
            <div class="h-14 bg-tertiary"></div>
            <div class="p-2.5 text-xs">
              <div class="font-semibold text-on-surface">Tertiary</div>
              <div class="text-on-surface-variant">Tone 40 / 80</div>
            </div>
          </div>
          <div class="fui-Card !p-0 overflow-hidden">
            <div class="h-14 bg-error-container"></div>
            <div class="p-2.5 text-xs">
              <div class="font-semibold text-on-surface">Error Container</div>
              <div class="text-on-surface-variant">Tone 90 / 30</div>
            </div>
          </div>
        </div>
      </section>

      <!-- 2. Tokamak 4-Layer Materials -->
      <section class="space-y-3">
        <h2 class="text-base font-semibold text-on-surface">2. KDE Tokamak Materials</h2>
        <div class="grid gap-4 md:grid-cols-4">
          <div class="mat-pastel rounded-lg border border-outline-variant/60 p-4">
            <div class="text-xs font-semibold text-primary">Pastel</div>
            <p class="mt-1 text-xs text-on-surface-variant">全不透明低饱和底面，带轻微主色倾向，保障正文最高可读性。</p>
          </div>
          <div class="mat-well rounded-lg p-4">
            <div class="text-xs font-semibold text-primary">Well</div>
            <p class="mt-1 text-xs text-on-surface-variant">比 Pastel 低一阶的内凹分组区域，配 1px 极细边与柔和内阴影。</p>
          </div>
          <div class="relative overflow-hidden rounded-lg border border-outline-variant/60 p-4" style="background: linear-gradient(135deg, var(--md-primary-container), var(--md-tertiary-container));">
            <div class="mat-frost rounded-md border p-3">
              <div class="text-xs font-semibold text-on-surface">Frost</div>
              <p class="mt-1 text-xs text-on-surface-variant">高模糊 + 饱和对比增强 + ~90% 遮罩，用于顶栏与浮层。</p>
            </div>
          </div>
          <div class="fui-Card fui-Card--interactive">
            <div class="text-xs font-semibold text-primary">Card + Glaze</div>
            <p class="text-xs text-on-surface-variant">Fluent 2 卡片投影（shadow2 → shadow8）+ 交互高光边。</p>
          </div>
        </div>
      </section>

      <!-- 3. Fluent UI 2 Controls -->
      <section :if={@active_tab == "components"} class="grid gap-6 lg:grid-cols-2">
        <!-- Buttons -->
        <div class="fui-Card">
          <div class="text-sm font-semibold text-on-surface">3. Fluent UI 2 Buttons (Glaze)</div>
          <div class="flex flex-wrap items-center gap-2">
            <.f_button variant="primary">Primary</.f_button>
            <.f_button variant="secondary">Secondary</.f_button>
            <.f_button variant="tonal">Tonal</.f_button>
            <.f_button variant="outline">Outline</.f_button>
            <.f_button variant="subtle">Subtle</.f_button>
            <.f_button variant="danger">Danger</.f_button>
          </div>
          <div class="flex flex-wrap items-center gap-2 pt-2 border-t border-outline-variant/30">
            <.f_button variant="primary" size="small">Small 24px</.f_button>
            <.f_button variant="primary" size="medium">Medium 32px</.f_button>
            <.f_button variant="primary" size="large">Large 40px</.f_button>
          </div>
        </div>

        <!-- Inputs & Chips -->
        <div class="fui-Card">
          <div class="text-sm font-semibold text-on-surface">4. Fluent UI 2 Inputs, Badges & Tags</div>
          <div class="space-y-3">
            <.f_input name="demo_search" placeholder="点击聚焦查看 Fluent 2 底部 2px 主色指示条...">
              <:before><.f_icon name="search" class="h-3.5 w-3.5" /></:before>
            </.f_input>
            <div class="flex flex-wrap items-center gap-2">
              <.f_badge appearance="brand">Brand</.f_badge>
              <.f_badge appearance="tint">Tint</.f_badge>
              <.f_badge appearance="secondary">Secondary</.f_badge>
              <.f_badge appearance="subtle" shape="rounded">Rounded</.f_badge>
              <.f_badge appearance="outline">Outline</.f_badge>
            </div>
            <div class="flex flex-wrap items-center gap-2">
              <.f_tag :for={t <- ~w(fluent-2 material-3 tokamak beamjs)} selected={t in @selected_tags} phx-click="toggle_tag" phx-value-tag={t}>
                #<%= t %>
              </.f_tag>
            </div>
          </div>
        </div>

        <!-- MessageBars -->
        <div class="fui-Card lg:col-span-2">
          <div class="text-sm font-semibold text-on-surface">5. Fluent UI 2 MessageBars / Callouts</div>
          <div class="grid gap-3 md:grid-cols-2">
            <.f_message_bar intent="tip" title="Tip · Primary Tonal" class="!my-0">
              使用 Material 3 Primary Container 与 1px 柔和边框呈现建议提示。
            </.f_message_bar>
            <.f_message_bar intent="info" title="Info · Secondary Tonal" class="!my-0">
              对齐 Fluent UI 2 MessageBar 栅格布局，图标与标题垂直对齐。
            </.f_message_bar>
            <.f_message_bar intent="warning" title="Warning · Tertiary Tonal" class="!my-0">
              在亮色与暗色主题下均维持高对比度可读性。
            </.f_message_bar>
            <.f_message_bar intent="error" title="Error · M3 Error Container" class="!my-0">
              使用官方 M3 Error 90 / 30 语义色阶提示失败状态。
            </.f_message_bar>
          </div>
        </div>

        <!-- Live BeamJS Islands -->
        <div class="fui-Card lg:col-span-2">
          <div class="text-sm font-semibold text-on-surface">6. BeamJS Interactive Islands</div>
          <div class="grid gap-4 md:grid-cols-2 items-start">
            <div>
              <div class="mb-2 text-xs text-on-surface-variant">LikeButton (`defserver` RPC + Optimistic UI)</div>
              <.like_button id="ui-demo-like" slug="hello-beamjs-phoenix" initial_count={12} />
            </div>
            <div>
              <div class="mb-2 text-xs text-on-surface-variant">ElixirRepl (`Code.eval_string/2` in browser BEAM VM)</div>
              <.elixir_repl id="ui-demo-repl" initial_code="Enum.map([1, 2, 3], fn x -> x * 10 end)" />
            </div>
          </div>
        </div>
      </section>
    </div>
    """
  end
end
