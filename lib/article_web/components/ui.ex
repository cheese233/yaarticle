defmodule ArticleWeb.Components.UI do
  @moduledoc """
  Fluent UI 2 + Material 3 + Tokamak reusable Phoenix component library.

  Primitives follow the exact upstream specifications of:
  - Google Material 3 (`material-web` v0.192 tonal color roles)
  - Microsoft Fluent UI 2 (`@fluentui/react-components` v9 Button, Input, Card, Badge, Tab, MessageBar)
  - KDE Tokamak (Pastel, Well, Frost, Glaze, Veil materials)
  """

  use Phoenix.Component

  @doc "Fluent UI 2 Button with Tokamak Glaze sheen."
  attr :variant, :string, default: "secondary", values: ~w(primary secondary tonal subtle outline danger)
  attr :size, :string, default: "medium", values: ~w(small medium large)
  attr :type, :string, default: "button"
  attr :class, :string, default: ""
  attr :rest, :global, include: ~w(disabled phx-click phx-value-slug phx-value-status phx-value-mode phx-value-id phx-value-kind phx-value-after phx-value-idx phx-value-dir phx-value-component beam-click beam-text data-confirm)
  slot :inner_block, required: true

  def f_button(assigns) do
    size_class =
      case assigns.size do
        "small" -> "fui-Button--small"
        "large" -> "fui-Button--large"
        _ -> ""
      end

    variant_class =
      case assigns.variant do
        "secondary" -> ""
        other -> "fui-Button--#{other}"
      end

    assigns = assign(assigns, :classes, ["fui-Button", variant_class, size_class, assigns.class])

    ~H"""
    <button type={@type} class={@classes} {@rest}>
      <%= render_slot(@inner_block) %>
    </button>
    """
  end

  @doc "Fluent UI 2 Input with exact clip-path bottom focus indicator."
  attr :type, :string, default: "text"
  attr :name, :string, required: true
  attr :value, :any, default: ""
  attr :placeholder, :string, default: nil
  attr :class, :string, default: ""
  attr :input_class, :string, default: ""
  attr :rest, :global, include: ~w(autofocus required phx-debounce beam-input beam-value)
  slot :before

  def f_input(assigns) do
    ~H"""
    <div class={["fui-Input", @class]}>
      <span :if={@before != []} class="pl-2.5 text-on-surface-variant inline-flex items-center">
        <%= render_slot(@before) %>
      </span>
      <input
        type={@type}
        name={@name}
        value={@value}
        placeholder={@placeholder}
        class={["fui-Input__input", @input_class]}
        {@rest}
      />
    </div>
    """
  end

  @doc "Fluent UI 2 Textarea with bottom focus indicator."
  attr :name, :string, required: true
  attr :value, :string, default: ""
  attr :rows, :integer, default: 3
  attr :placeholder, :string, default: nil
  attr :class, :string, default: ""
  attr :input_class, :string, default: ""
  attr :rest, :global, include: ~w(beam-input beam-value)

  def f_textarea(assigns) do
    ~H"""
    <div class={["fui-Input items-stretch", @class]}>
      <textarea
        name={@name}
        rows={@rows}
        placeholder={@placeholder}
        class={["fui-Input__input resize-y", @input_class]}
        {@rest}
      ><%= @value %></textarea>
    </div>
    """
  end

  @doc "Fluent UI 2 Badge."
  attr :appearance, :string, default: "tint", values: ~w(brand tint secondary subtle outline)
  attr :shape, :string, default: "circular", values: ~w(circular rounded)
  attr :class, :string, default: ""
  slot :inner_block, required: true

  def f_badge(assigns) do
    shape_class = if assigns.shape == "rounded", do: "fui-Badge--rounded", else: ""
    assigns = assign(assigns, :classes, ["fui-Badge", "fui-Badge--#{assigns.appearance}", shape_class, assigns.class])

    ~H"""
    <span class={@classes}><%= render_slot(@inner_block) %></span>
    """
  end

  @doc "Fluent UI 2 Tag / Filter Chip with Tokamak Glaze toggle state."
  attr :selected, :boolean, default: false
  attr :class, :string, default: ""
  attr :rest, :global, include: ~w(phx-click phx-value-tag)
  slot :inner_block, required: true

  def f_tag(assigns) do
    ~H"""
    <button
      type="button"
      data-selected={to_string(@selected)}
      class={["fui-Tag", @class]}
      {@rest}
    >
      <%= render_slot(@inner_block) %>
    </button>
    """
  end

  @doc "Fluent UI 2 MessageBar with semantic M3 tonal intent and crisp SVG icon."
  attr :intent, :string, default: "info", values: ~w(info tip warning error)
  attr :title, :string, default: nil
  attr :class, :string, default: ""
  slot :inner_block, required: true

  def f_message_bar(assigns) do
    ~H"""
    <aside class={["fui-MessageBar", "fui-MessageBar--#{@intent}", @class]}>
      <span class="mt-0.5 inline-flex shrink-0 text-primary">
        <.f_icon name={intent_icon(@intent)} class="h-4 w-4" />
      </span>
      <div class="min-w-0">
        <div :if={@title} class="mb-0.5 text-sm font-semibold text-on-surface">
          <%= @title %>
        </div>
        <div class="text-sm text-on-surface-variant">
          <%= render_slot(@inner_block) %>
        </div>
      </div>
    </aside>
    """
  end

  defp intent_icon("tip"), do: "sparkle"
  defp intent_icon("warning"), do: "warning"
  defp intent_icon("error"), do: "error"
  defp intent_icon(_), do: "info"

  @doc "Minimal Fluent-style 16px SVG icons."
  attr :name, :string, required: true
  attr :class, :string, default: "h-4 w-4"

  def f_icon(%{name: "sparkle"} = assigns) do
    ~H"""
    <svg class={@class} viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
      <path d="M8 1.5l1.6 4.4L14 7.5l-4.4 1.6L8 13.5l-1.6-4.4L2 7.5l4.4-1.6L8 1.5z"/>
    </svg>
    """
  end

  def f_icon(%{name: "warning"} = assigns) do
    ~H"""
    <svg class={@class} viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true">
      <path d="M7.13 2.5a1 1 0 0 1 1.74 0l5.2 9.2A1 1 0 0 1 13.2 13.2H2.8a1 1 0 0 1-.87-1.5l5.2-9.2z"/>
      <path d="M8 6v3.2" stroke-linecap="round"/>
      <circle cx="8" cy="11.2" r="0.6" fill="currentColor" stroke="none"/>
    </svg>
    """
  end

  def f_icon(%{name: "error"} = assigns) do
    ~H"""
    <svg class={@class} viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true">
      <circle cx="8" cy="8" r="6"/>
      <path d="M5.8 5.8l4.4 4.4M10.2 5.8l-4.4 4.4" stroke-linecap="round"/>
    </svg>
    """
  end

  def f_icon(%{name: "search"} = assigns) do
    ~H"""
    <svg class={@class} viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true">
      <circle cx="7" cy="7" r="4.5"/>
      <path d="M10.5 10.5L14 14" stroke-linecap="round"/>
    </svg>
    """
  end

  def f_icon(%{name: "heart"} = assigns) do
    ~H"""
    <svg class={@class} viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
      <path d="M8 13.7l-1.1-1C3.2 9.4 1.5 7.8 1.5 5.6 1.5 3.8 2.9 2.5 4.7 2.5c1.1 0 2.2.5 2.8 1.4.6-.9 1.7-1.4 2.8-1.4 1.8 0 3.2 1.3 3.2 3.1 0 2.2-1.7 3.8-5.4 7.1L8 13.7z"/>
    </svg>
    """
  end

  def f_icon(%{name: "play"} = assigns) do
    ~H"""
    <svg class={@class} viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
      <path d="M4 3.2a.8.8 0 0 1 1.2-.68l7.6 4.8a.8.8 0 0 1 0 1.36l-7.6 4.8A.8.8 0 0 1 4 12.8V3.2z"/>
    </svg>
    """
  end

  def f_icon(%{name: "arrow_left"} = assigns) do
    ~H"""
    <svg class={@class} viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true">
      <path d="M10 3.5L5.5 8 10 12.5" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>
    """
  end

  def f_icon(assigns) do
    ~H"""
    <svg class={@class} viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true">
      <circle cx="8" cy="8" r="6"/>
      <path d="M8 7v4" stroke-linecap="round"/>
      <circle cx="8" cy="4.8" r="0.6" fill="currentColor" stroke="none"/>
    </svg>
    """
  end
end
