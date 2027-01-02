defmodule BeamJS.MixProject do
  use Mix.Project

  @version "0.1.0"

  def project do
    [
      app: :beam_js,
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
      extra_applications: [:logger, :compiler]
    ]
  end

  defp deps do
    []
  end

  defp description do
    "Pure Elixir .beam to ESTree JS AST AOT compiler and eval runtime for browser BEAM VMs."
  end

  defp package do
    [
      licenses: ["MIT"],
      links: %{"GitHub" => "https://github.com/cheese233/yaarticle"},
      files: ~w(lib mix.exs)
    ]
  end
end
