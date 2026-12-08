import {NitroModules} from 'react-native-nitro-modules';
import type {DailyCustomAudioSource} from './specs/DailyCustomAudioSource.nitro';
import type {DailyCustomVideoSource} from './specs/DailyCustomVideoSource.nitro';

export type CustomVideoRotation = 0 | 90 | 180 | 270;

export interface CustomVideoFrame {
  width: number;
  height: number;
  /** I420 Y plane. */
  dataY: ArrayBuffer;
  /** I420 U plane. */
  dataU: ArrayBuffer;
  /** I420 V plane. */
  dataV: ArrayBuffer;
  strideY: number;
  strideU: number;
  strideV: number;
  rotation?: CustomVideoRotation;
  timestampNs: number;
}

export interface CustomAudioFrame {
  sampleRateHz: number;
  channelCount: 1 | 2;
  /** Interleaved little-endian 16-bit PCM. */
  samples: ArrayBuffer;
}

export class CustomVideoSource {
  /** @internal */
  readonly hybrid: DailyCustomVideoSource;

  constructor(hybrid?: DailyCustomVideoSource) {
    this.hybrid =
      hybrid ?? NitroModules.createHybridObject<DailyCustomVideoSource>('DailyCustomVideoSource');
  }

  pushFrame(frame: CustomVideoFrame): void {
    this.hybrid.pushFrame(
      frame.width,
      frame.height,
      frame.dataY,
      frame.dataU,
      frame.dataV,
      frame.strideY,
      frame.strideU,
      frame.strideV,
      frame.rotation ?? 0,
      frame.timestampNs,
    );
  }
}

export class CustomAudioSource {
  /** @internal */
  readonly hybrid: DailyCustomAudioSource;

  constructor(hybrid?: DailyCustomAudioSource) {
    this.hybrid =
      hybrid ?? NitroModules.createHybridObject<DailyCustomAudioSource>('DailyCustomAudioSource');
  }

  pushFrame(frame: CustomAudioFrame): void {
    this.hybrid.pushFrame(16, frame.sampleRateHz, frame.channelCount, frame.samples);
  }
}
