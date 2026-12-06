/**
 * 選んだファイルをプレビュー用の blob: URL にする。
 * 画像以外のファイルや blob: 以外の URL は受け付けない（<img src> に任意の文字列を渡さないため）。
 */
export function imagePreviewUrl(file: Blob, create: (b: Blob) => string = (b) => URL.createObjectURL(b)): string | null {
  if (!file.type.startsWith('image/')) return null
  const url = create(file)
  if (!url.startsWith('blob:')) {
    URL.revokeObjectURL(url)
    return null
  }
  return url
}
