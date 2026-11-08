const IMAGE_EXTENSIONS: readonly string[] = [
  'jpg',
  'jpeg',
  'png',
  'gif',
  'webp',
  'bmp',
  'heic',
  'heif',
];

/** True for names with a known image extension. */
export function isImageName(name: string): boolean {
  const dot = name.lastIndexOf('.');
  return (
    dot > 0 && IMAGE_EXTENSIONS.includes(name.slice(dot + 1).toLowerCase())
  );
}
