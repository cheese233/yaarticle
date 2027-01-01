defmodule ArticleWeb.Router do
  use Phoenix.Router

  pipeline :browser do
    plug :accepts, ["html"]
  end

  scope "/", ArticleWeb do
    pipe_through :browser

    get "/", PageController, :home
  end
end
