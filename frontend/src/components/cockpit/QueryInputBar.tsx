import { Button } from '@ui-sdk/react/button';
import { Field, FieldLabel } from '@ui-sdk/react/field';
import { Input } from '@ui-sdk/react/input';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Coffee, Fuel, Mic, Send, ShieldAlert, UtensilsCrossed, Zap } from 'lucide-react';

interface QueryInputBarProps {
  isLoading: boolean;
  isSpeedLocked?: boolean;
  onSubmitQuery: (queryText: string) => void;
}

const QUICK_PROMPTS = [
  {
    key: '1',
    icon: Fuel,
    iconColor: 'text-emerald-400',
    title: 'Trạm xăng',
    subtitle: 'Petrolimex tiện tuyến',
    query: 'Xe sắp hết xăng rồi, tìm trạm Petrolimex tiện đường nhất',
  },
  {
    key: '2',
    icon: Zap,
    iconColor: 'text-teal-400',
    title: 'Trạm sạc EV',
    subtitle: 'VinFast gần nhất',
    query: 'Tìm trạm sạc xe điện VinFast gần nhất',
  },
  {
    key: '3',
    icon: Coffee,
    iconColor: 'text-amber-400',
    title: 'Cà phê',
    subtitle: 'Highlands nghỉ 15p',
    query: 'Tìm quán cà phê Highlands gần đây để nghỉ ngơi',
  },
  {
    key: '4',
    icon: UtensilsCrossed,
    iconColor: 'text-rose-400',
    title: 'Quán ăn',
    subtitle: 'Ăn trưa trên tuyến',
    query: 'Tìm quán ăn ngon trên đường',
  },
] as const;

export function QueryInputBar({
  isLoading,
  isSpeedLocked = false,
  onSubmitQuery,
}: QueryInputBarProps) {
  const [inputText, setInputText] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  const handleQuickPrompt = useCallback(
    (query: string) => {
      setInputText(query);
      onSubmitQuery(query);
    },
    [onSubmitQuery]
  );

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = inputText.trim();
    if (!trimmed || isLoading) return;
    onSubmitQuery(trimmed);
  };

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const activeEl = document.activeElement;
      const isInputFocused =
        activeEl?.tagName === 'INPUT' ||
        activeEl?.tagName === 'TEXTAREA' ||
        activeEl?.tagName === 'SELECT';

      if (!isInputFocused) {
        if (e.key === '/') {
          e.preventDefault();
          inputRef.current?.focus();
        } else if (['1', '2', '3', '4'].includes(e.key)) {
          const matched = QUICK_PROMPTS.find((p) => p.key === e.key);
          if (matched && !isLoading) {
            e.preventDefault();
            handleQuickPrompt(matched.query);
          }
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isLoading, handleQuickPrompt]);

  return (
    <section className="space-y-3" aria-label="Ra lệnh tìm kiếm điểm dừng">
      <div className="flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-[13px] font-semibold text-foreground">
          <Mic className="h-4 w-4 text-primary" aria-hidden="true" />
          <span>Trợ lý dẫn đường</span>
        </h2>
        <span className="text-[13px] text-muted-foreground">
          {isSpeedLocked ? 'Khóa gõ (>8 km/h)' : 'Phím [1–4], [/]'}
        </span>
      </div>

      <div className="grid grid-cols-2 gap-2" role="group" aria-label="Lệnh tìm kiếm nhanh">
        {QUICK_PROMPTS.map((item) => {
          const Icon = item.icon;
          return (
            <Button
              key={item.key}
              disabled={isLoading}
              onClick={() => handleQuickPrompt(item.query)}
              aria-label={`Lệnh nhanh ${item.key}: ${item.title}`}
              className="group flex min-h-12 cursor-pointer flex-col justify-center gap-0.5 rounded-lg border border-input bg-secondary px-3 py-2 text-left transition-colors duration-150 hover:border-primary/60 hover:bg-accent active:scale-[0.985] disabled:pointer-events-none disabled:opacity-50"
            >
              <div className="flex w-full items-center justify-between gap-1">
                <span className="flex items-center gap-1.5 text-[13px] font-medium text-foreground">
                  <Icon className={`h-3.5 w-3.5 shrink-0 ${item.iconColor}`} aria-hidden="true" />
                  <span className="truncate">{item.title}</span>
                </span>
                <kbd className="rounded border border-border bg-background px-1.5 py-0.5 font-mono text-[13px] leading-none text-muted-foreground">
                  {item.key}
                </kbd>
              </div>
              <span className="truncate text-[13px] text-muted-foreground">{item.subtitle}</span>
            </Button>
          );
        })}
      </div>

      <form onSubmit={handleSubmit} className="space-y-2">
        <Field name="query" disabled={isSpeedLocked || isLoading}>
          <FieldLabel className="visually-hidden">Nhu cầu chặng dừng</FieldLabel>
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Input
                ref={inputRef}
                value={inputText}
                onValueChange={(value) => setInputText(value)}
                placeholder={
                  isSpeedLocked
                    ? 'Dùng phím [1–4] khi chạy nhanh'
                    : "Nhập 'Từ A đến B' hoặc tìm trạm xăng, cà phê..."
                }
                className="min-h-11 w-full rounded-lg border border-input bg-background pr-9 pl-3 text-[13px] text-foreground placeholder:text-muted-foreground transition-colors focus:border-ring focus:outline-none disabled:cursor-not-allowed disabled:opacity-50"
              />
              {!isSpeedLocked && (
                <kbd
                  className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 rounded border border-border bg-secondary px-1.5 py-0.5 font-mono text-[13px] leading-none text-muted-foreground"
                  title="Nhấn / để nhập"
                >
                  /
                </kbd>
              )}
            </div>

            <Button
              type="submit"
              disabled={isSpeedLocked || isLoading || !inputText.trim()}
              className="inline-flex min-h-11 shrink-0 cursor-pointer items-center rounded-lg bg-primary px-3.5 text-[13px] font-semibold text-primary-foreground transition-colors hover:bg-teal-400 disabled:pointer-events-none disabled:opacity-45"
            >
              <Send className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
              <span>{isLoading ? 'Đang xử lý' : 'Thực hiện'}</span>
            </Button>
          </div>
        </Field>

        {isSpeedLocked && (
          <div
            className="flex items-center gap-1.5 text-[13px] text-amber-300"
            role="alert"
            aria-live="polite"
          >
            <ShieldAlert className="h-4 w-4 shrink-0 text-amber-400" aria-hidden="true" />
            <span>An toàn tốc độ cao: dùng phím nhanh [1–4].</span>
          </div>
        )}
      </form>
    </section>
  );
}
