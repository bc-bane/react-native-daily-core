export interface ForegroundInputs {
  camera: boolean;
  microphone: boolean;
}

/** Android foreground-service type names for a call that is not using Telecom. */
export function meetingForegroundTypes(inputs: ForegroundInputs): string[] {
  const types: string[] = [];
  if (inputs.camera) {
    types.push('camera');
  }
  if (inputs.microphone) {
    types.push('microphone');
  }
  return types;
}

/** Telecom owns the phoneCall type. Camera and microphone are added only while publishing. */
export function systemCallForegroundTypes(inputs: ForegroundInputs): string[] {
  return ['phoneCall', ...meetingForegroundTypes(inputs)];
}
