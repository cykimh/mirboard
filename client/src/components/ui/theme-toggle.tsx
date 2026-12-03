import { Moon, Sun } from 'lucide-react';
import { Button, type ButtonProps } from '@/components/ui/button';
import { useThemeStore } from '@/features/theme/themeStore';

interface Props {
  /** D-361 — 메인은 외곽선 네모 버튼(`outline`)으로 쓴다. 기본은 예전처럼 `ghost`. */
  variant?: ButtonProps['variant'];
  className?: string;
}

/** Phase 20a (D-76) — 라이트/다크 토글. `<html>.dark` + localStorage 영속. */
export function ThemeToggle({ variant = 'ghost', className }: Props = {}) {
  const theme = useThemeStore((s) => s.theme);
  const toggle = useThemeStore((s) => s.toggle);
  return (
    <Button
      type="button"
      variant={variant}
      size="icon"
      className={className}
      onClick={toggle}
      aria-label={theme === 'dark' ? '라이트 모드로' : '다크 모드로'}
      title={theme === 'dark' ? '라이트 모드로' : '다크 모드로'}
    >
      {theme === 'dark' ? (
        <Sun className="h-4 w-4" />
      ) : (
        <Moon className="h-4 w-4" />
      )}
    </Button>
  );
}
