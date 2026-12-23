export interface BluetoothDevice { address: string; name: string }
/** The LE address of a Cameo 4 is the classic one with the two top bits set. */
export const classicAddress = (a: string) => (/^C0:1B:41:/i.test(a) ? `00${a.slice(2).toUpperCase()}` : null);
