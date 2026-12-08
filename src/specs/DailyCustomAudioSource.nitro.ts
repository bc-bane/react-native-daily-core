import type {HybridObject} from 'react-native-nitro-modules';

export interface DailyCustomAudioSource
  extends HybridObject<{ios: 'swift'; android: 'kotlin'}> {
  pushFrame(
    bitsPerSample: number,
    sampleRateHz: number,
    channelCount: number,
    samples: ArrayBuffer,
  ): void;
}
