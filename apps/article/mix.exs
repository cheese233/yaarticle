defmodule Article.MixProject do
  use Mix.Project

  def project do
    [
      app: :article,
      version: "0.1.0",
      build_path: "../../_build",
      config_path: "../../config/config.exs",
      deps_path: "../../deps",
      lockfile: "../../mix.lock",
      elixir: "~> 1.18",
      start_permanent: Mix.env() == :prod,
      deps: deps()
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
      {:beam_js, in_umbrella: true},
      {:beam_js_phoenix, in_umbrella: true},
      {:pnpm, in_umbrella: true, runtime: Mix.env() == :dev},
      {:phoenix, "~> 1.8"},
      {:phoenix_live_view, "~> 1.1"},
      {:bandit, "~> 1.5"},
      {:jason, "~> 1.4"},
      {:earmark_parser, "~> 1.4"},
      {:makeup_elixir, "~> 1.0"},
      {:lazy_html, ">= 0.1.0", only: :test}
    ]
  end
end
