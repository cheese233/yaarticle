defmodule ArticleWeb.Components.Callout do
  @moduledoc """
  Server-rendered Fluent UI 2 MessageBar + Material 3 Callout component.
  Usable in HEEx templates and directly inside Markdown articles via `<.callout>`.
  """

  use Phoenix.Component
  import ArticleWeb.Components.UI

  attr :type, :string, default: "info"
  attr :title, :string, default: nil
  slot :inner_block, required: true

  def callout(assigns) do
    intent = if assigns.type in ~w(info tip warning error), do: assigns.type, else: "info"
    assigns = assign(assigns, :intent, intent)

    ~H"""
    <.f_message_bar intent={@intent} title={@title}>
      <%= render_slot(@inner_block) %>
    </.f_message_bar>
    """
  end
end
