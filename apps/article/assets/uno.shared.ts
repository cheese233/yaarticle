import presetUno from "@unocss/preset-uno";

export const sharedUnoConfig = {
  presets: [presetUno()],
  theme: {
    colors: {
      primary: "var(--md-primary)",
      "on-primary": "var(--md-on-primary)",
      "primary-container": "var(--md-primary-container)",
      "on-primary-container": "var(--md-on-primary-container)",
      secondary: "var(--md-secondary)",
      "secondary-container": "var(--md-secondary-container)",
      "on-secondary-container": "var(--md-on-secondary-container)",
      tertiary: "var(--md-tertiary)",
      "tertiary-container": "var(--md-tertiary-container)",
      surface: "var(--md-surface)",
      "on-surface": "var(--md-on-surface)",
      "on-surface-variant": "var(--md-on-surface-variant)",
      "surface-container-lowest": "var(--md-surface-container-lowest)",
      "surface-container-low": "var(--md-surface-container-low)",
      "surface-container": "var(--md-surface-container)",
      "surface-container-high": "var(--md-surface-container-high)",
      "outline-variant": "var(--md-outline-variant)"
    }
  },
  shortcuts: {
    "fluent-btn":
      "cursor-pointer select-none border border-outline-variant/60 shadow-sm transition duration-150 hover:brightness-105 active:scale-98",
    "fluent-input":
      "bg-surface-container-lowest text-on-surface border border-outline-variant/80 focus:border-primary focus:outline-none transition"
  }
};
