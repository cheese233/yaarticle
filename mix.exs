defmodule Article.MixProject do
  use Mix.Project

  def project do
    [
      app: :article,
      version: "0.1.0",
      elixir: "~> 1.18",
      start_permanent: Mix.env() == :prod,
      test_paths: ["test", "libs/beam_js/test", "libs/beam_js_phoenix/test", "libs/pnpm/test"],
      deps: deps(),
      aliases: aliases()
    ]
  end

  def application do
    [
      mod: {Article.Application, []},
      extra_applications: [:logger, :inets, :ssl]
    ]
  end

  defp deps do
    [
      {:beam_js, path: "libs/beam_js", override: true},
      {:beam_js_phoenix, path: "libs/beam_js_phoenix"},
      {:pnpm, path: "libs/pnpm", runtime: Mix.env() == :dev},
      {:phoenix, "~> 1.8"},
      {:phoenix_live_view, "~> 1.1"},
      {:bandit, "~> 1.5"},
      {:jason, "~> 1.4"},
      {:earmark_parser, "~> 1.4"},
      {:makeup_elixir, "~> 1.0"},
      {:lazy_html, ">= 0.1.0", only: :test}
    ]
  end

  defp aliases do
    [
      setup: ["deps.get", "assets.setup", "assets.build"],
      "assets.setup": ["pnpm.install --if-missing", "pnpm install"],
      "assets.build": ["pnpm build"],
      "assets.deploy": ["pnpm build", "phx.digest"]
    ]
  end
end
