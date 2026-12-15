/**
 * Keeps the screen on until the returned function is called. Talking is not touching, so the
 * phone would turn its screen off halfway a message, and Chrome on Android ends speech
 * recognition as soon as it does. Android lets go of it by itself when the app is left.
 */
export function keepAwake(): () => void {
  let over = false;
  let lock: WakeLockSentinel | undefined;
  navigator.wakeLock?.request('screen').then(
    (granted) => {
      if (over) void granted.release();
      else lock = granted;
    },
    () => undefined, // battery saver may refuse it: the screen then goes off as usual
  );
  return () => {
    over = true;
    void lock?.release();
  };
}
