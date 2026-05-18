import type { themeMap } from '@md/shared/configs/theme-css'

type ThemeName = keyof typeof themeMap

// Shared theme CSS is the default source of truth. Keep CLI-only patches here
// when WeChat export needs a small override without changing shared packages.
export const CLI_THEME_OVERRIDES: Partial<Record<ThemeName, string>> = {}
