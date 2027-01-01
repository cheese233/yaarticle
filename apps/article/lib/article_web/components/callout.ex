defmodule ArticleWeb.Components.Callout do
  @moduledoc """
  Server-rendered Tokamak Well + Material 3 Expressive Callout component.
  Usable in HEEx templates and directly inside Markdown articles via `<.callout>`.
  """

  use Phoenix.Component

  attr :type, :string, default: "info"
  attr :title, :string, default: nil
  slot :inner_block, required: true

  def callout(assigns) do
    {icon, accent_class} =
      case assigns.type do
        "tip" -> {"✦", "border-l-4 border-l-primary bg-primary-container/40"}
        "warning" -> {"▲", "border-l-4 border-l-tertiary bg-tertiary-container/40"}
        _ -> {"ℹ", "border-l-4 border-l-secondary bg-secondary-container/40"}
      end

    assigns =
      assigns
      |> assign(:icon, icon)
      |> assign(:accent_class, accent_class)

    ~H"""
    <aside class={["mat-well my-5 rounded-xl p-4", @accent_class]}>
      <div :if={@title} class="mb-1.5 flex items-center gap-2 text-sm font-semibold text-on-surface">
        <span><%= @icon %></span>
        <span><%= @title %></span>
      </div>
      <div class="text-sm leading-relaxed text-on-surface-variant">
        <%= render_slot(@inner_block) %>
      </div>
    </aside>
    """
  end
end
