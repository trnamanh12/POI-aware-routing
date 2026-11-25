import React, { useState } from 'react';
import { Radio, RotateCcw, Volume2, VolumeX } from 'lucide-react';
import { Button } from '@/components/ui/button';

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
      className="space-y-2"
    >
      <div className="flex items-center justify-between">
        <h2 className="flex items-center gap-2 text-xs font-semibold text-slate-200">
          <Radio className="h-3.5 w-3.5 text-teal-400" aria-hidden="true" />
          <span>Phản hồi giọng nói (TTS)</span>
        </h2>

        <div className="flex items-center gap-1">
          {/* Audio Equalizer */}
          <div
            className="mr-1 flex h-3.5 items-center gap-0.5 px-1"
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

          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            onClick={() => setIsMuted((prev) => !prev)}
            className="h-7 w-7 text-slate-400 hover:bg-white/[0.06] hover:text-slate-100"
            title={isMuted ? 'Bật âm thanh' : 'Tắt tiếng'}
            aria-label={isMuted ? 'Bật âm thanh trợ lý ảo' : 'Tắt tiếng trợ lý ảo'}
          >
            {isMuted ? (
              <VolumeX className="h-3.5 w-3.5 text-rose-400" aria-hidden="true" />
            ) : (
              <Volume2 className="h-3.5 w-3.5 text-teal-400" aria-hidden="true" />
            )}
          </Button>

          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            onClick={handleReplay}
            className="h-7 w-7 text-slate-400 hover:bg-white/[0.06] hover:text-slate-100"
            title="Nghe lại lời dẫn đường"
            aria-label="Nghe lại chỉ dẫn giọng nói"
          >
            <RotateCcw
              className={`h-3.5 w-3.5 ${isReplaying ? 'animate-spin text-teal-400' : ''}`}
              aria-hidden="true"
            />
          </Button>
        </div>
      </div>

      <div
        role="status"
        aria-live="polite"
        aria-atomic="true"
        className="rounded-lg border border-white/[0.08] bg-[#0b0e13] px-3 py-2.5"
      >
        <p className="text-xs leading-relaxed text-slate-300">“{ttsMessage}”</p>
      </div>
    </section>
  );
};
