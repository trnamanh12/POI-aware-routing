import React, { useState } from 'react';
import { Volume2, VolumeX, RotateCcw, Radio } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

interface AcousticVoiceAssistantProps {
  ttsMessage: string;
  isSpeaking?: boolean;
}

export const AcousticVoiceAssistant: React.FC<AcousticVoiceAssistantProps> = ({
  ttsMessage,
  isSpeaking = true,
}) => {
  const [isMuted, setIsMuted] = useState(false);
  const [isReplaying, setIsReplaying] = useState(false);

  const handleReplay = () => {
    setIsReplaying(true);
    // Play synthesis if SpeechSynthesis is supported in browser
    if ('speechSynthesis' in window && !isMuted) {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(ttsMessage);
      utterance.lang = 'vi-VN';
      utterance.rate = 1.05;
      utterance.onend = () => setIsReplaying(false);
      utterance.onerror = () => setIsReplaying(false);
      window.speechSynthesis.speak(utterance);
    } else {
      setTimeout(() => setIsReplaying(false), 2000);
    }
  };

  const activeWave = (isSpeaking || isReplaying) && !isMuted;

  return (
    <section
      role="region"
      aria-label="Phản hồi bằng giọng nói trợ lý ảo buồng lái"
      className="w-full"
    >
      <Card className="gap-2 border-zinc-800 bg-gradient-to-b from-zinc-900/80 to-zinc-950/80 py-3 shadow-lg ring-zinc-800/80">
        <CardHeader className="flex flex-row items-center justify-between px-3.5 pb-0">
          <CardTitle className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-cyan-300">
            <Radio className="h-3.5 w-3.5 text-cyan-400" aria-hidden="true" />
            <span>Giọng Nói Trợ Lý Ảo (Cockpit TTS)</span>
          </CardTitle>

          <div className="flex items-center gap-1.5">
            {/* AUDIO EQUALIZER WAVEFORM */}
            <div
              className="flex h-4 items-center gap-0.5 px-2"
              aria-hidden="true"
              title={activeWave ? 'Đang phát âm thanh giọng nói' : 'Trạng thái chờ'}
            >
              <span
                className={`h-full w-1 rounded-full bg-cyan-400 transition-transform ${
                  activeWave ? 'animate-voice-wave-1' : 'h-1 opacity-40'
                }`}
              />
              <span
                className={`h-full w-1 rounded-full bg-blue-400 transition-transform ${
                  activeWave ? 'animate-voice-wave-2' : 'h-1 opacity-40'
                }`}
              />
              <span
                className={`h-full w-1 rounded-full bg-emerald-400 transition-transform ${
                  activeWave ? 'animate-voice-wave-3' : 'h-1 opacity-40'
                }`}
              />
              <span
                className={`h-full w-1 rounded-full bg-cyan-400 transition-transform ${
                  activeWave ? 'animate-voice-wave-4' : 'h-1 opacity-40'
                }`}
              />
              <span
                className={`h-full w-1 rounded-full bg-indigo-400 transition-transform ${
                  activeWave ? 'animate-voice-wave-5' : 'h-1 opacity-40'
                }`}
              />
            </div>

            {/* MUTE TOGGLE */}
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              onClick={() => setIsMuted((prev) => !prev)}
              className="h-6 w-6 text-zinc-400 hover:text-zinc-200"
              title={isMuted ? 'Bật âm thanh' : 'Tắt tiếng'}
              aria-label={isMuted ? 'Bật âm thanh trợ lý ảo' : 'Tắt tiếng trợ lý ảo'}
            >
              {isMuted ? (
                <VolumeX className="h-3.5 w-3.5 text-rose-400" aria-hidden="true" />
              ) : (
                <Volume2 className="h-3.5 w-3.5 text-cyan-400" aria-hidden="true" />
              )}
            </Button>

            {/* REPLAY BUTTON */}
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              onClick={handleReplay}
              className="h-6 w-6 text-zinc-400 hover:text-zinc-200"
              title="Nghe lại lời dẫn đường"
              aria-label="Nghe lại chỉ dẫn giọng nói"
            >
              <RotateCcw
                className={`h-3 w-3 ${isReplaying ? 'animate-spin text-cyan-400' : ''}`}
                aria-hidden="true"
              />
            </Button>
          </div>
        </CardHeader>

        <CardContent className="px-3.5">
          {/* ACCESSIBLE LIVE REGION FOR SCREEN READERS AND IN-CABIN DISPLAY */}
          <div
            role="status"
            aria-live="polite"
            aria-atomic="true"
            className="rounded-lg border border-cyan-500/20 bg-cyan-950/20 p-2.5"
          >
            <p className="text-xs leading-relaxed font-medium italic text-cyan-100">
              &ldquo;{ttsMessage}&rdquo;
            </p>
          </div>
        </CardContent>
      </Card>
    </section>
  );
};
