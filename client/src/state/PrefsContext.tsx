import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

export type Theme = 'dark' | 'light';
export type Motion = 'full' | 'balanced' | 'reduced' | 'off';

interface PrefsContextValue {
  theme: Theme;
  motion: Motion;
  setTheme: (theme: Theme) => void;
  setMotion: (motion: Motion) => void;
  toggleTheme: () => void;
}

const PrefsContext = createContext<PrefsContextValue | null>(null);

function initialTheme(): Theme {
  const attribute = document.documentElement.getAttribute('data-theme');
  if (attribute === 'light' || attribute === 'dark') return attribute;
  return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
}

function initialMotion(): Motion {
  const attribute = document.documentElement.getAttribute('data-motion');
  if (attribute === 'full' || attribute === 'balanced' || attribute === 'reduced' || attribute === 'off') {
    return attribute;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'reduced' : 'balanced';
}

export function PrefsProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<Theme>(initialTheme);
  const [motion, setMotionState] = useState<Motion>(initialMotion);

  const setTheme = useCallback((next: Theme) => {
    setThemeState(next);
    document.documentElement.setAttribute('data-theme', next);
    try {
      localStorage.setItem('echo.theme', next);
    } catch {
      /* storage may be unavailable */
    }
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', next === 'light' ? '#f4fff8' : '#040a07');
  }, []);

  const setMotion = useCallback((next: Motion) => {
    setMotionState(next);
    document.documentElement.setAttribute('data-motion', next);
    try {
      localStorage.setItem('echo.motion', next);
    } catch {
      /* storage may be unavailable */
    }
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme(theme === 'dark' ? 'light' : 'dark');
  }, [setTheme, theme]);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    document.documentElement.setAttribute('data-motion', motion);
  }, [theme, motion]);

  const value = useMemo(
    () => ({ theme, motion, setTheme, setMotion, toggleTheme }),
    [theme, motion, setTheme, setMotion, toggleTheme],
  );

  return <PrefsContext.Provider value={value}>{children}</PrefsContext.Provider>;
}

export function usePrefs(): PrefsContextValue {
  const context = useContext(PrefsContext);
  if (!context) throw new Error('usePrefs must be used inside PrefsProvider');
  return context;
}
