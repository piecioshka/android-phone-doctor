export const SAMSUNG_VENDOR_ID = 0x04e8;

/** USB vendor ids of common Android phone makers (and their chipsets). */
export const ANDROID_VENDORS: ReadonlyMap<number, string> = new Map([
  [0x04e8, 'Samsung'],
  [0x18d1, 'Google'],
  [0x2717, 'Xiaomi'],
  [0x2a70, 'OnePlus'],
  [0x12d1, 'Huawei'],
  [0x22b8, 'Motorola'],
  [0x0fce, 'Sony'],
  [0x1004, 'LG'],
  [0x22d9, 'Oppo'],
  [0x2d95, 'Vivo'],
  [0x05c6, 'Qualcomm'],
  [0x0e8d, 'MediaTek'],
]);
