import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandGroupLabel,
  CommandInput,
  CommandItem,
  CommandItemIcon,
  CommandList,
  CommandSeparator,
} from '@ui-sdk/react/command';
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogTitle,
} from '@ui-sdk/react/dialog';
import {
  ClipboardCheck,
  Coffee,
  Crosshair,
  Download,
  Fuel,
  Pause,
  Play,
  RotateCcw,
  Search,
  UtensilsCrossed,
  X,
  Zap,
} from 'lucide-react';

interface CockpitCommandDialogProps {
  open: boolean;
  isDriving: boolean;
  onOpenChange: (open: boolean) => void;
  onAction: (actionId: string) => void;
}

export function CockpitCommandDialog({
  open,
  isDriving,
  onOpenChange,
  onAction,
}: CockpitCommandDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogBackdrop className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs" />
      <DialogContent className="fixed top-[14vh] left-1/2 z-50 w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 overflow-hidden rounded-2xl border border-border bg-card shadow-2xl">
        <div className="flex items-center justify-between border-b border-border px-4 py-2.5">
          <DialogTitle className="text-[13px] font-semibold text-foreground">
            Bảng lệnh điều hướng nhanh
          </DialogTitle>
          <DialogClose
            aria-label="Đóng bảng lệnh"
            className="inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </DialogClose>
        </div>

        <Command onAction={onAction} className="flex flex-col">
          <div className="flex items-center gap-2 border-b border-border px-3.5">
            <Search className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <CommandInput
              aria-label="Tìm lệnh hoặc điểm dừng"
              placeholder="Tìm trạm xăng, sạc EV, cà phê hoặc thao tác..."
              className="min-h-12 w-full bg-transparent text-sm text-foreground placeholder:text-muted-foreground focus:outline-none"
            />
          </div>

          <CommandEmpty className="px-4 py-8 text-center text-[13px] text-muted-foreground">
            Không tìm thấy lệnh phù hợp.
          </CommandEmpty>

          <CommandList className="cockpit-scroll max-h-80 overflow-y-auto p-2">
            <CommandGroup>
              <CommandGroupLabel className="px-2.5 py-1.5 text-[13px] font-medium text-muted-foreground">
                Gợi ý điểm dừng tiện tuyến
              </CommandGroupLabel>
              <CommandItem
                value="query-fuel"
                keywords={['xang', 'petrolimex', 'fuel']}
                className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-lg px-3 text-[13px] text-foreground outline-none data-highlighted:bg-accent"
              >
                <CommandItemIcon>
                  <Fuel className="h-4 w-4 text-emerald-400" />
                </CommandItemIcon>
                <span>Tìm trạm xăng Petrolimex gần tuyến</span>
              </CommandItem>
              <CommandItem
                value="query-ev"
                keywords={['sac', 'ev', 'vinfast']}
                className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-lg px-3 text-[13px] text-foreground outline-none data-highlighted:bg-accent"
              >
                <CommandItemIcon>
                  <Zap className="h-4 w-4 text-teal-400" />
                </CommandItemIcon>
                <span>Tìm trạm sạc EV VinFast gần nhất</span>
              </CommandItem>
              <CommandItem
                value="query-cafe"
                keywords={['cafe', 'highlands', 'coffee']}
                className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-lg px-3 text-[13px] text-foreground outline-none data-highlighted:bg-accent"
              >
                <CommandItemIcon>
                  <Coffee className="h-4 w-4 text-amber-400" />
                </CommandItemIcon>
                <span>Tìm quán cà phê Highlands nghỉ ngơi</span>
              </CommandItem>
              <CommandItem
                value="query-food"
                keywords={['an', 'nha hang', 'restaurant']}
                className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-lg px-3 text-[13px] text-foreground outline-none data-highlighted:bg-accent"
              >
                <CommandItemIcon>
                  <UtensilsCrossed className="h-4 w-4 text-rose-400" />
                </CommandItemIcon>
                <span>Tìm quán ăn trên tuyến</span>
              </CommandItem>
            </CommandGroup>

            <CommandSeparator className="my-1.5 h-px bg-border" />

            <CommandGroup>
              <CommandGroupLabel className="px-2.5 py-1.5 text-[13px] font-medium text-muted-foreground">
                Điều khiển mô phỏng &amp; bản đồ
              </CommandGroupLabel>
              <CommandItem
                value="toggle-drive"
                className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-lg px-3 text-[13px] text-foreground outline-none data-highlighted:bg-accent"
              >
                <CommandItemIcon>
                  {isDriving ? (
                    <Pause className="h-4 w-4 text-amber-400" />
                  ) : (
                    <Play className="h-4 w-4 text-primary" />
                  )}
                </CommandItemIcon>
                <span>{isDriving ? 'Tạm dừng mô phỏng xe' : 'Bắt đầu lái xe mô phỏng'}</span>
              </CommandItem>
              <CommandItem
                value="reset-trip"
                className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-lg px-3 text-[13px] text-foreground outline-none data-highlighted:bg-accent"
              >
                <CommandItemIcon>
                  <RotateCcw className="h-4 w-4 text-muted-foreground" />
                </CommandItemIcon>
                <span>Đặt lại xe về điểm xuất phát (S)</span>
              </CommandItem>
              <CommandItem
                value="pick-map"
                className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-lg px-3 text-[13px] text-foreground outline-none data-highlighted:bg-accent"
              >
                <CommandItemIcon>
                  <Crosshair className="h-4 w-4 text-primary" />
                </CommandItemIcon>
                <span>Chọn điểm S / D trực tiếp trên bản đồ</span>
              </CommandItem>
              <CommandItem
                value="toggle-audit"
                className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-lg px-3 text-[13px] text-foreground outline-none data-highlighted:bg-accent"
              >
                <CommandItemIcon>
                  <ClipboardCheck className="h-4 w-4 text-emerald-400" />
                </CommandItemIcon>
                <span>Ẩn / hiện bảng Thẩm định bất biến</span>
              </CommandItem>
              <CommandItem
                value="export-json"
                className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-lg px-3 text-[13px] text-foreground outline-none data-highlighted:bg-accent"
              >
                <CommandItemIcon>
                  <Download className="h-4 w-4 text-primary" />
                </CommandItemIcon>
                <span>Xuất Test Case (JSON)</span>
              </CommandItem>
            </CommandGroup>
          </CommandList>
        </Command>
      </DialogContent>
    </Dialog>
  );
}
