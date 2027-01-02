defmodule Pnpm.MixProject do
  use Mix.Project

  @version "0.1.0"

  def project do
    [
      app: :pnpm,
      version: @version,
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
      extra_applications: [:logger, :inets, :ssl],
      mod: {Pnpm, []},
      env: [default: []]
    ]
  end

  defp deps do
    []
  end
end
