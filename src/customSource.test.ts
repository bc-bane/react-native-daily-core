const pushVideo = jest.fn();
const pushAudio = jest.fn();

jest.mock('react-native-nitro-modules', () => ({
  NitroModules: {
    createHybridObject: (name: string) =>
      name === 'DailyCustomAudioSource' ? {pushFrame: pushAudio} : {pushFrame: pushVideo},
  },
}));

import {CustomAudioSource, CustomVideoSource} from './customSource';

describe('custom sources', () => {
  beforeEach(() => {
    pushVideo.mockClear();
    pushAudio.mockClear();
  });

  test('video frames are I420 planes passed straight to the native source', () => {
    const source = new CustomVideoSource();
    const dataY = new ArrayBuffer(8);
    const dataU = new ArrayBuffer(2);
    const dataV = new ArrayBuffer(2);
    source.pushFrame({
      width: 4,
      height: 2,
      dataY,
      dataU,
      dataV,
      strideY: 4,
      strideU: 2,
      strideV: 2,
      timestampNs: 1000,
    });
    expect(pushVideo).toHaveBeenCalledWith(4, 2, dataY, dataU, dataV, 4, 2, 2, 0, 1000);
  });

  test('audio frames are 16-bit interleaved PCM', () => {
    const source = new CustomAudioSource();
    const samples = new ArrayBuffer(4);
    source.pushFrame({sampleRateHz: 48000, channelCount: 1, samples});
    expect(pushAudio).toHaveBeenCalledWith(16, 48000, 1, samples);
  });
});