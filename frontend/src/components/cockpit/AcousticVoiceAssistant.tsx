import React, { useState } from 'react';
import { Button } from '@ui-sdk/react/button';
import { Toggle, ToggleIcon } from '@ui-sdk/react/toggle';
import { Radio, RotateCcw, Volume2, VolumeX } from 'lucide-react';

interface AcousticVoiceAssistantProps {
  ttsMessage: string;
  isSpeaking?: boolean;
}

export const AcousticVoiceAssistant: React.FC<AcousticVoiceAssistantProps> = ({
  ttsMessage,
  isSpeaking = false,
}) => {
  const [isMuted, setIsMuted] = useState(false);
  const [isReplaying, setIsReplaying] = useState(false);

  const handleReplay = () => {
    setIsReplaying(true);
    if ('speechSynthesis' in window && !isMuted) {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(ttsMessage);
      utterance.lang = 'vi-VN';
      utterance.rate = 1.05;
      utterance.onend = () => setIsReplaying(false);
      utterance.onerror = () => setIsReplaying(false);
      window.speechSynthesis.speak(utterance);
    } else {
      setTimeout(() => setIsReplaying(false), 1800);
    }
  };

  const activeWave = (isSpeaking || isReplaying) && !isMuted;

  return (
    <section
      role="region"
      aria-label="Phản hồi giọng nói trợ lý buồng lái"
      className="space-y-2.5"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-[13px] font-semibold text-foreground">
          <Radio className="h-4 w-4 text-primary" aria-hidden="true" />
          <span>Phản hồi giọng nói (TTS)</span>
        </h2>

        <div className="flex items-center gap-1">
          <div
            className="mr-1 flex h-4 items-center gap-0.5 px-1"
            aria-hidden="true"
            title={activeWave ? 'Đang phát âm thanh' : 'Chế độ chờ'}
          >
            <span
              className={`w-0.5 rounded-full bg-teal-400 transition-all ${
                activeWave ? 'h-full animate-voice-wave-1' : 'h-1.5 opacity-35'
              }`}
            />
            <span
              className={`w-0.5 rounded-full bg-teal-400 transition-all ${
                activeWave ? 'h-full animate-voice-wave-2' : 'h-2 opacity-35'
              }`}
            />
            <span
              className={`w-0.5 rounded-full bg-emerald-400 transition-all ${
                activeWave ? 'h-full animate-voice-wave-3' : 'h-1.5 opacity-35'
              }`}
            />
            <span
              className={`w-0.5 rounded-full bg-teal-400 transition-all ${
                activeWave ? 'h-full animate-voice-wave-4' : 'h-2.5 opacity-35'
              }`}
            />
            <span
              className={`w-0.5 rounded-full bg-sky-400 transition-all ${
                activeWave ? 'h-full animate-voice-wave-5' : 'h-1.5 opacity-35'
              }`}
            />
          </div>

          <Toggle
            pressed={isMuted}
            onPressedChange={setIsMuted}
            className="inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-lg border border-transparent text-muted-foreground transition-colors hover:bg-accent hover:text-foreground data-pressed:border-rose-500/40 data-pressed:bg-rose-500/15 data-pressed:text-rose-300"
            title={isMuted ? 'Bật âm thanh' : 'Tắt tiếng'}
            aria-label={isMuted ? 'Bật âm thanh trợ lý ảo' : 'Tắt tiếng trợ lý ảo'}
          >
            <ToggleIcon>
              {isMuted ? (
                <VolumeX className="h-4 w-4 text-rose-400" aria-hidden="true" />
              ) : (
                <Volume2 className="h-4 w-4 text-primary" aria-hidden="true" />
              )}
            </ToggleIcon>
          </Toggle>

          <Button
            onClick={handleReplay}
            className="inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
            title="Nghe lại lời dẫn đường"
            aria-label="Nghe lại chỉ dẫn giọng nói"
          >
            <RotateCcw
              className={`h-4 w-4 ${isReplaying ? 'animate-spin text-primary' : ''}`}
              aria-hidden="true"
            />
          </Button>
        </div>
      </div>

      <div
        role="status"
        aria-live="polite"
        aria-atomic="true"
        className="rounded-lg border border-border bg-background px-3 py-2.5"
      >
        <p className="text-[13px] leading-relaxed text-secondary-foreground">“{ttsMessage}”</p>
      </div>
    </section>
  );
};
