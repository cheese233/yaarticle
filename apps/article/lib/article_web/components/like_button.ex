defmodule ArticleWeb.Components.LikeButton do
  @moduledoc """
  Unified `BeamJS.Phoenix.Component` demonstrating:
    * `defserver increment/1` (writes to CouchDB/Memory store on Phoenix BEAM)
    * `defclient handle_event/3` (Optimistic UI + LiveView-style fine-grained slot patching)
    * Full SSR `~H` template callable directly in HEEx or Markdown (`<.like_button slug="..." />`)
  """

  use BeamJS.Phoenix.Component

  defserver increment(slug) do
    case Article.Store.increment_likes(slug) do
      {:ok, count} -> count
      {:error, reason} -> raise "Failed to like post #{slug}: #{inspect(reason)}"
    end
  end

  defclient handle_event("like", _params, state) do
    prev_count = map_get(state, :count, 0)
    slug = map_get(state, :slug, "")

    case increment(slug) do
      {:ok, server_count} ->
        state
        |> map_put(:count, server_count)
        |> map_put(:status, "已赞！")

      {:error, _reason} ->
        state
        |> map_put(:count, prev_count)
        |> map_put(:status, "点赞失败，请重试")
    end
  end

  attr :slug, :string, required: true
  attr :initial_count, :integer, default: nil
  attr :id, :string, default: nil

  def like_button(assigns) do
    count =
      case assigns.initial_count do
        n when is_integer(n) ->
          n

        nil ->
          case Article.Store.get_post(assigns.slug) do
            {:ok, post} -> post.likes || 0
            _ -> 0
          end
      end

    island_id = assigns.id || "like-#{assigns.slug}-#{:erlang.phash2(assigns.slug)}"

    assigns =
      assigns
      |> assign(:count, count)
      |> assign(:island_id, island_id)

    ~H"""
    <.beam_island
      id={@island_id}
      module={__MODULE__}
      state={%{slug: @slug, count: @count, status: "喜欢这篇文章"}}
      class="my-4 inline-block"
    >
      <div class="mat-well inline-flex items-center gap-3 rounded-xl px-4 py-2.5">
        <button
          type="button"
          beam-click="like"
          class="fluent-btn inline-flex items-center gap-2 rounded-lg bg-primary px-3.5 py-1.5 text-sm font-medium text-on-primary transition active:scale-95"
        >
          <span>♥</span>
          <span beam-text="count"><%= @count %></span>
        </button>
        <span beam-text="status" class="text-xs text-on-surface-variant">喜欢这篇文章</span>
      </div>
    </.beam_island>
    """
  end
end
