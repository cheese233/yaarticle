defmodule ArticleWeb.Router do
  use Phoenix.Router
  import Phoenix.LiveView.Router

  pipeline :browser do
    plug :accepts, ["html"]
    plug :fetch_session
    plug :fetch_live_flash
    plug :put_root_layout, html: {ArticleWeb.Layouts, :root}
    plug :protect_from_forgery
    plug :put_secure_browser_headers
  end

  pipeline :admin_auth do
    plug ArticleWeb.Plugs.RequireAdmin
  end

  scope "/", ArticleWeb do
    pipe_through :browser

    get "/admin/login", AuthController, :new
    post "/admin/login", AuthController, :create
    delete "/admin/logout", AuthController, :delete

    live_session :public,
      on_mount: [{ArticleWeb.LiveAuth, :public}],
      layout: {ArticleWeb.Layouts, :app} do
      live "/", BlogLive.Index, :index
      live "/posts/:slug", BlogLive.Show, :show
      live "/ui", UiLive, :index
    end
  end

  scope "/admin", ArticleWeb do
    pipe_through [:browser, :admin_auth]

    live_session :admin,
      on_mount: [{ArticleWeb.LiveAuth, :require_admin}],
      layout: {ArticleWeb.Layouts, :admin} do
      live "/", AdminLive.Index, :index
      live "/posts/new", AdminLive.Editor, :new
      live "/posts/:slug/edit", AdminLive.Editor, :edit
    end
  end

  scope "/", ArticleWeb do
    get "/rss.xml", FeedController, :rss
    get "/sitemap.xml", FeedController, :sitemap
    get "/robots.txt", FeedController, :robots
    get "/media/:slug/:filename", MediaController, :show
  end
end
