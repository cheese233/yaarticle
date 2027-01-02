defmodule Article.Store do
  @moduledoc """
  NoSQL document store behaviour + cached facade for `Article.Post`.
  Dispatches to `Article.Store.CouchDB` when `COUCHDB_URL` is configured,
  or falls back to `Article.Store.Memory` for zero-container dev/test.
  """

  alias Article.{Cache, Post}

  @callback list_posts(opts :: keyword()) :: [Post.t()]
  @callback get_post(slug :: String.t()) :: {:ok, Post.t()} | {:error, :not_found}
  @callback save_post(post :: Post.t()) :: {:ok, Post.t()} | {:error, term()}
  @callback delete_post(slug :: String.t(), rev :: String.t() | nil) :: :ok | {:error, term()}
  @callback increment_likes(slug :: String.t()) :: {:ok, non_neg_integer()} | {:error, term()}
  @callback put_attachment(
              slug :: String.t(),
              filename :: String.t(),
              content_type :: String.t(),
              binary :: binary()
            ) :: {:ok, String.t()} | {:error, term()}
  @callback get_attachment(slug :: String.t(), filename :: String.t()) ::
              {:ok, String.t(), binary()} | {:error, :not_found}

  def adapter do
    Application.get_env(:article, :store_adapter) ||
      if System.get_env("COUCHDB_URL") do
        Article.Store.CouchDB
      else
        Article.Store.Memory
      end
  end

  def adapter_name do
    case adapter() do
      Article.Store.CouchDB -> "CouchDB"
      Article.Store.Memory -> "Memory (ETS)"
      other -> inspect(other)
    end
  end

  def list_posts(opts \\ []) do
    Cache.fetch({:post_list, opts}, fn ->
      adapter().list_posts(opts)
    end)
  end

  def get_post(slug) when is_binary(slug) do
    Cache.fetch({:post, slug}, fn ->
      adapter().get_post(slug)
    end)
  end

  def save_post(%Post{} = post) do
    now = DateTime.utc_now() |> DateTime.to_iso8601()

    post =
      post
      |> Map.put(:updated_at, now)
      |> then(fn p ->
        if p.status == "published" and is_nil(p.published_at) do
          Map.put(p, :published_at, now)
        else
          p
        end
      end)

    case adapter().save_post(post) do
      {:ok, saved} ->
        Cache.revalidate_post(saved.id)
        Phoenix.PubSub.broadcast(Article.PubSub, "article:updates", {:post_saved, saved.id})
        {:ok, saved}

      err ->
        err
    end
  end

  def delete_post(slug, rev \\ nil) do
    case adapter().delete_post(slug, rev) do
      :ok ->
        Cache.revalidate_post(slug)
        Phoenix.PubSub.broadcast(Article.PubSub, "article:updates", {:post_deleted, slug})
        :ok

      err ->
        err
    end
  end

  def increment_likes(slug) do
    case adapter().increment_likes(slug) do
      {:ok, count} ->
        Cache.revalidate_post(slug)
        {:ok, count}

      err ->
        err
    end
  end

  def put_attachment(slug, filename, content_type, binary) do
    case adapter().put_attachment(slug, filename, content_type, binary) do
      {:ok, url} ->
        Cache.revalidate_post(slug)
        {:ok, url}

      err ->
        err
    end
  end

  def get_attachment(slug, filename) do
    adapter().get_attachment(slug, filename)
  end

  def all_tags(opts \\ [status: "published"]) do
    opts
    |> list_posts()
    |> Enum.flat_map(& &1.tags)
    |> Enum.uniq()
    |> Enum.sort()
  end
end
