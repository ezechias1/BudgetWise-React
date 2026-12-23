import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { Theme } from '@/types';

interface ThemeContextValue {
  theme: Theme;
  toggleTheme: () => void;
  setTheme: (theme: Theme) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);
const STORAGE_KEY = 'bw-theme';

// Read the initial value synchronously so the first render matches the
// no-flash bootstrap script in index.html.
function readInitialTheme(): Theme {
  if (typeof window === 'undefined') return 'dark';
  return localStorage.getItem(STORAGE_KEY) === 'light' ? 'light' : 'dark';
}

// Mirror the theme onto <body> so the vanilla CSS selectors (body.light)
// keep working unchanged.
function applyBodyTheme(theme: Theme) {
  document.body.classList.toggle('light', theme === 'light');
  document.documentElement.classList.remove('light-early');
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<Theme>(readInitialTheme);
  const themeRef = useRef(theme);

  useEffect(() => {
    applyBodyTheme(theme);
    localStorage.setItem(STORAGE_KEY, theme);
  }, [theme]);

  // Charts read body.light while they render (see lib/chartTheme.ts). The
  // body class has to change BEFORE React re-renders them, otherwise each
  // switch draws the charts with the previous theme's colours (dark text and
  // grid lines left behind in dark mode, and the other way round).
  const setTheme = useCallback((next: Theme) => {
    themeRef.current = next;
    applyBodyTheme(next);
    setThemeState(next);
  }, []);
  const toggleTheme = useCallback(
    () => setTheme(themeRef.current === 'dark' ? 'light' : 'dark'),
    [setTheme],
  );

  return (
    <ThemeContext.Provider value={{ theme, toggleTheme, setTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used within <ThemeProvider>');
  return ctx;
}
