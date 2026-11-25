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
      <div className="flex items-center justify-between">
        <h2 className="flex items-center gap-2 text-xs font-semibold text-slate-200">
          <Mic className="h-3.5 w-3.5 text-teal-400" aria-hidden="true" />
          <span>Trợ lý dẫn đường</span>
        </h2>
        <span className="text-[11px] text-slate-400">
          {isSpeedLocked ? 'Khóa gõ (>80 km/h)' : 'Phím tắt [1–4], [/]'}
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
              className="group flex min-h-[48px] cursor-pointer flex-col justify-center gap-0.5 rounded-lg border border-white/[0.08] bg-[#171c25] px-3 py-2 text-left transition-all duration-150 hover:border-teal-500/40 hover:bg-[#1c232e] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-teal-400 active:scale-[0.985] disabled:pointer-events-none disabled:opacity-50"
            >
              <div className="flex w-full items-center justify-between gap-1">
                <span className="flex items-center gap-1.5 text-xs font-medium text-slate-100">
                  <Icon className={`h-3.5 w-3.5 shrink-0 ${item.iconColor}`} aria-hidden="true" />
                  <span className="truncate">{item.title}</span>
                </span>
                <kbd className="rounded border border-white/[0.08] bg-[#0b0e13] px-1.5 py-0.5 font-mono text-[10px] text-slate-400">
                  {item.key}
                </kbd>
              </div>
              <span className="truncate text-[11px] text-slate-400">{item.subtitle}</span>
            </Button>
          );
        })}
      </div>

      <form onSubmit={handleSubmit} className="space-y-1.5">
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
                    : 'Nhập nhu cầu (trạm sạc, cà phê...)'
                }
                className="h-10 w-full rounded-lg border border-white/[0.1] bg-[#0b0e13] pr-8 pl-3 text-xs text-slate-100 placeholder-slate-500 transition-colors focus:border-teal-500 focus:outline-none disabled:cursor-not-allowed disabled:opacity-50"
              />
              {!isSpeedLocked && (
                <kbd
                  className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 rounded border border-white/[0.08] bg-[#171c25] px-1.5 py-0.5 font-mono text-[10px] text-slate-400"
                  title="Nhấn / để nhập"
                >
                  /
                </kbd>
              )}
            </div>

            <Button
              type="submit"
              disabled={isSpeedLocked || isLoading || !inputText.trim()}
              className="inline-flex h-10 shrink-0 cursor-pointer items-center rounded-lg bg-teal-600 px-3 text-xs font-medium text-white transition-colors hover:bg-teal-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-400 disabled:pointer-events-none disabled:opacity-40"
            >
              <Send className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
              <span>{isLoading ? 'Đang dò' : 'Tìm trạm'}</span>
            </Button>
          </div>
        </Field>

        {isSpeedLocked && (
          <div
            className="flex items-center gap-1.5 text-[11px] text-amber-300"
            role="alert"
            aria-live="polite"
          >
            <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-amber-400" aria-hidden="true" />
            <span>An toàn tốc độ cao: dùng phím nhanh [1–4].</span>
          </div>
        )}
      </form>
    </section>
  );
}
