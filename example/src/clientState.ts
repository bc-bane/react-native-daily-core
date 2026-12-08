import {useSyncExternalStore} from 'react';
import type {CallClient} from 'react-native-daily-core';

/**
 * Subscribe to a cached client getter.
 * `read` has to return the client's stored value. A new object on every call loops forever.
 */
export function useClientSnapshot<T>(client: CallClient, read: (client: CallClient) => T): T {
  return useSyncExternalStore(
    onStoreChange => client.subscribe(onStoreChange),
    () => read(client),
    () => read(client),
  );
}
