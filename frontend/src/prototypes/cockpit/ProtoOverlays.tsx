import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandGroupLabel,
  CommandInput,
  CommandItem,
  CommandItemIcon,
  CommandList,
} from '@ui-sdk/react/command';
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogTitle,
} from '@ui-sdk/react/dialog';
import { Button } from '@ui-sdk/react/button';
import {
  AlertTriangle,
  Coffee,
  Crosshair,
  Download,
  Fuel,
  Play,
  RotateCcw,
  Search,
  UtensilsCrossed,
  X,
  Zap,
} from 'lucide-react';
import type { ProtoSimMode } from './mockData';

interface ProtoOverlaysProps {
  simMode: ProtoSimMode;
  outOfCoverage: boolean;
  onRecoverDefault: () => void;
}

export function ProtoMapStateOverlays({
  simMode,
  outOfCoverage,
  onRecoverDefault,
}: ProtoOverlaysProps) {
  return (
    <>
      {simMode === 'loading' && (
        <div
          role="status"
          className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center bg-[#0d1015]/60 backdrop-blur-xs"
        >
          <div className="flex items-center gap-2.5 rounded-xl border border-border bg-card px-4 py-3 text-[13px] font-medium text-foreground shadow-2xl">
            <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-primary" />
            <span>Đang nạp mạng lưới OSM &amp; tính tuyến mặc định S → D...</span>
          </div>
        </div>
      )}

      {simMode === 'empty' && (
        <div className="absolute inset-0 z-30 flex items-center justify-center p-4">
          <div className="max-w-sm space-y-3 rounded-xl border border-border bg-card p-4 text-center shadow-2xl">
            <div className="text-[13px] font-semibold text-foreground">
              Chưa có tuyến đường đang hoạt động
            </div>
            <p className="text-[12px] text-muted-foreground">
              Chọn S/D mới hoặc khôi phục tuyến mặc định Vĩnh Tuy → VinUniversity.
            </p>
            <Button
              onClick={onRecoverDefault}
              className="inline-flex min-h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-lg bg-primary px-4 text-[13px] font-semibold text-primary-foreground"
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              <span>Khôi phục tuyến mặc định</span>
            </Button>
          </div>
        </div>
      )}

      {outOfCoverage && simMode !== 'empty' && (
        <div
          role="alert"
          className="absolute top-16 left-1/2 z-30 flex -translate-x-1/2 items-center gap-3 rounded-xl border border-amber-500/45 bg-card px-4 py-2 text-[12px] shadow-2xl"
        >
          <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" aria-hidden="true" />
          <span className="text-amber-200">
            Điểm đã chọn nằm ngoài vùng phủ OSM (&gt;500m).
          </span>
          <Button
            onClick={onRecoverDefault}
            className="inline-flex min-h-8 cursor-pointer items-center rounded-lg bg-amber-400 px-2.5 text-[12px] font-semibold text-slate-950"
          >
            Về vùng phủ
          </Button>
        </div>
      )}
    </>
  );
}

interface ProtoCommandDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onAction: (id: string) => void;
}

export function ProtoCommandDialog({
  open,
  onOpenChange,
  onAction,
}: ProtoCommandDialogProps) {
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
            className="inline-flex min-h-10 min-w-10 cursor-pointer items-center justify-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </DialogClose>
        </div>

        <Command onAction={onAction} className="flex flex-col">
          <div className="flex items-center gap-2 border-b border-border px-3.5">
            <Search className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <CommandInput
              aria-label="Tìm lệnh"
              placeholder="Tìm trạm xăng, sạc EV, cà phê hoặc thao tác..."
              className="min-h-11 w-full bg-transparent text-sm text-foreground placeholder:text-muted-foreground focus:outline-none"
            />
          </div>
          <CommandEmpty className="px-4 py-6 text-center text-[13px] text-muted-foreground">
            Không tìm thấy lệnh phù hợp.
          </CommandEmpty>
          <CommandList className="max-h-72 overflow-y-auto p-2">
            <CommandGroup>
              <CommandGroupLabel className="px-2.5 py-1 text-[12px] font-medium text-muted-foreground">
                Gợi ý điểm dừng
              </CommandGroupLabel>
              <CommandItem value="fuel" className="flex min-h-10 cursor-pointer items-center gap-2.5 rounded-lg px-3 text-[13px] outline-none data-highlighted:bg-accent">
                <CommandItemIcon><Fuel className="h-4 w-4 text-emerald-400" /></CommandItemIcon>
                <span>Tìm trạm xăng Petrolimex</span>
              </CommandItem>
              <CommandItem value="ev_charging" className="flex min-h-10 cursor-pointer items-center gap-2.5 rounded-lg px-3 text-[13px] outline-none data-highlighted:bg-accent">
                <CommandItemIcon><Zap className="h-4 w-4 text-teal-400" /></CommandItemIcon>
                <span>Tìm trạm sạc EV VinFast</span>
              </CommandItem>
              <CommandItem value="cafe" className="flex min-h-10 cursor-pointer items-center gap-2.5 rounded-lg px-3 text-[13px] outline-none data-highlighted:bg-accent">
                <CommandItemIcon><Coffee className="h-4 w-4 text-amber-400" /></CommandItemIcon>
                <span>Tìm cà phê Highlands</span>
              </CommandItem>
              <CommandItem value="restaurant" className="flex min-h-10 cursor-pointer items-center gap-2.5 rounded-lg px-3 text-[13px] outline-none data-highlighted:bg-accent">
                <CommandItemIcon><UtensilsCrossed className="h-4 w-4 text-rose-400" /></CommandItemIcon>
                <span>Tìm quán ăn trên tuyến</span>
              </CommandItem>
            </CommandGroup>
            <CommandGroup>
              <CommandGroupLabel className="px-2.5 py-1 text-[12px] font-medium text-muted-foreground">
                Điều khiển &amp; Xuất dữ liệu
              </CommandGroupLabel>
              <CommandItem value="toggle-drive" className="flex min-h-10 cursor-pointer items-center gap-2.5 rounded-lg px-3 text-[13px] outline-none data-highlighted:bg-accent">
                <CommandItemIcon><Play className="h-4 w-4 text-primary" /></CommandItemIcon>
                <span>Bắt đầu / Tạm dừng lái xe</span>
              </CommandItem>
              <CommandItem value="pick-map" className="flex min-h-10 cursor-pointer items-center gap-2.5 rounded-lg px-3 text-[13px] outline-none data-highlighted:bg-accent">
                <CommandItemIcon><Crosshair className="h-4 w-4 text-primary" /></CommandItemIcon>
                <span>Chọn S / D trên bản đồ</span>
              </CommandItem>
              <CommandItem value="export-json" className="flex min-h-10 cursor-pointer items-center gap-2.5 rounded-lg px-3 text-[13px] outline-none data-highlighted:bg-accent">
                <CommandItemIcon><Download className="h-4 w-4 text-primary" /></CommandItemIcon>
                <span>Xuất Test Case (JSON)</span>
              </CommandItem>
            </CommandGroup>
          </CommandList>
        </Command>
      </DialogContent>
    </Dialog>
  );
}
