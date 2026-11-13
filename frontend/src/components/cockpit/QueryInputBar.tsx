import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Mic, Send, ShieldAlert } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

interface QueryInputBarProps {
  isLoading: boolean;
  isSpeedLocked?: boolean;
  onSubmitQuery: (queryText: string) => void;
}

const QUICK_PROMPTS = [
  {
    key: '1',
    emoji: '⛽',
    title: 'Cây xăng tiện đường',
    subtitle: 'Petrolimex / Cạn xăng',
    query: 'Xe sắp hết xăng rồi, tìm trạm Petrolimex tiện đường nhất',
    className:
      'border-indigo-500/30 bg-indigo-950/40 text-indigo-200 hover:bg-indigo-900/50 hover:text-white',
  },
  {
    key: '2',
    emoji: '⚡',
    title: 'Trạm sạc VinFast',
    subtitle: 'EV Charging',
    query: 'Tìm trạm sạc xe điện VinFast gần nhất',
    className:
      'border-cyan-500/30 bg-cyan-950/40 text-cyan-200 hover:bg-cyan-900/50 hover:text-white',
  },
  {
    key: '3',
    emoji: '☕',
    title: 'Cà phê Highlands',
    subtitle: 'Nghỉ ngơi 15 phút',
    query: 'Tìm quán cà phê Highlands gần đây để nghỉ ngơi',
    className:
      'border-amber-500/30 bg-amber-950/40 text-amber-200 hover:bg-amber-900/50 hover:text-white',
  },
  {
    key: '4',
    emoji: '🍜',
    title: 'Quán ăn / Ăn trưa',
    subtitle: 'Nhà hàng tiện tuyến',
    query: 'Tìm quán ăn ngon trên đường',
    className:
      'border-rose-500/30 bg-rose-950/40 text-rose-200 hover:bg-rose-900/50 hover:text-white',
  },
] as const;

export function QueryInputBar({
  isLoading,
  isSpeedLocked = false,
  onSubmitQuery,
}: QueryInputBarProps) {
  const [inputText, setInputText] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  const handleQuickPrompt = (query: string) => {
    setInputText(query);
    onSubmitQuery(query);
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = inputText.trim();
    if (!trimmed || isLoading) return;
    onSubmitQuery(trimmed);
  };

  // Keyboard shortcut listener: '/' to focus, '1'-'4' for quick prompts when outside form fields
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
  }, [isLoading]);

  return (
    <Card className="gap-2.5 border-indigo-500/40 bg-gradient-to-b from-zinc-950 to-indigo-950/30 py-3 shadow-xl ring-indigo-500/20">
      <CardHeader className="flex flex-row items-center justify-between px-3.5 pb-0">
        <CardTitle className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-indigo-300">
          <Mic className="h-3.5 w-3.5 text-indigo-400" aria-hidden="true" />
          <span>3. Ra Lệnh Trợ Lý Ảo Khi Đang Lái</span>
        </CardTitle>
        <Badge
          variant="outline"
          className="gap-1.5 border-emerald-500/30 bg-emerald-500/10 px-1.5 text-[10px] text-emerald-400"
        >
          <span className="h-1.5 w-1.5 animate-ping rounded-full bg-emerald-400" />
          <span>Live Listener</span>
        </Badge>
      </CardHeader>

      <CardContent className="space-y-2.5 px-3.5">
        <p className="text-[11px] leading-relaxed text-zinc-400">
          Khi xe <b className="text-zinc-200">đang di chuyển trên đường</b>, chọn lệnh nhanh hoặc
          gõ câu bất kỳ. Hệ thống sẽ bắt vị trí tức thời C_t để bẻ lộ trình mượt mà.
        </p>

        {/* 1-TAP IN-CABIN VOICE CHIPS (48px+ MIN TOUCH TARGET FOR AUTOMOTIVE ERGONOMICS) */}
        <div className="grid grid-cols-2 gap-1.5" role="group" aria-label="Lệnh tìm kiếm nhanh">
          {QUICK_PROMPTS.map((item) => (
            <Button
              key={item.title}
              type="button"
              variant="outline"
              disabled={isLoading}
              onClick={() => handleQuickPrompt(item.query)}
              className={`h-auto min-h-[48px] flex-col items-start justify-center gap-0.5 rounded-lg p-2.5 text-left transition ${item.className}`}
              aria-label={`Lệnh phím ${item.key}: ${item.title}`}
            >
              <div className="flex w-full items-center justify-between">
                <span className="text-[11px] font-semibold leading-tight">
                  {item.emoji} {item.title}
                </span>
                <span className="rounded bg-black/40 px-1 py-0.2 font-mono text-[9px] text-zinc-400">
                  [{item.key}]
                </span>
              </div>
              <span className="text-[9px] font-normal text-zinc-400">{item.subtitle}</span>
            </Button>
          ))}
        </div>

        {/* SEARCH FORM WITH PROGRAMMATIC LABEL (MODERN WEB GUIDANCE: ACCESSIBILITY) */}
        <form onSubmit={handleSubmit} className="relative flex flex-col gap-1 pt-0.5">
          <label htmlFor="cockpit-query-input" className="visually-hidden">
            Nhập câu lệnh tìm kiếm điểm dừng bất kỳ
          </label>

          <div className="relative flex items-center">
            <input
              id="cockpit-query-input"
              ref={inputRef}
              type="text"
              value={inputText}
              disabled={isSpeedLocked || isLoading}
              onChange={(e) => setInputText(e.target.value)}
              placeholder={
                isSpeedLocked
                  ? 'Khóa bàn phím khi đang chạy nhanh (>80 km/h)'
                  : 'Gõ lệnh bất kỳ (hoặc bấm /) rồi nhấn Enter...'
              }
              className="h-10 w-full rounded-lg border border-zinc-800 bg-zinc-900 pr-20 pl-3 text-xs text-zinc-100 placeholder-zinc-500 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 focus:outline-none disabled:cursor-not-allowed disabled:opacity-50"
            />

            <div className="absolute right-1.5 flex items-center gap-1">
              {!isSpeedLocked && (
                <kbd
                  className="hidden sm:inline-block rounded border border-zinc-700 bg-zinc-800 px-1 py-0.5 font-mono text-[9px] text-zinc-400"
                  title="Nhấn / để nhập"
                >
                  /
                </kbd>
              )}
              <Button
                type="submit"
                size="xs"
                disabled={isSpeedLocked || isLoading || !inputText.trim()}
                className="h-7 bg-indigo-600 px-3 text-[11px] font-semibold text-white shadow hover:bg-indigo-500 disabled:opacity-40"
              >
                <Send className="mr-1 h-3 w-3" aria-hidden="true" />
                {isLoading ? 'Đang dò...' : 'Gửi'}
              </Button>
            </div>
          </div>

          {isSpeedLocked && (
            <div
              className="flex items-center gap-1 text-[10px] text-amber-400"
              role="alert"
              aria-live="polite"
            >
              <ShieldAlert className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span>NHTSA Safety Lock: Sử dụng phím lệnh nhanh [1]-[4] khi tốc độ cao.</span>
            </div>
          )}
        </form>
      </CardContent>
    </Card>
  );
}
