defmodule ArticleWeb.Components.ThemeToggle do
  @moduledoc """
  Pure BeamJS theme & Material 3 Expressive accent palette switcher
  (`light` / `dark` + `violet` / `teal` / `amber`), persisted to `localStorage`.
  Mounted inside the persistent layout so it survives LiveView soft navigation.
  """

  use BeamJS.Phoenix.Component

  defclient apply_theme(theme, accent) do
    doc_el = JS.get_ref(JS.document(), "documentElement")
    dataset = JS.get_ref(doc_el, "dataset")
    JS.set(dataset, "theme", theme)
    JS.set(dataset, "accent", accent)
    ls = JS.get_ref(JS.window(), "localStorage")
    JS.call(ls, "setItem", ["yaarticle_theme", theme])
    JS.call(ls, "setItem", ["yaarticle_accent", accent])
    :ok
  end

  defclient next_accent("violet"), do: "teal"
  defclient next_accent("teal"), do: "amber"
  defclient next_accent(_), do: "violet"

  defclient label_for("dark"), do: "☀ 亮色"
  defclient label_for(_), do: "☾ 暗色"

  defclient handle_event("toggle_theme", _params, state) do
    cur = map_get(state, :theme, "dark")
    next = if cur == "dark", do: "light", else: "dark"
    accent = map_get(state, :accent, "violet")
    apply_theme(next, accent)

    state
    |> map_put(:theme, next)
    |> map_put(:theme_label, label_for(next))
  end

  defclient handle_event("cycle_accent", _params, state) do
    theme = map_get(state, :theme, "dark")
    accent = next_accent(map_get(state, :accent, "violet"))
    apply_theme(theme, accent)

    state
    |> map_put(:accent, accent)
    |> map_put(:accent_label, "色板: " <> accent)
  end

  defclient mount(root, initial_state) do
    spawn(fn ->
      ls = JS.get_ref(JS.window(), "localStorage")
      saved_theme = JS.call(ls, "getItem", ["yaarticle_theme"])
      saved_accent = JS.call(ls, "getItem", ["yaarticle_accent"])
      theme = if is_binary(saved_theme) and saved_theme != "", do: saved_theme, else: "dark"
      accent = if is_binary(saved_accent) and saved_accent != "", do: saved_accent, else: "violet"
      apply_theme(theme, accent)

      state =
        initial_state
        |> map_put(:theme, theme)
        |> map_put(:theme_label, label_for(theme))
        |> map_put(:accent, accent)
        |> map_put(:accent_label, "色板: " <> accent)

      cleanup_handle = DOM.bind_island(root, self())
      DOM.patch_slots(root, state)
      loop_theme(root, state, cleanup_handle)
    end)
  end

  defclient loop_theme(root, state, cleanup_handle) do
    receive do
      {:beam_event, event, params} ->
        next_state = handle_event(event, params, state)
        DOM.patch_slots(root, next_state)
        loop_theme(root, next_state, cleanup_handle)

      :unmount ->
        DOM.cleanup(cleanup_handle)
        :ok
    end
  end

  attr :id, :string, default: "beam-theme-toggle"

  def theme_toggle(assigns) do
    ~H"""
    <.beam_island
      id={@id}
      module={__MODULE__}
      state={%{theme: "dark", theme_label: "☀ 亮色", accent: "violet", accent_label: "色板: violet"}}
      class="inline-flex items-center gap-2"
    >
      <button
        type="button"
        beam-click="cycle_accent"
        beam-text="accent_label"
        class="fluent-btn rounded-lg bg-surface-container-high px-2.5 py-1 text-xs text-on-surface-variant"
      >
        色板: violet
      </button>
      <button
        type="button"
        beam-click="toggle_theme"
        beam-text="theme_label"
        class="fluent-btn rounded-lg bg-primary-container px-2.5 py-1 text-xs font-medium text-on-primary-container"
      >
        ☀ 亮色
      </button>
    </.beam_island>
    """
  end
end
