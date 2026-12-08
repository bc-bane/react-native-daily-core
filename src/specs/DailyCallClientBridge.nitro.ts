import type {HybridObject} from 'react-native-nitro-modules';
import type {DailyCustomAudioSource} from './DailyCustomAudioSource.nitro';
import type {DailyCustomVideoSource} from './DailyCustomVideoSource.nitro';

export interface DailyCallClientEvent {
  clientId: number;
  type: string;
  payloadJson: string;
}

export interface DailyCallClientBridge
  extends HybridObject<{ios: 'swift'; android: 'kotlin'}> {
  createClient(): Promise<number>;
  destroyClient(clientId: number): void;
  perform(
    clientId: number,
    action: string,
    payloadJson: string,
  ): Promise<string>;
  setEventListener(listener: (event: DailyCallClientEvent) => void): void;
  setAudioLevelListener(
    listener: (clientId: number, audioLevel: number, participantId: string) => void,
  ): void;
  setRemoteAudioLevelsListener(
    listener: (clientId: number, levelsJson: string) => void,
  ): void;
  addCustomVideoTrack(
    clientId: number,
    name: string,
    source: DailyCustomVideoSource,
  ): Promise<void>;
  updateCustomVideoTrack(
    clientId: number,
    name: string,
    source: DailyCustomVideoSource,
  ): Promise<void>;
  removeCustomVideoTrack(clientId: number, name: string): Promise<void>;
  addCustomAudioTrack(
    clientId: number,
    name: string,
    source: DailyCustomAudioSource,
  ): Promise<void>;
  updateCustomAudioTrack(
    clientId: number,
    name: string,
    source: DailyCustomAudioSource,
  ): Promise<void>;
  removeCustomAudioTrack(clientId: number, name: string): Promise<void>;
  captureVideoFrame(
    clientId: number,
    participantId: string,
    videoSource: string,
    onFrame: (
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
    ) => void,
  ): Promise<void>;
}
