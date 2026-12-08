import type {Participant} from './types';

const listeners: Array<(event: {clientId: number; type: string; payload: unknown}) => void> = [];

const native = {
  createClient: jest.fn(async () => 7),
  destroyClient: jest.fn(),
  perform: jest.fn(
    async (_clientId: number, _action: string, _payloadJson: string) => '{}',
  ),
  addCustomVideoTrack: jest.fn(async () => undefined),
  updateCustomVideoTrack: jest.fn(async () => undefined),
  removeCustomVideoTrack: jest.fn(async () => undefined),
  addCustomAudioTrack: jest.fn(async () => undefined),
  updateCustomAudioTrack: jest.fn(async () => undefined),
  removeCustomAudioTrack: jest.fn(async () => undefined),
  captureVideoFrame: jest.fn(
    async (
      _clientId: number,
      _participantId: string,
      _videoSource: string,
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
    ) => {
      onFrame(2, 2, new ArrayBuffer(4), new ArrayBuffer(1), new ArrayBuffer(1), 2, 1, 1, 90, 42);
    },
  ),
};

jest.mock('./NitroDailyCallClient', () => ({
  __esModule: true,
  getNativeDailyCallClientModule: () => native,
  subscribeDailyCallClientEvents: (
    handler: (event: {clientId: number; type: string; payload: unknown}) => void,
  ) => {
    listeners.push(handler);
    return {
      remove: () => {
        const index = listeners.indexOf(handler);
        if (index >= 0) {
          listeners.splice(index, 1);
        }
      },
    };
  },
  subscribeDailyAudioLevels: () => ({remove() {}}),
  subscribeDailyRemoteAudioLevels: () => ({remove() {}}),
}));

import {CallClient} from './CallClient';
import {DailyCallError} from './errors';
import {wireError} from './contract/wire';

function participant(id: string, userName: string): Participant {
  return {
    id,
    info: {isLocal: id === 'local', isOwner: false, userId: null, userName},
    media: null,
  };
}

function emit(clientId: number, type: string, payload: unknown): void {
  listeners.forEach(listener => listener({clientId, type, payload}));
}

async function createCall(): Promise<CallClient> {
  return CallClient.create();
}

