import { useState, type FormEvent } from 'react';
import { Mic, Send } from 'lucide-react';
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
    emoji: '⛽',
    title: 'Cây xăng tiện đường',
    subtitle: 'Petrolimex / Cạn xăng',
    query: 'Xe sắp hết xăng rồi, tìm trạm Petrolimex tiện đường nhất',
    className:
      'border-indigo-500/30 bg-indigo-950/40 text-indigo-200 hover:bg-indigo-900/50 hover:text-white',
  },
  {
    emoji: '⚡',
    title: 'Trạm sạc VinFast',
    subtitle: 'EV Charging',
    query: 'Tìm trạm sạc xe điện VinFast gần nhất',
    className:
      'border-cyan-500/30 bg-cyan-950/40 text-cyan-200 hover:bg-cyan-900/50 hover:text-white',
  },
  {
    emoji: '☕',
    title: 'Cà phê Highlands',
    subtitle: 'Nghỉ ngơi 15 phút',
    query: 'Tìm quán cà phê Highlands gần đây để nghỉ ngơi',
    className:
      'border-amber-500/30 bg-amber-950/40 text-amber-200 hover:bg-amber-900/50 hover:text-white',
  },
  {
    emoji: '🍜',
    title: 'Quán ăn / Ăn trưa',
    subtitle: 'Nhà hàng tiện tuyến',
    query: 'Tìm quán ăn ngon trên đường',
    className:
      'border-rose-500/30 bg-rose-950/40 text-rose-200 hover:bg-rose-900/50 hover:text-white',
  },
] as const;

export function QueryInputBar({ isLoading, isSpeedLocked = false, onSubmitQuery }: QueryInputBarProps) {
  const [inputText, setInputText] = useState('');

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

  return (
    <Card className="gap-2.5 border-indigo-500/40 bg-gradient-to-b from-zinc-950 to-indigo-950/30 py-3 shadow-xl ring-indigo-500/20">
      <CardHeader className="flex flex-row items-center justify-between px-3.5 pb-0">
        <CardTitle className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-indigo-300">
          <Mic className="h-3.5 w-3.5 text-indigo-400" />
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

        <div className="grid grid-cols-2 gap-1.5">
          {QUICK_PROMPTS.map((item) => (
            <Button
              key={item.title}
              type="button"
              variant="outline"
              disabled={isLoading}
              onClick={() => handleQuickPrompt(item.query)}
              className={`h-auto flex-col items-start gap-0.5 rounded-lg p-2 text-left transition ${item.className}`}
            >
              <span className="text-[11px] font-semibold leading-tight">
                {item.emoji} {item.title}
              </span>
              <span className="text-[9px] font-normal text-zinc-400">{item.subtitle}</span>
            </Button>
          ))}
        </div>

        <form onSubmit={handleSubmit} className="relative flex items-center gap-1.5 pt-0.5">
          <input
            type="text"
            value={inputText}
            disabled={isSpeedLocked || isLoading}
            onChange={(e) => setInputText(e.target.value)}
            placeholder={
              isSpeedLocked
                ? 'NHTSA Lockout (>8 km/h): Keyboard disabled while moving'
                : 'Hoặc gõ câu lệnh tùy ý rồi nhấn Enter...'
            }
            className="h-9 w-full rounded-lg border border-zinc-800 bg-zinc-900 pr-16 pl-3 text-xs text-zinc-100 placeholder-zinc-500 focus:border-indigo-500 focus:outline-none disabled:cursor-not-allowed disabled:opacity-50"
          />
          <Button
            type="submit"
            size="xs"
            disabled={isSpeedLocked || isLoading || !inputText.trim()}
            className="absolute right-1.5 bg-indigo-600 px-2.5 text-[11px] font-semibold text-white hover:bg-indigo-500"
          >
            <Send className="mr-1 h-3 w-3" />
            {isLoading ? '...' : 'Gửi'}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
