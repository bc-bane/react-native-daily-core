import {createElement} from 'react';

const TestRenderer = require('react-test-renderer') as {
  act: (callback: () => void) => void;
  create: (element: ReturnType<typeof createElement>) => {
    toJSON: () => {props: Record<string, unknown>};
  };
};
import {CallClient} from './CallClient';
import {useActiveSpeaker, useCallState, useInputs} from './hooks';

const listeners: Array<(event: {clientId: number; type: string; payload: unknown}) => void> = [];

jest.mock('./NitroDailyCallClient', () => ({
  __esModule: true,
  getNativeDailyCallClientModule: () => ({
    createClient: async () => 3,
    destroyClient: () => undefined,
    perform: async () => '{}',
  }),
  subscribeDailyCallClientEvents: (
    handler: (event: {clientId: number; type: string; payload: unknown}) => void,
  ) => {
    listeners.push(handler);
    return {remove() {}};
  },
  subscribeDailyAudioLevels: () => ({remove() {}}),
  subscribeDailyRemoteAudioLevels: () => ({remove() {}}),
}));

function Probe({call}: {call: CallClient | null}) {
  const state = useCallState(call);
  const inputs = useInputs(call);
  const speaker = useActiveSpeaker(call);
  return createElement('probe', {state, microphone: inputs.microphone.isEnabled, speaker: speaker?.id ?? ''});
}

describe('call hooks', () => {
  test('a null client returns the empty snapshot and a new event updates subscribers', async () => {
    let empty!: ReturnType<typeof TestRenderer.create>;
    TestRenderer.act(() => {
      empty = TestRenderer.create(createElement(Probe, {call: null}));
    });
    expect(empty.toJSON().props).toMatchObject({
      state: 'initialized',
      microphone: false,
      speaker: '',
    });

    const call = await CallClient.create();
    let tree!: ReturnType<typeof TestRenderer.create>;
    TestRenderer.act(() => {
      tree = TestRenderer.create(createElement(Probe, {call}));
    });
    TestRenderer.act(() => {
      listeners.forEach(listener =>
        listener({
          clientId: call.id,
          type: 'inputsUpdated',
          payload: {microphone: {isEnabled: true}},
        }),
      );
    });
    expect(tree.toJSON().props.microphone).toBe(true);
  });
});
