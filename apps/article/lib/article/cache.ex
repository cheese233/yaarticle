defmodule Article.Cache do
  @moduledoc """
  ETS read cache with Next.js-style on-demand revalidation (`revalidate_post/1`,
  `revalidate_all/0`) synchronized across nodes via `Phoenix.PubSub`.
  """

  use GenServer

  @table :article_cache
  @topic "article:cache"

  def start_link(_opts) do
    GenServer.start_link(__MODULE__, :ok, name: __MODULE__)
  end

  def fetch(key, loader_fun) when is_function(loader_fun, 0) do
    case :ets.lookup(@table, key) do
      [{^key, val}] ->
        val

      [] ->
        val = loader_fun.()
        :ets.insert(@table, {key, val})
        val
    end
  rescue
    ArgumentError -> loader_fun.()
  end

  def revalidate_post(slug) when is_binary(slug) do
    Phoenix.PubSub.broadcast(Article.PubSub, @topic, {:revalidate_post, slug})
    :ok
  end

  def revalidate_all do
    Phoenix.PubSub.broadcast(Article.PubSub, @topic, :revalidate_all)
    :ok
  end

  @impl true
  def init(:ok) do
    :ets.new(@table, [:named_table, :public, :set, read_concurrency: true])
    Phoenix.PubSub.subscribe(Article.PubSub, @topic)
    {:ok, %{}}
  end

  @impl true
  def handle_info({:revalidate_post, slug}, state) do
    :ets.delete(@table, {:post, slug})
    :ets.match_delete(@table, {{:rendered, slug, :_}, :_})
    :ets.match_delete(@table, {{:post_list, :_}, :_})
    {:noreply, state}
  end

  def handle_info(:revalidate_all, state) do
    :ets.delete_all_objects(@table)
    {:noreply, state}
  end
end
