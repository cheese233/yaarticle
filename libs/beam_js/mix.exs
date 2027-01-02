defmodule BeamJS.MixProject do
  use Mix.Project

  @version "0.1.0"
  @source_url "https://github.com/cheese233/yaarticle"

  def project do
    [
      app: :beam_js,
      version: @version,
      elixir: "~> 1.18",
      start_permanent: Mix.env() == :prod,
      name: "BeamJS",
      description: description(),
      source_url: @source_url,
      homepage_url: @source_url,
      package: package(),
      docs: docs(),
      deps: deps()
    ]
  end

  def application do
    [
      extra_applications: [:logger, :compiler]
    ]
  end

  defp deps do
    [
      {:ex_doc, "~> 0.34", only: :dev, runtime: false}
    ]
  end

  defp description do
    "Pure Elixir .beam to ESTree JS AST AOT compiler and eval runtime for browser BEAM VMs."
  end

  defp package do
    [
      licenses: ["ISC"],
      links: %{
        "GitHub" => @source_url,
        "Changelog" => "#{@source_url}/blob/master/libs/beam_js/CHANGELOG.md"
      },
      files: ~w(lib mix.exs README.md LICENSE CHANGELOG.md)
    ]
  end

  defp docs do
    [
      main: "readme",
      extras: ["README.md", "CHANGELOG.md", "LICENSE"],
      source_url_pattern: fn path, line ->
        "#{@source_url}/blob/master/libs/beam_js/#{path}#L#{line}"
      end
    ]
  end
end
