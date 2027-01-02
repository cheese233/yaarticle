defmodule Pnpm.MixProject do
  use Mix.Project

  @version "0.1.0"

  def project do
    [
      app: :pnpm,
      version: @version,
      elixir: "~> 1.18",
      start_permanent: Mix.env() == :prod,
      description: description(),
      package: package(),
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

  defp description do
    "Self-contained pnpm binary installer and runner for Elixir/Phoenix projects."
  end

  defp package do
    [
      licenses: ["MIT"],
      links: %{"GitHub" => "https://github.com/cheese233/yaarticle"},
      files: ~w(lib mix.exs)
    ]
  end
end
