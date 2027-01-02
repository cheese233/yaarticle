defmodule PnpmTest do
  use ExUnit.Case, async: true

  test "target_for/3 maps OS and architecture to pnpm release targets" do
    assert Pnpm.target_for({:win32, :nt}, "x86_64-pc-win32", 64) == "win32-x64"
    assert Pnpm.target_for({:win32, :nt}, "aarch64-pc-win32", 64) == "win32-arm64"
    assert Pnpm.target_for({:unix, :darwin}, "aarch64-apple-darwin23", 64) == "darwin-arm64"
    assert Pnpm.target_for({:unix, :darwin}, "x86_64-apple-darwin23", 64) == "darwin-x64"
    assert Pnpm.target_for({:unix, :linux}, "x86_64-pc-linux-gnu", 64) == "linux-x64"
    assert Pnpm.target_for({:unix, :linux}, "aarch64-unknown-linux-gnu", 64) == "linux-arm64"
    assert Pnpm.target_for({:unix, :linux}, "x86_64-alpine-linux-musl", 64) == "linux-x64-musl"
  end

  test "build_url/4 interpolates version, target, and extension" do
    assert Pnpm.build_url("12.31.0", "win32-x64", "zip") ==
             "https://github.com/pnpm/pnpm/releases/download/v12.31.0/pnpm-win32-x64.zip"

    assert Pnpm.build_url("12.31.0", "linux-x64", "tar.gz") ==
             "https://github.com/pnpm/pnpm/releases/download/v12.31.0/pnpm-linux-x64.tar.gz"
  end

  test "bin_path/0 points inside _build by default" do
    assert Pnpm.bin_path() =~ "pnpm-#{Pnpm.target()}"
  end

  test "config_for!/1 raises helpful error for unknown profile" do
    assert_raise ArgumentError, ~r/unknown pnpm profile/, fn ->
      Pnpm.config_for!(:nonexistent_profile_xyz)
    end
  end
end
