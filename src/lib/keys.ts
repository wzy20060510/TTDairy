import type { KeyboardEvent } from 'react'

/** 中文输入法选字时按的回车不算提交 */
export const isEnter = (e: KeyboardEvent) => e.key === 'Enter' && !e.nativeEvent.isComposing
