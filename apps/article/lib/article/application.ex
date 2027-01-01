defmodule Article.Application do
  @moduledoc false

  use Application

  @impl true
  def start(_type, _args) do
    children = [
      {Phoenix.PubSub, name: Article.PubSub},
      Article.Cache,
      Article.Store.Memory,
      ArticleWeb.Endpoint
    ]

    opts = [strategy: :one_for_one, name: Article.Supervisor]
    Supervisor.start_link(children, opts)
  end
end
