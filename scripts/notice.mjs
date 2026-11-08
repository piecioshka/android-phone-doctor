// The notice shipped with the app, naming the library versions really bundled.
export function noticeText({ libmtp, libusb }) {
  return `Android Phone Doctor bundles the following libraries, unmodified and linked dynamically.
Each is licensed under the GNU Lesser General Public License, version 2.1 or
later. You may replace the bundled copies with your own builds: they are the
.dylib files in the app's Contents/Resources/native folder.

libmtp ${libmtp}
  Source: https://github.com/libmtp/libmtp
  License: see libmtp-COPYING.txt

libusb ${libusb}
  Source: https://github.com/libusb/libusb
  License: see libusb-COPYING.txt
`;
}
