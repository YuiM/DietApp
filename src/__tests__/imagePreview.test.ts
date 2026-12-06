import { describe, expect, it, vi } from 'vitest'
import { imagePreviewUrl } from '../imagePreview'

describe('imagePreviewUrl', () => {
  it('画像なら blob: URL を返す', () => {
    const img = new Blob(['x'], { type: 'image/jpeg' })
    expect(imagePreviewUrl(img, () => 'blob:abc')).toBe('blob:abc')
  })

  it('画像以外は URL を作らない', () => {
    const create = vi.fn(() => 'blob:abc')
    expect(imagePreviewUrl(new Blob(['<svg onload=alert(1)>'], { type: 'text/html' }), create)).toBeNull()
    expect(create).not.toHaveBeenCalled()
  })

  it('blob: 以外の URL は捨てる', () => {
    const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
    expect(imagePreviewUrl(new Blob(['x'], { type: 'image/png' }), () => 'javascript:alert(1)')).toBeNull()
    expect(revoke).toHaveBeenCalled()
  })
})
