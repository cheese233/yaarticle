defmodule BeamJS.Phoenix.Components do
  @moduledoc """
  Phoenix HEEx components for mounting browser BeamJS VMs and LiveView-style
  `<.beam_island>` components.
  """

  use Phoenix.Component

  attr :id, :string, required: true
  attr :hook, :string, default: "BeamJS"
  attr :socket, :string, default: "/beam_js/socket"
  attr :topic, :string, default: "beam_js:eval"
  attr :runtime_url, :string, default: nil
  attr :ast_json, :string, default: nil
  attr :class, :string, default: nil
  slot :inner_block

  @doc """
  Renders a standalone BeamJS root container wired to `createBeamJSHook`.
  """
  def beam_root(assigns) do
    ~H"""
    <div
      id={@id}
      class={@class}
      phx-hook={@hook}
      data-beam-socket={@socket}
      data-beam-topic={@topic}
      data-beam-runtime={@runtime_url}
    >
      <script :if={@ast_json} type="application/beam-ast+json">
        <%= Phoenix.HTML.raw(@ast_json) %>
      </script>
      <%= render_slot(@inner_block) %>
    </div>
    """
  end

  attr :id, :string, required: true
  attr :module, :atom, required: true
  attr :state, :map, default: %{}
  attr :runtime_url, :string, default: "/assets/beam-js-runtime.js"
  attr :class, :string, default: nil
  slot :inner_block, required: true

  @doc """
  Renders an SSR-ready LiveView-style BeamJS Island (`phx-hook="BeamJSIsland"`
  + `phx-update="ignore"`), hydrating the `BeamJS.Phoenix.Component` module's
  `defclient` actor on mount and cleaning it up on unmount.
  """
  def beam_island(assigns) do
    client_mod = assigns.module.__beam_client_module__()
    ast_json = assigns.module.__beam_ast_json__(assigns.runtime_url)
    state_json = Jason.encode!(assigns.state)

    assigns =
      assigns
      |> assign(:client_mod_str, Atom.to_string(client_mod))
      |> assign(:ast_json, ast_json)
      |> assign(:state_json, state_json)

    ~H"""
    <div
      id={@id}
      class={@class}
      phx-hook="BeamJSIsland"
      phx-update="ignore"
      data-beam-module={@client_mod_str}
      data-beam-state={@state_json}
      data-beam-runtime={@runtime_url}
    >
      <script type="application/beam-ast+json"><%= Phoenix.HTML.raw(@ast_json) %></script>
      <%= render_slot(@inner_block) %>
    </div>
    """
  end
end
