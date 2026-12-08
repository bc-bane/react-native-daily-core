import type {HybridObject} from 'react-native-nitro-modules';

export interface DailyCustomVideoSource
  extends HybridObject<{ios: 'swift'; android: 'kotlin'}> {
  pushFrame(
    width: number,
    height: number,
    dataY: ArrayBuffer,
    dataU: ArrayBuffer,
    dataV: ArrayBuffer,
    strideY: number,
    strideU: number,
    strideV: number,
    rotation: number,
    timestampNs: number,
  ): void;
}
