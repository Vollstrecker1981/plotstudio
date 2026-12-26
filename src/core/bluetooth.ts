export interface BluetoothDevice { address: string; name: string }
/** The settings show the steps when they read this. */
export const NEEDS_PAIRING = 'Der Plotter muss erst für klassisches Bluetooth gekoppelt werden. Die Einstellungen zeigen, wie.';
/** The LE address of a Cameo 4 is the classic one with the two top bits set. */
export const leAddress = (a: string) => (/^00:1B:41:/i.test(a) ? `C0${a.slice(2).toUpperCase()}` : a);
export const classicAddress = (a: string) => (/^C0:1B:41:/i.test(a) ? `00${a.slice(2).toUpperCase()}` : null);
