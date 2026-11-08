export interface UsbInterface {
  interfaceClass: number;
  subClass: number;
  protocol: number;
  name: string;
}

export interface UsbDevice {
  vendorId: number;
  productId: number;
  name: string;
  modeKey: string;
  interfaces: UsbInterface[];
  adbEnabled: boolean;
  mtpAvailable: boolean;
  /** USB serial number when the device reports one. Never shown in the UI. */
  serial?: string;
}

export type PhoneState =
  | { kind: 'none' }
  | { kind: 'unknown-device'; port: string }
  | {
      kind: 'controller-only';
      port: string;
      vendorId: number;
      productId: number;
    }
  | { kind: 'usb'; port: string | null; device: UsbDevice };

export interface PortInfo {
  name: string;
  connected: boolean;
  vendorId: number | null;
  productId: number | null;
  cableVendorId: number | null;
  usbActive: boolean;
  authorization: string | null;
  accessoryProfile: string | null;
  promptPending: boolean;
  connectionCount: number | null;
}

export interface PortSnapshot {
  state: PhoneState;
  ports: PortInfo[];
  observedAt: number;
}
