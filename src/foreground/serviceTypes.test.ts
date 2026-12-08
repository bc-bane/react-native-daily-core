import {meetingForegroundTypes, systemCallForegroundTypes} from './serviceTypes';

describe('foreground service types', () => {
  test('an audio-only meeting does not request the camera type', () => {
    expect(meetingForegroundTypes({camera: false, microphone: true})).toEqual(['microphone']);
    expect(meetingForegroundTypes({camera: true, microphone: true})).toEqual(['camera', 'microphone']);
  });

  test('a system call adds the phone call type', () => {
    expect(systemCallForegroundTypes({camera: false, microphone: true})).toEqual([
      'phoneCall',
      'microphone',
    ]);
  });
});
