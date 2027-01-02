defmodule Pnpm do
  @moduledoc """
  Self-contained `pnpm` runner and installer for Elixir/Phoenix projects,
  modeled after `phoenixframework/esbuild`.

  Downloads the official standalone `pnpm` binary into `_build/` on demand
  and runs configured profiles (including Phoenix `watchers` in `dev.exs`).

  ## Configuration

      config :pnpm,
        version: "12.31.0",
        dev: [
          args: ~w(--filter @article/assets dev),
          cd: Path.expand("..", __DIR__),
          ensure_deps: true
        ],
        build: [
          args: ~w(run build),
          cd: Path.expand("..", __DIR__),
          ensure_deps: true
        ]

  Optional global settings:

    * `:version` - the `pnpm` version to download (defaults to `#{__MODULE__}.latest_version/0`)
    * `:path` - explicit path to an existing `pnpm` executable (skips auto-download)
    * `:version_check` - whether to warn on application start if binary version differs (default `true`)
    * `:cacerts_path` - path to custom CA certificates PEM file for HTTPS downloads

  """

  use Application
  require Logger

  @latest_version "12.31.0"
  @default_base_url "https://github.com/pnpm/pnpm/releases/download/v$version/pnpm-$target.$ext"

  @doc false
  def start(_, _) do
    if Application.get_env(:pnpm, :version_check, true) do
      unless Application.get_env(:pnpm, :version) do
        Logger.warning("""
        pnpm version is not configured. Please set it in your config files:

            config :pnpm, :version, "#{latest_version()}"
        """)
      end

      configured_version = configured_version()

      case bin_version() do
        {:ok, ^configured_version} ->
          :ok

        {:ok, version} ->
          Logger.warning("""
          Outdated pnpm version. Expected #{configured_version}, got #{version}. \
          Please run `mix pnpm.install` or update the version in your config files.
          """)

        :error ->
          :ok
      end
    end

    Supervisor.start_link([], strategy: :one_for_one)
  end

  @doc """
  Returns the latest `pnpm` version known to this library.
  """
  def latest_version, do: @latest_version

  @doc """
  Returns the configured `pnpm` version.
  """
  def configured_version do
    Application.get_env(:pnpm, :version, latest_version())
  end

  @doc """
  Returns the configuration for the given `profile`.

  Raises if the profile is not configured.
  """
  def config_for!(profile) when is_atom(profile) do
    Application.get_env(:pnpm, profile) ||
      raise ArgumentError, """
      unknown pnpm profile. Make sure the profile is defined in your config/config.exs file, such as:

          config :pnpm,
            version: "#{@latest_version}",
            #{profile}: [
              args: ~w(run build),
              cd: Path.expand("..", __DIR__)
            ]
      """
  end

  @doc """
  Returns the path to the `pnpm` executable.

  If `:path` is configured, that path is returned. Otherwise returns the
  managed binary path inside `_build/` (or `priv/` when Mix is unavailable).
  """
  def bin_path do
    name = "pnpm-#{target()}#{exe_suffix()}"

    Application.get_env(:pnpm, :path) ||
      if Code.ensure_loaded?(Mix.Project) do
        Path.join(Path.dirname(Mix.Project.build_path()), name)
      else
        Path.expand("_build/#{name}")
      end
  end

  @doc """
  Returns `{:ok, version}` if the `pnpm` executable exists and responds to `--version`,
  or `:error` otherwise.
  """
  def bin_version do
    path = bin_path()

    with true <- File.exists?(path),
         {out, 0} <- System.cmd(path, ["--version"], stderr_to_stdout: true) do
      {:ok, String.trim(out)}
    else
      _ -> :error
    end
  end

  @doc """
  Runs the given `profile` with `extra_args`.

  Returns the exit status of the underlying command.
  """
  def run(profile, extra_args \\ []) when is_atom(profile) and is_list(extra_args) do
    config = config_for!(profile)
    args = Keyword.get(config, :args, [])
    cd = Keyword.get(config, :cd, File.cwd!())
    env = Keyword.get(config, :env, %{}) |> Enum.map(fn {k, v} -> {to_string(k), to_string(v)} end)

    if Keyword.get(config, :ensure_deps, false) do
      ensure_deps!(cd, env)
    end

    opts = [
      cd: cd,
      env: env,
      into: IO.stream(:stdio, :line),
      stderr_to_stdout: true
    ]

    bin_path()
    |> System.cmd(args ++ extra_args, opts)
    |> elem(1)
  end

  @doc """
  Installs `pnpm` if missing (or mismatched when not using a custom `:path`),
  and then runs `profile` with `extra_args`.

  Designed to be used directly as a Phoenix endpoint watcher:

      watchers: [
        pnpm: {Pnpm, :install_and_run, [:dev, []]}
      ]
  """
  def install_and_run(profile, args \\ []) do
    unless File.exists?(bin_path()) do
      install()
    end

    run(profile, args)
  end

  @doc """
  Ensures workspace `node_modules` are installed and up to date with `pnpm-lock.yaml`.
  """
  def ensure_deps!(cd, env \\ []) do
    node_modules = Path.join(cd, "node_modules")
    lockfile = Path.join(cd, "pnpm-lock.yaml")
    stamp = Path.join(node_modules, ".pnpm-elixir-stamp")

    needs_install? =
      cond do
        not File.dir?(node_modules) ->
          true

        File.exists?(lockfile) and not File.exists?(stamp) ->
          # node_modules already exists (e.g. from prior manual pnpm install);
          # check if .modules.yaml is older than pnpm-lock.yaml
          modules_yaml = Path.join(node_modules, ".modules.yaml")
          older_than?(modules_yaml, lockfile)

        File.exists?(lockfile) ->
          older_than?(stamp, lockfile)

        true ->
          false
      end

    if needs_install? do
      Logger.info("Installing workspace Node dependencies via pnpm...")

      opts = [
        cd: cd,
        env: env,
        into: IO.stream(:stdio, :line),
        stderr_to_stdout: true
      ]

      install_args =
        if File.exists?(lockfile),
          do: ["install", "--frozen-lockfile"],
          else: ["install"]

      case System.cmd(bin_path(), install_args, opts) do
        {_, 0} ->
          File.mkdir_p!(node_modules)
          File.write!(stamp, DateTime.utc_now() |> DateTime.to_iso8601())
          :ok

        {_, status} ->
          raise "pnpm #{Enum.join(install_args, " ")} failed with exit status #{status}"
      end
    else
      :ok
    end
  end

  defp older_than?(target_file, reference_file) do
    case {File.stat(target_file, time: :posix), File.stat(reference_file, time: :posix)} do
      {{:ok, %{mtime: t_mtime}}, {:ok, %{mtime: r_mtime}}} -> t_mtime < r_mtime
      _ -> true
    end
  end

  @doc """
  Downloads and installs the standalone `pnpm` binary into `bin_path/0`.
  """
  def install(base_url \\ @default_base_url) do
    version = configured_version()
    target = target()
    ext = archive_ext()
    url = build_url(base_url, version, target, ext)

    bin_path = bin_path()
    File.mkdir_p!(Path.dirname(bin_path))

    Logger.debug("Downloading pnpm v#{version} from #{url}")
    binary = fetch_body!(url)

    extracted = extract_binary!(binary, ext)
    File.write!(bin_path, extracted)

    unless windows?() do
      File.chmod!(bin_path, 0o755)
    end

    :ok
  end

  @doc false
  def build_url(base_url \\ @default_base_url, version, target, ext) do
    base_url
    |> String.replace("$version", version)
    |> String.replace("$target", target)
    |> String.replace("$ext", ext)
  end

  @doc false
  def target do
    arch_str = :erlang.system_info(:system_architecture) |> List.to_string()
    target_for(:os.type(), arch_str, :erlang.system_info(:wordsize) * 8)
  end

  @doc false
  def target_for({:win32, _}, arch_str, wordsize) do
    arch =
      cond do
        String.contains?(arch_str, "aarch64") or String.contains?(arch_str, "arm64") -> "arm64"
        wordsize == 64 -> "x64"
        true -> raise "pnpm does not support 32-bit Windows (#{arch_str})"
      end

    "win32-#{arch}"
  end

  def target_for({:unix, :darwin}, arch_str, _wordsize) do
    arch =
      cond do
        String.contains?(arch_str, "aarch64") or String.contains?(arch_str, "arm64") -> "arm64"
        String.contains?(arch_str, "x86_64") -> "x64"
        true -> raise "unsupported macOS architecture for pnpm: #{arch_str}"
      end

    "darwin-#{arch}"
  end

  def target_for({:unix, osname}, arch_str, _wordsize) when osname in [:linux, :freebsd, :netbsd] do
    arch =
      cond do
        String.contains?(arch_str, "aarch64") or String.contains?(arch_str, "arm64") -> "arm64"
        String.contains?(arch_str, "x86_64") -> "x64"
        String.contains?(arch_str, "riscv64") -> "riscv64"
        String.contains?(arch_str, "s390x") -> "s390x"
        String.contains?(arch_str, "ppc64le") -> "ppc64le"
        true -> raise "unsupported #{osname} architecture for pnpm: #{arch_str}"
      end

    musl_suffix = if osname == :linux and String.contains?(arch_str, "musl"), do: "-musl", else: ""
    "#{osname}-#{arch}#{musl_suffix}"
  end

  def target_for(os, arch_str, _wordsize) do
    raise "unsupported OS/architecture for pnpm: #{inspect(os)} / #{arch_str}"
  end

  defp windows?, do: match?({:win32, _}, :os.type())
  defp exe_suffix, do: if(windows?(), do: ".exe", else: "")
  defp archive_ext, do: if(windows?(), do: "zip", else: "tar.gz")

  defp extract_binary!(archive_binary, "zip") do
    {:ok, entries} = :zip.unzip(archive_binary, [:memory])

    case Enum.find(entries, fn {name, _bin} ->
           basename = name |> List.to_string() |> Path.basename()
           basename in ["pnpm.exe", "pnpm"]
         end) do
      {_name, bin} -> bin
      nil -> raise "could not find pnpm executable inside downloaded zip archive"
    end
  end

  defp extract_binary!(archive_binary, "tar.gz") do
    {:ok, entries} = :erl_tar.extract({:binary, archive_binary}, [:compressed, :memory])

    case Enum.find(entries, fn {name, _bin} ->
           basename = name |> List.to_string() |> Path.basename()
           basename == "pnpm"
         end) do
      {_name, bin} -> bin
      nil -> raise "could not find pnpm executable inside downloaded tar.gz archive"
    end
  end

  defp fetch_body!(url) do
    scheme = URI.parse(url).scheme
    {:ok, _} = Application.ensure_all_started(:inets)
    {:ok, _} = Application.ensure_all_started(:ssl)

    :httpc.set_options(ipfamily: :inet6fb4)

    if proxy = proxy_for_scheme(scheme) do
      %{host: host, port: port} = URI.parse(proxy)
      Logger.debug("Using #{String.upcase(scheme)}_PROXY: #{proxy}")
      set_option = if scheme == "https", do: :https_proxy, else: :proxy
      :httpc.set_options([{set_option, {{String.to_charlist(host), port}, []}}])
    end

    http_options = [
      ssl: [
        verify: :verify_peer,
        cacerts: cacerts(),
        depth: 3,
        customize_hostname_check: [
          match_fun: :public_key.pkix_verify_hostname_match_fun(:https)
        ]
      ],
      autoredirect: true
    ]

    headers = [{~c"user-agent", ~c"elixir-pnpm"}]

    case :httpc.request(:get, {String.to_charlist(url), headers}, http_options, body_format: :binary) do
      {:ok, {{_, 200, _}, _headers, body}} ->
        body

      {:ok, {{_, status, _}, _headers, body}} ->
        raise "failed to download pnpm from #{url} (HTTP #{status}): #{inspect(body)}"

      {:error, reason} ->
        raise "failed to download pnpm from #{url}: #{inspect(reason)}"
    end
  end

  defp cacerts do
    case Application.get_env(:pnpm, :cacerts_path) do
      nil -> :public_key.cacerts_get()
      path -> path |> File.read!() |> :public_key.pem_decode() |> Enum.map(&elem(&1, 1))
    end
  end

  defp proxy_for_scheme("http"), do: System.get_env("HTTP_PROXY") || System.get_env("http_proxy")
  defp proxy_for_scheme("https"), do: System.get_env("HTTPS_PROXY") || System.get_env("https_proxy")
  defp proxy_for_scheme(_), do: nil
end
