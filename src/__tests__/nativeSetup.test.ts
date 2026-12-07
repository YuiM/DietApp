import { beforeEach, describe, expect, it, vi } from 'vitest'

const isNative = vi.fn()
const setAccessoryBarVisible = vi.fn()

vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => isNative() } }))
vi.mock('@capacitor/keyboard', () => ({ Keyboard: { setAccessoryBarVisible: (o: unknown) => setAccessoryBarVisible(o) } }))

import { setupNative } from '../nativeSetup'

describe('setupNative', () => {
  beforeEach(() => {
    isNative.mockReset()
    setAccessoryBarVisible.mockReset()
  })

  it('iPhone アプリではキーボード上の完了バーを表示する', async () => {
    isNative.mockReturnValue(true)
    await setupNative()
    expect(setAccessoryBarVisible).toHaveBeenCalledWith({ isVisible: true })
  })

  it('Web では何もしない', async () => {
    isNative.mockReturnValue(false)
    await setupNative()
    expect(setAccessoryBarVisible).not.toHaveBeenCalled()
  })

  it('プラグインが失敗しても例外を投げない', async () => {
    isNative.mockReturnValue(true)
    setAccessoryBarVisible.mockRejectedValue(new Error('not implemented'))
    await expect(setupNative()).resolves.toBeUndefined()
  })
})
