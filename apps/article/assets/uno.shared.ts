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
      "on-secondary": "var(--md-on-secondary)",
      "secondary-container": "var(--md-secondary-container)",
      "on-secondary-container": "var(--md-on-secondary-container)",
      tertiary: "var(--md-tertiary)",
      "on-tertiary": "var(--md-on-tertiary)",
      "tertiary-container": "var(--md-tertiary-container)",
      "on-tertiary-container": "var(--md-on-tertiary-container)",
      error: "var(--md-error)",
      "error-container": "var(--md-error-container)",
      "on-error-container": "var(--md-on-error-container)",
      surface: "var(--md-surface)",
      "surface-dim": "var(--md-surface-dim)",
      "on-surface": "var(--md-on-surface)",
      "on-surface-variant": "var(--md-on-surface-variant)",
      "surface-container-lowest": "var(--md-surface-container-lowest)",
      "surface-container-low": "var(--md-surface-container-low)",
      "surface-container": "var(--md-surface-container)",
      "surface-container-high": "var(--md-surface-container-high)",
      "surface-container-highest": "var(--md-surface-container-highest)",
      outline: "var(--md-outline)",
      "outline-variant": "var(--md-outline-variant)"
    }
  },
  shortcuts: {}
};
