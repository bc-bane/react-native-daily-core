import {toDailyCallError} from './errors';
import {getNativeDailyCallClientModule} from './NitroDailyCallClient';
import type {IncomingCallOptions} from './types';

/** Show the system incoming-call UI. Push credentials stay in the app. */
export async function displayIncomingCall(options: IncomingCallOptions): Promise<void> {
  try {
    await getNativeDailyCallClientModule().perform(
      0,
      'displayIncomingCall',
      JSON.stringify(options),
    );
  } catch (caught) {
    throw toDailyCallError(caught);
  }
}
