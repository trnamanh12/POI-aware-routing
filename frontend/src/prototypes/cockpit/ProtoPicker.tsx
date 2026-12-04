import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import './picker.css';

interface ProtoPickerProps {
  variants: ReadonlyArray<{ id: string; label: string }>;
  activeIndex: number;
  onSelect: (index: number) => void;
  onReplay: () => void;
  position?: 'bottom' | 'top';
}

export function ProtoPicker({
  variants,
  activeIndex,
  onSelect,
  onReplay,
  position = 'top',
}: ProtoPickerProps) {
  const pickerRef = useRef<HTMLElement | null>(null);
  const highlightRef = useRef<HTMLSpanElement | null>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [ready, setReady] = useState(false);

  const moveHighlight = useCallback(() => {
    const el = itemRefs.current[activeIndex];
    const highlight = highlightRef.current;
    if (!el || !highlight) return;
    highlight.style.width = `${el.offsetWidth}px`;
    highlight.style.transform = `translateX(${el.offsetLeft}px)`;
  }, [activeIndex]);

  useLayoutEffect(() => {
    moveHighlight();
  }, [moveHighlight, variants.length]);

  useEffect(() => {
    let raf2 = 0;
    const raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => setReady(true));
    });
    window.addEventListener('resize', moveHighlight);
    return () => {
      cancelAnimationFrame(raf1);
      cancelAnimationFrame(raf2);
      window.removeEventListener('resize', moveHighlight);
    };
  }, [moveHighlight]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (/^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) || target.isContentEditable)
      ) {
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      const num = parseInt(e.key, 10);
      if (num >= 1 && num <= variants.length) {
        onSelect(num - 1);
      } else if (e.key === 'ArrowRight') {
        onSelect((activeIndex + 1) % variants.length);
      } else if (e.key === 'ArrowLeft') {
        onSelect((activeIndex - 1 + variants.length) % variants.length);
      } else if (e.key === 'r' || e.key === 'R') {
        onReplay();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [activeIndex, onReplay, onSelect, variants.length]);

  return (
    <nav
      ref={pickerRef}
      className="proto-picker"
      aria-label="Prototype variants"
      data-position={position === 'top' ? 'top' : undefined}
      data-ready={ready ? '' : undefined}
    >
      <span ref={highlightRef} className="proto-picker-highlight" aria-hidden="true" />
      {variants.map((variant, index) => {
        const isActive = index === activeIndex;
        return (
          <button
            key={variant.id}
            ref={(node) => {
              itemRefs.current[index] = node;
            }}
            type="button"
            className="proto-picker-item"
            data-active={isActive ? '' : undefined}
            aria-current={isActive ? 'true' : undefined}
            onClick={() => onSelect(index)}
          >
            {variant.label}
          </button>
        );
      })}
      <span className="proto-picker-divider" aria-hidden="true" />
      <button
        type="button"
        className="proto-picker-item proto-picker-replay"
        aria-label="Replay animation (R)"
        onClick={onReplay}
      >
        ↻
      </button>
    </nav>
  );
}
