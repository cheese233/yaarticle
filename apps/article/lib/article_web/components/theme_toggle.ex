defmodule ArticleWeb.Components.ThemeToggle do
  @moduledoc """
  Pure BeamJS theme & Material 3 dynamic seed palette switcher
  (`light` / `dark` + `violet` / `teal` / `amber`), persisted to `localStorage`.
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

  defclient label_for("dark"), do: "亮色"
  defclient label_for(_), do: "暗色"

  defclient handle_event("toggle_theme", _params, state) do
    cur = map_get(state, :theme, "light")
    next = if cur == "dark", do: "light", else: "dark"
    accent = map_get(state, :accent, "violet")
    apply_theme(next, accent)

    state
    |> map_put(:theme, next)
    |> map_put(:theme_label, label_for(next))
  end

  defclient handle_event("cycle_accent", _params, state) do
    theme = map_get(state, :theme, "light")
    accent = next_accent(map_get(state, :accent, "violet"))
    apply_theme(theme, accent)

    state
    |> map_put(:accent, accent)
    |> map_put(:accent_label, accent)
  end

  defclient mount(root, initial_state) do
    spawn(fn ->
      ls = JS.get_ref(JS.window(), "localStorage")
      saved_theme = JS.call(ls, "getItem", ["yaarticle_theme"])
      saved_accent = JS.call(ls, "getItem", ["yaarticle_accent"])
      theme = if is_binary(saved_theme) and saved_theme != "", do: saved_theme, else: "light"
      accent = if is_binary(saved_accent) and saved_accent != "", do: saved_accent, else: "violet"
      apply_theme(theme, accent)

      state =
        initial_state
        |> map_put(:theme, theme)
        |> map_put(:theme_label, label_for(theme))
        |> map_put(:accent, accent)
        |> map_put(:accent_label, accent)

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
      state={%{theme: "light", theme_label: "暗色", accent: "violet", accent_label: "violet"}}
      class="inline-flex items-center"
    >
      <div class="fui-Segmented">
        <button
          type="button"
          beam-click="cycle_accent"
          class="fui-Segmented__item"
          title="切换 Material 3 色板"
        >
          <span class="inline-block h-2.5 w-2.5 rounded-full bg-primary"></span>
          <span beam-text="accent_label" class="capitalize">violet</span>
        </button>
        <button
          type="button"
          beam-click="toggle_theme"
          beam-text="theme_label"
          data-active="true"
          class="fui-Segmented__item"
          title="切换亮色 / 暗色模式"
        >
          暗色
        </button>
      </div>
    </.beam_island>
    """
  end
end