describe('CallClient cache', () => {
  beforeEach(() => {
    listeners.splice(0, listeners.length);
    native.createClient.mockClear();
    native.destroyClient.mockClear();
    native.perform.mockReset();
    native.perform.mockResolvedValue('{}');
  });

  test('join and leave refetch participants; local stays an object after leave', async () => {
    const local = participant('local', 'Ada');
    let snapshotCalls = 0;
    native.perform.mockImplementation(async (_id: number, action: string) => {
      if (action === 'snapshot') {
        snapshotCalls += 1;
        if (snapshotCalls === 1) {
          return JSON.stringify({
            callState: 'initialized',
            participants: {local, all: {}},
          });
        }
        return JSON.stringify({
          callState: 'left',
          participants: {local, all: {local}},
        });
      }
      if (action === 'join') {
        return JSON.stringify({
          callState: 'joined',
          participants: {local, all: {local}},
        });
      }
      if (action === 'leave') {
        return JSON.stringify({
          callState: 'left',
          participants: {local, all: {local}},
        });
      }
      return '{}';
    });

    const call = await createCall();
    expect(call.callState()).toBe('initialized');
    await call.join({url: 'https://example.daily.co/room'});
    expect(call.callState()).toBe('joined');
    expect(call.participants().all.local?.info.userName).toBe('Ada');

    await call.leave();
    expect(call.callState()).toBe('left');
    expect(call.participants().local?.info.userName).toBe('Ada');
    expect(call.subscriptions()).toEqual({});
  });

  test('participant events update participants().all', async () => {
    const call = await createCall();
    const remote = participant('remote', 'Grace');
    emit(call.id, 'participantJoined', remote);
    expect(call.participants().all.remote?.info.userName).toBe('Grace');

    emit(call.id, 'participantUpdated', participant('remote', 'Grace Hopper'));
    expect(call.participants().all.remote?.info.userName).toBe('Grace Hopper');

    emit(call.id, 'participantLeft', {
      participant: remote,
      reason: 'leftCall',
    });
    expect(call.participants().all.remote).toBeUndefined();
  });

  test('input, publishing, and subscription events update the getters', async () => {
    const call = await createCall();
    emit(call.id, 'inputsUpdated', {
      camera: {isEnabled: true},
      microphone: {isEnabled: false},
      screenVideo: {isEnabled: false},
    });
    expect(call.inputs().camera.isEnabled).toBe(true);

    emit(call.id, 'publishingUpdated', {
      camera: {
        isPublishing: true,
        sendSettings: {
          allowAdaptiveLayers: true,
          preferredCodec: 'h265',
          startBitrate: 800000,
          adaptiveLayerMaxBitrate: 1200000,
        },
      },
      microphone: {isPublishing: false},
      screenVideo: {
        isPublishing: false,
        sendSettings: {
          allowAdaptiveLayers: true,
          preferredCodec: 'vp8',
          startBitrate: 1000000,
          adaptiveLayerMaxBitrate: null,
        },
      },
    });
    expect(call.publishing().camera.isPublishing).toBe(true);
    expect(call.publishing().camera.sendSettings.preferredCodec).toBe('h265');
    expect(call.publishing().camera.sendSettings.adaptiveLayerMaxBitrate).toBe(1200000);

    emit(call.id, 'subscriptionsUpdated', {
      remote: {
        profile: 'base',
        media: {camera: 'subscribed', microphone: 'unsubscribed'},
      },
    });
    expect(call.subscriptions().remote?.profile).toBe('base');
    expect(call.subscriptions().remote?.media.camera).toBe('subscribed');

    emit(call.id, 'subscriptionProfilesUpdated', {
      base: {camera: 'subscribed', microphone: 'staged'},
    });
    expect(call.subscriptionProfiles().base?.microphone).toBe('staged');
  });

  test('release ignores later events', async () => {
    const call = await createCall();
    const handler = listeners[0];
    call.release();
    expect(native.destroyClient).toHaveBeenCalledWith(call.id);
    handler?.({
      clientId: call.id,
      type: 'participantJoined',
      payload: participant('remote', 'Grace'),
    });
    expect(call.participants().all).toEqual({});
    expect(call.callState()).toBe('initialized');
  });

  test('release during in-flight perform rejects late snapshot application', async () => {
    const local = participant('local', 'Ada');
    let resolveJoin: ((value: string) => void) | undefined;
    native.perform.mockImplementation(
      (_id: number, action: string) =>
        new Promise<string>(resolve => {
          if (action === 'join') {
            resolveJoin = resolve;
            return;
          }
          resolve('{}');
        }),
    );

    const call = await createCall();
    const joinPromise = call.join({url: 'https://example.daily.co/room'});
    call.release();
    resolveJoin?.(
      JSON.stringify({
        callState: 'joined',
        participants: {local, all: {local}},
      }),
    );
    await expect(joinPromise).rejects.toThrow('CallClient has been released');
    expect(call.callState()).toBe('initialized');
  });

  test('perform after release throws', async () => {
    const call = await createCall();
    call.release();
    await expect(call.join({url: 'https://example.daily.co/room'})).rejects.toThrow(
      'CallClient has been released',
    );
  });

  test('native payload parity fixtures update cache consistently', async () => {
    const call = await createCall();
    emit(call.id, 'participantLeft', {
      participant: participant('remote', 'Grace'),
      reason: 'leftCall',
    });
    emit(call.id, 'transcriptionStopped', {stoppedByError: true});
    emit(call.id, 'callStateUpdated', {state: 'joined'});
    expect(call.callState()).toBe('joined');
  });

  test('an older revision does not rewind a newer participant update', async () => {
    const call = await createCall();
    emit(call.id, 'participantJoined', {rev: 2, data: participant('remote', 'Grace')});
    emit(call.id, 'participantUpdated', {rev: 1, data: participant('remote', 'Old')});
    expect(call.participants().all.remote?.info.userName).toBe('Grace');
  });

  test('leave during an in-flight join keeps the leave snapshot', async () => {
    const local = participant('local', 'Ada');
    let resolveJoin: ((value: string) => void) | undefined;
    native.perform.mockImplementation(async (_id: number, action: string) => {
      if (action === 'snapshot') {
        return JSON.stringify({callState: 'initialized', participants: {local, all: {}}});
      }
      if (action === 'join') {
        return new Promise<string>(resolve => {
          resolveJoin = resolve;
        });
      }
      if (action === 'leave') {
        return JSON.stringify({
          rev: 4,
          callState: 'left',
          participants: {local, all: {local}},
        });
      }
      return '{}';
    });
    const call = await createCall();
    const joining = call.join({url: 'https://example.daily.co/room'});
    const leaving = call.leave();
    await Promise.resolve();
    await Promise.resolve();
    resolveJoin?.(JSON.stringify({rev: 3, callState: 'joined', participants: {local, all: {local}}}));
    await joining;
    await leaving;
    expect(call.callState()).toBe('left');
  });

  test('setAudioDevice stores the device from the returned snapshot', async () => {
    native.perform.mockImplementation(async (_id: number, action: string) => {
      if (action === 'setAudioDevice') {
        return JSON.stringify({rev: 2, audioDevice: 'speakerphone', callState: 'joined'});
      }
      return JSON.stringify({callState: 'initialized', participants: {local: null, all: {}}});
    });
    const call = await createCall();
    await call.setAudioDevice('speakerphone');
    expect(call.audioDevice()).toBe('speakerphone');
  });

  test('a throwing listener does not skip the next listener', async () => {
    const call = await createCall();
    const seen: string[] = [];
    const thrown: unknown[] = [];
    const real = global.queueMicrotask;
    global.queueMicrotask = callback => {
      try {
        callback();
      } catch (error) {
        thrown.push(error);
      }
    };
    try {
      call.on('callStateUpdated', () => {
        throw new Error('listener failed');
      });
      call.on('callStateUpdated', () => {
        seen.push('second');
      });
      emit(call.id, 'callStateUpdated', {state: 'joined'});
      expect(seen).toEqual(['second']);
      expect(thrown).toHaveLength(1);
      expect(call.callState()).toBe('joined');
    } finally {
      global.queueMicrotask = real;
    }
  });

  test('leave clears the active speaker when the snapshot omits it', async () => {
    const local = participant('local', 'Ada');
    native.perform.mockImplementation(async (_id: number, action: string) => {
      if (action === 'leave') {
        return JSON.stringify({callState: 'left', participants: {local, all: {local}}});
      }
      return JSON.stringify({callState: 'joined', participants: {local, all: {local}}});
    });
    const call = await createCall();
    emit(call.id, 'activeSpeakerChanged', {participant: participant('remote', 'Grace')});
    expect(call.activeSpeaker()?.id).toBe('remote');
    await call.leave();
    expect(call.callState()).toBe('left');
    expect(call.activeSpeaker()).toBeNull();
  });

  test('native failures reject with DailyCallError', async () => {
    native.perform.mockImplementation(async (_id: number, action: string) => {
      if (action === 'setUserName') {
        throw new Error(wireError('daily', 'name rejected'));
      }
      return '{}';
    });
    const call = await createCall();
    await expect(call.setUserName('Ada')).rejects.toMatchObject({
      name: 'DailyCallError',
      code: 'daily',
      message: 'name rejected',
    });
  });

  test('system-call methods throw when the client was not created with systemCall', async () => {
    const call = await createCall();
    await expect(
      call.join({url: 'https://example.daily.co/room', systemCall: {handle: 'Room'}}),
    ).rejects.toBeInstanceOf(DailyCallError);
    await expect(call.reportIncomingCall({callId: '1', handle: 'Room'})).rejects.toMatchObject({
      code: 'systemCallDisabled',
    });
  });

  test('a resolved screen-share denial rejects with screenShareDenied', async () => {
    native.perform.mockImplementation(async (_id: number, action: string) => {
      if (action === 'startScreenShare') {
        return JSON.stringify({
          dailyNativeError: true,
          code: 'screenShareDenied',
          message: 'Screen share permission was not granted',
        });
      }
      return '{}';
    });
    const call = await createCall();
    await expect(call.startScreenShare()).rejects.toMatchObject({
      code: 'screenShareDenied',
      message: 'Screen share permission was not granted',
    });
  });

  test('a denied screen share rejects with screenShareDenied', async () => {
    native.perform.mockImplementation(async (_id: number, action: string) => {
      if (action === 'startScreenShare') {
        throw new Error(wireError('screenShareDenied', 'Screen share permission was not granted'));
      }
      return '{}';
    });
    const call = await createCall();
    await expect(call.startScreenShare()).rejects.toMatchObject({code: 'screenShareDenied'});
  });

  test('custom tracks are registered by name and published with updatePublishing', async () => {
    const call = await createCall();
    const hybrid = {id: 'video'};
    await call.addCustomVideoTrack('slides', {hybrid} as never);
    await call.updatePublishing({customVideo: {slides: {isPublishing: true}}});
    await call.removeCustomVideoTrack('slides');

    expect(native.addCustomVideoTrack).toHaveBeenCalledWith(call.id, 'slides', hybrid);
    expect(native.removeCustomVideoTrack).toHaveBeenCalledWith(call.id, 'slides');
    const publishing = native.perform.mock.calls.find(args => args[1] === 'updatePublishing');
    expect(JSON.parse(String(publishing?.[2]))).toEqual({
      customVideo: {slides: {isPublishing: true}},
    });
  });

  test('updatePublishing forwards send settings and join forwards the receive bitrate', async () => {
    const call = await createCall();
    await call.updatePublishing({
      camera: {
        sendSettings: {
          preferredCodec: 'h265',
          allowAdaptiveLayers: true,
          startBitrate: 800000,
          adaptiveLayerMaxBitrate: null,
        },
      },
      microphone: {isPublishing: true},
    });
    await call.join({
      url: 'https://example.daily.co/room',
      clientSettings: {
        camera: true,
        connection: {initialReceiveBitrate: 500000},
      },
    });

    const payloads = native.perform.mock.calls.map(callArgs => ({
      action: callArgs[1],
      body: JSON.parse(String(callArgs[2])),
    }));
    expect(payloads).toContainEqual({
      action: 'updatePublishing',
      body: {
        camera: {
          sendSettings: {
            preferredCodec: 'h265',
            allowAdaptiveLayers: true,
            startBitrate: 800000,
            adaptiveLayerMaxBitrate: null,
          },
        },
        microphone: {isPublishing: true},
      },
    });
    expect(payloads).toContainEqual(
      expect.objectContaining({
        action: 'join',
        body: expect.objectContaining({
          clientSettings: {
            camera: true,
            connection: {initialReceiveBitrate: 500000},
          },
        }),
      }),
    );
  });

  test('forwards input, publishing, subscription, permission, and cloud bodies', async () => {
    const call = await createCall();
    await call.updateInputs({
      camera: {deviceId: 'cam', width: 1280, height: 720, frameRate: 30, facingMode: 'environment'},
      microphone: {deviceId: 'mic'},
    });
    await call.updatePublishing({
      camera: {
        sendSettings: {
          maxQuality: 'medium',
          encodings: {mode: 'adaptiveHEVC'},
        },
      },
      microphone: {sendSettings: {quality: 'music'}},
    });
    await call.setSubscriptionState('remote', {
      camera: {subscriptionState: 'subscribed', receiveSettings: {maxQuality: 'low'}},
      customAudio: {music: 'unsubscribed'},
    });
    await call.updateSubscriptions({
      participants: {remote: {media: {camera: 'staged'}}},
    });
    await call.updateSubscriptionProfiles({
      gallery: {camera: 'subscribed', microphone: 'subscribed'},
    });
    await call.updatePermissions('remote', {
      canAdmin: ['streaming'],
      canReceive: {
        base: {camera: true, microphone: true, screenVideo: false, screenAudio: false},
      },
    });
    await call.startRecording({
      streamingSettings: {layout: {preset: 'activeParticipant'}},
    });
    await call.updateRecording({layout: {preset: 'default', maxCamStreams: 4}});
    await call.updateLiveStream({layout: {preset: 'portrait', variant: 'inset'}});
    await call.startTranscription({
      redact: ['pci'],
      endpointing: {silencePeriodMs: 400},
      extra: {numerals: true},
    });

    const payloads = native.perform.mock.calls.map(callArgs => ({
      action: callArgs[1],
      body: JSON.parse(String(callArgs[2])),
    }));
    expect(payloads).toEqual(
      expect.arrayContaining([
        {
          action: 'updateInputs',
          body: {
            camera: {deviceId: 'cam', width: 1280, height: 720, frameRate: 30, facingMode: 'environment'},
            microphone: {deviceId: 'mic'},
          },
        },
        {
          action: 'updatePublishing',
          body: {
            camera: {sendSettings: {maxQuality: 'medium', encodings: {mode: 'adaptiveHEVC'}}},
            microphone: {sendSettings: {quality: 'music'}},
          },
        },
        {
          action: 'setSubscriptionState',
          body: {
            participantId: 'remote',
            camera: {subscriptionState: 'subscribed', receiveSettings: {maxQuality: 'low'}},
            customAudio: {music: 'unsubscribed'},
          },
        },
        {
          action: 'updateSubscriptions',
          body: {participants: {remote: {media: {camera: 'staged'}}}},
        },
        {
          action: 'updateSubscriptionProfiles',
          body: {profiles: {gallery: {camera: 'subscribed', microphone: 'subscribed'}}},
        },
        {
          action: 'updatePermissions',
          body: {
            participantId: 'remote',
            canAdmin: ['streaming'],
            canReceive: {
              base: {camera: true, microphone: true, screenVideo: false, screenAudio: false},
            },
          },
        },
        {
          action: 'startRecording',
          body: {streamingSettings: {layout: {preset: 'activeParticipant'}}},
        },
        {
          action: 'updateRecording',
          body: {layout: {preset: 'default', maxCamStreams: 4}},
        },
        {
          action: 'updateLiveStream',
          body: {layout: {preset: 'portrait', variant: 'inset'}},
        },
        {
          action: 'startTranscription',
          body: {redact: ['pci'], endpointing: {silencePeriodMs: 400}, extra: {numerals: true}},
        },
      ]),
    );
  });

  test('captureVideoFrame resolves the I420 callback', async () => {
    const call = await createCall();
    const frame = await call.captureVideoFrame('remote', 'camera');
    expect(native.captureVideoFrame).toHaveBeenCalledWith(
      call.id,
      'remote',
      'camera',
      expect.any(Function),
    );
    expect(frame).toMatchObject({width: 2, height: 2, strideY: 2, rotation: 90, timestampNs: 42});
    expect(frame.dataY.byteLength).toBe(4);
  });

  test('a one-shot event still arrives after a newer cache revision', async () => {
    const call = await createCall();
    const messages: string[] = [];
    call.on('appMessage', event => {
      messages.push(event.message);
    });
    emit(call.id, 'callStateUpdated', {rev: 4, data: {state: 'joined'}});
    emit(call.id, 'appMessage', {rev: 2, data: {message: 'hello', from: 'remote'}});
    expect(call.callState()).toBe('joined');
    expect(messages).toEqual(['hello']);
  });

  test('transcription timestamps and connection status are normalized', async () => {
    const call = await createCall();
    let timestamp = '';
    let status = '';
    call.on('transcriptionMessage', event => {
      timestamp = event.timestamp;
    });
    call.on('networkConnectionStatusUpdated', event => {
      status = event.status;
    });
    emit(call.id, 'transcriptionMessage', {
      participantId: 'remote',
      text: 'hi',
      timestamp: '2020-01-02T03:04:05Z',
    });
    emit(call.id, 'networkConnectionStatusUpdated', {
      status: 'NetworkConnectionStatusUpdate(connection=signalling, event=connected)',
    });
    expect(timestamp).toBe('2020-01-02T03:04:05.000Z');
    expect(status).toBe('signalling:connected');
  });

  test('leave clears subscriptions the snapshot does not mention', async () => {
    const local = participant('local', 'Ada');
    native.perform.mockImplementation(async (_id: number, action: string) => {
      if (action === 'leave') {
        return JSON.stringify({callState: 'left', participants: {local, all: {local}}});
      }
      return JSON.stringify({callState: 'joined', participants: {local, all: {local}}});
    });
    const call = await createCall();
    emit(call.id, 'subscriptionsUpdated', {
      remote: {profile: 'base', media: {camera: 'subscribed'}},
    });
    emit(call.id, 'subscriptionProfilesUpdated', {
      base: {camera: 'subscribed'},
    });
    expect(call.subscriptions().remote?.profile).toBe('base');
    await call.leave();
    expect(call.subscriptions()).toEqual({});
    expect(call.subscriptionProfiles()).toEqual({});
  });

  test('a joined snapshot replaces subscriptions, and leave clears them even if the snapshot still lists some', async () => {
    const local = participant('local', 'Ada');
    native.perform.mockImplementation(async (_id: number, action: string) => {
      if (action === 'setUserName') {
        return JSON.stringify({
          rev: 3,
          callState: 'joined',
          subscriptions: {remote: {profile: 'active', media: {camera: 'subscribed'}}},
          subscriptionProfiles: {base: {camera: 'staged'}},
        });
      }
      if (action === 'leave') {
        return JSON.stringify({
          rev: 4,
          callState: 'left',
          subscriptions: {remote: {profile: 'active', media: {camera: 'subscribed'}}},
          participants: {local, all: {local}},
        });
      }
      return JSON.stringify({callState: 'initialized'});
    });
    const call = await createCall();
    await call.setUserName('Ada');
    expect(call.subscriptions().remote?.profile).toBe('active');
    expect(call.subscriptionProfiles().base?.camera).toBe('staged');
    await call.leave();
    expect(call.subscriptions()).toEqual({});
    expect(call.subscriptionProfiles()).toEqual({});
  });

  test('a command snapshot does not zero the audio level', async () => {
    native.perform.mockImplementation(async (_id: number, action: string) => {
      if (action === 'setUserName') {
        return JSON.stringify({rev: 5, callState: 'joined', localAudioLevel: 0});
      }
      return JSON.stringify({callState: 'initialized'});
    });
    const call = await createCall();
    emit(call.id, 'localAudioLevel', {rev: 2, data: {audioLevel: 0.4}});
    await call.setUserName('Ada');
    expect(call.localAudioLevel()).toBe(0.4);
  });

  test('reportIncomingCall shows the system incoming call', async () => {
    const call = await CallClient.create({systemCall: {displayName: 'Acme'}});
    await call.reportIncomingCall({
      callId: 'abc',
      handle: 'Ada',
      url: 'https://example.daily.co/room',
      token: 'a"b',
    });
    const incoming = native.perform.mock.calls.find(args => args[1] === 'displayIncomingCall');
    expect(incoming?.[0]).toBe(0);
    expect(JSON.parse(String(incoming?.[2]))).toMatchObject({
      callId: 'abc',
      handle: 'Ada',
      token: 'a"b',
    });
  });

  test('callConfigurationUpdated replaces the cached configuration', async () => {
    const call = await createCall();
    emit(call.id, 'callConfigurationUpdated', {callConfiguration: {roomName: 'studio'}});
    expect(call.callConfiguration()).toEqual({roomName: 'studio'});
  });
});
