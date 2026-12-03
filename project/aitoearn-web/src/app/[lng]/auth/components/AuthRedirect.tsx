/**
 * AuthRedirect - Auth 页面重定向组件
 * 已登录用户重定向到首页 /
 * 未登录用户重定向到首页 / 并弹出登录弹框
 */

'use client'

import { useRouter } from 'next/navigation'
import { useEffect } from 'react'
import { useLoginDialogStore } from '@/store/login-dialog'
import { selectIsSignedIn, useUserStore } from '@/store/user'

export default function AuthRedirect() {
  const isSignedIn = useUserStore(selectIsSignedIn)
  const hasHydrated = useUserStore(state => state._hasHydrated)
  const router = useRouter()

  useEffect(() => {
    if (!hasHydrated)
      return
    if (isSignedIn) {
      router.replace('/')
    }
    else {
      router.replace('/')
      useLoginDialogStore.getState().openLoginDialog()
    }
  }, [hasHydrated, isSignedIn, router])

  return null
}
