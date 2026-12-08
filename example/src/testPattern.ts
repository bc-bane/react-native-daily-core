import {useEffect, useRef, useState} from 'react';
import {CustomVideoSource, type CallClient, type CustomVideoFrame} from 'react-native-daily-core';

const WIDTH = 320;
const HEIGHT = 180;

export function testPatternFrame(phase: number): CustomVideoFrame {
  const dataY = new Uint8Array(WIDTH * HEIGHT);
  const chromaWidth = WIDTH / 2;
  const chromaHeight = HEIGHT / 2;
  const dataU = new Uint8Array(chromaWidth * chromaHeight);
  const dataV = new Uint8Array(chromaWidth * chromaHeight);
  for (let y = 0; y < HEIGHT; y += 1) {
    for (let x = 0; x < WIDTH; x += 1) {
      const band = Math.floor(((x + phase) % WIDTH) / 40) % 8;
      dataY[y * WIDTH + x] = 28 + band * 26;
    }
  }
  dataU.fill(96 + (phase % 80));
  dataV.fill(168 - (phase % 80));
  return {
    width: WIDTH,
    height: HEIGHT,
    dataY: dataY.buffer,
    dataU: dataU.buffer,
    dataV: dataV.buffer,
    strideY: WIDTH,
    strideU: chromaWidth,
    strideV: chromaWidth,
    rotation: 0,
    timestampNs: Math.round(performance.now() * 1_000_000),
  };
}

export function useTestPattern(client: CallClient): {
  on: boolean;
  busy: boolean;
  setEnabled: (enabled: boolean) => Promise<void>;
} {
  const source = useRef<CustomVideoSource | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const [on, setOn] = useState(false);
  const [busy, setBusy] = useState(false);

  const mounted = useRef(true);

  function stopTimer() {
    if (timer.current) {
      clearInterval(timer.current);
      timer.current = null;
    }
  }

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      stopTimer();
    };
  }, []);

  async function setEnabled(enabled: boolean) {
    if (busy) {
      return;
    }
    setBusy(true);
    try {
      if (enabled) {
        const created = new CustomVideoSource();
        try {
          await client.addCustomVideoTrack('pattern', created);
          await client.updatePublishing({customVideo: {pattern: {isPublishing: true}}});
        } catch (caught) {
          await client.removeCustomVideoTrack('pattern').catch(() => undefined);
          throw caught;
        }
        if (!mounted.current) {
          await client.removeCustomVideoTrack('pattern').catch(() => undefined);
          return;
        }
        source.current = created;
        stopTimer();
        let phase = 0;
        timer.current = setInterval(() => {
          const current = source.current;
          if (!current) {
            return;
          }
          phase = (phase + 12) % WIDTH;
          try {
            current.pushFrame(testPatternFrame(phase));
          } catch {
            // The track is already gone if the call ended between frames.
          }
        }, 125);
        setOn(true);
        return;
      }
      stopTimer();
      const hadTrack = source.current != null || on;
      source.current = null;
      setOn(false);
      if (hadTrack) {
        await client.updatePublishing({customVideo: {pattern: {isPublishing: false}}});
        await client.removeCustomVideoTrack('pattern');
      }
    } catch (caught) {
      stopTimer();
      source.current = null;
      setOn(false);
      throw caught;
    } finally {
      if (mounted.current) {
        setBusy(false);
      }
    }
  }

  return {on, busy, setEnabled};
}
