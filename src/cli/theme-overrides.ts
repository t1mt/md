import type { themeMap } from '@md/shared/configs/theme-css'

type ThemeName = keyof typeof themeMap

// Shared theme CSS is the default source of truth. Keep CLI-only patches here
// when WeChat export needs a small override without changing shared packages.
const BORDER_HEADING_OVERRIDES = `
section h1,
section h2,
section h3,
section h4,
section h5,
section h6,
strong {
  color: var(--md-primary-color);
}

h2 {
  display: block;
  padding: 0 0 0.3em;
  margin: 4em 0 2em;
  color: var(--md-primary-color);
  background: transparent;
  border-bottom: 2px solid var(--md-primary-color);
  text-align: left;
}

h3 {
  margin: 2em 8px 0.75em 0;
  padding-left: 8px;
  padding-top: 0;
  padding-right: 0;
  padding-bottom: 0;
  border-left: 3px solid var(--md-primary-color);
  border-bottom: none;
  color: hsl(var(--foreground));
  background: transparent;
  line-height: 1.2;
  text-align: left;
}
`

export const CLI_THEME_OVERRIDES: Partial<Record<ThemeName, string>> = {
  default: BORDER_HEADING_OVERRIDES,
  grace: BORDER_HEADING_OVERRIDES,
}
