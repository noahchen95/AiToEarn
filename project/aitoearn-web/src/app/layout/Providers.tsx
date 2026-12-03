/**
 * Providers - 全局 Provider 组件
 * 包含 Google OAuth、Ant Design 配置、Toast、主题等全局配置
 */

'use client'

import { GoogleOAuthProvider } from '@react-oauth/google'
import { ThemeProvider } from 'next-themes'
import { usePathname } from 'next/navigation'
import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import ConfigManagerDialog from '@/app/layout/ConfigManagerDialog'
import LoginDialog from '@/app/layout/LoginDialog'
import SettingsModal from '@/app/layout/SettingsModal'
import { LoginMethodsContext } from '@/app/layout/shared/loginMethods'
import { isPublicPage } from '@/app/layout/shared/utils/routeUtils'
import { WechatBrowserOverlay } from '@/components/common/WechatBrowserOverlay'
import { PluginPublishingFloatButton } from '@/components/Plugin'
import NotificationCenter from '@/components/ui/NotificationCenter'
import { Toaster } from '@/components/ui/sonner'
import { useConfigManagerDialogStore } from '@/store/configManagerDialog'
import { useLoginDialogStore } from '@/store/login-dialog'
import { usePlatformMetadataStore } from '@/store/platformMetadata'
import { useSettingsModalStore } from '@/store/settingsModal'
import { hydrateUserStore, selectIsSignedIn, useUserStore } from '@/store/user'

const PublicRouteContext = createContext(false)

export function usePublicRoute() {
  return useContext(PublicRouteContext)
}

export function Providers({
  children,
  lng,
  ownerSessionMode = false,
  ownerSessionVerified = false,
  autoLoginToken,
  emailLoginEnabled = false,
  googleClientId,
}: {
  children: React.ReactNode
  lng: string
  ownerSessionMode?: boolean
  ownerSessionVerified?: boolean
  autoLoginToken?: string
  emailLoginEnabled?: boolean
  googleClientId?: string
}) {
  const pathname = usePathname()
  const publicRoute = isPublicPage(pathname)
  // 用于追踪是否已经在当前路由弹出过登录框，避免重复弹出
  const hasPromptedRef = useRef(false)
  const [authInitialized, setAuthInitialized] = useState(false)
  const loginMethods = useMemo(
    () => ({ email: emailLoginEnabled, google: Boolean(googleClientId) }),
    [emailLoginEnabled, googleClientId],
  )

  const isSignedIn = useUserStore(selectIsSignedIn)

  useEffect(() => {
    if (usePlatformMetadataStore.getState().loadedLng === lng)
      return
    usePlatformMetadataStore.getState().ensureLoaded(lng)
  }, [lng])

  // 全局设置弹框状态
  const { settingsVisible, settingsDefaultTab, closeSettings } = useSettingsModalStore()
  const { open: configManagerOpen, closeDialog: closeConfigManagerDialog } = useConfigManagerDialogStore()

  useEffect(() => {
    let active = true
    void hydrateUserStore(ownerSessionMode, ownerSessionVerified).then(() => {
      if (active) {
        useUserStore.getState().appInit(autoLoginToken)
        setAuthInitialized(true)
      }
    })
    return () => { active = false }
  }, [ownerSessionMode, ownerSessionVerified, autoLoginToken])

  useEffect(() => {
    if (authInitialized)
      useUserStore.getState().setLang(lng)
  }, [authInitialized, lng])

  // 未登录用户访问非公开页面时，跳转到登录页
  useEffect(() => {
    // 等待持久化数据同步完成
    if (!authInitialized) {
      return
    }

    // 已登录用户不需要跳转
    if (isSignedIn) {
      hasPromptedRef.current = false
      return
    }

    // 公开页面不需要跳转
    if (publicRoute) {
      hasPromptedRef.current = false
      return
    }

    // 避免重复跳转
    if (hasPromptedRef.current) {
      return
    }

    // 在当前页面弹出登录框，不跳转
    hasPromptedRef.current = true
    useLoginDialogStore.getState().openLoginDialog({ fromGuard: true })
  }, [authInitialized, isSignedIn, pathname, publicRoute])

  // 拦截 @react-oauth/google 的脚本加载，添加 ?hl= 参数以设置按钮语言
  useLayoutEffect(() => {
    if (!googleClientId)
      return
    const hl = lng.replace('-', '_')
    const GIS_URL = 'https://accounts.google.com/gsi/client'
    const originalAppendChild = document.body.appendChild.bind(document.body)

    document.body.appendChild = function <T extends Node>(node: T): T {
      if (node instanceof HTMLScriptElement && node.src === GIS_URL) {
        node.src = `${GIS_URL}?hl=${hl}`
      }
      return originalAppendChild(node)
    }

    return () => {
      document.body.appendChild = originalAppendChild
    }
  }, [lng, googleClientId])

  const app = (
    <LoginMethodsContext.Provider value={loginMethods}>
      <Toaster position="top-center" richColors />
      <NotificationCenter />
      <PluginPublishingFloatButton />
      <WechatBrowserOverlay />
      <LoginDialog />
      {!ownerSessionMode && <ConfigManagerDialog open={configManagerOpen} onClose={closeConfigManagerDialog} />}
      <SettingsModal open={settingsVisible} onClose={closeSettings} defaultTab={settingsDefaultTab} />
      {(!ownerSessionMode || authInitialized) && children}
    </LoginMethodsContext.Provider>
  )

  return (
    <PublicRouteContext.Provider value={publicRoute}>
      <ThemeProvider attribute="class" defaultTheme="light" enableSystem disableTransitionOnChange>
        {googleClientId ? <GoogleOAuthProvider clientId={googleClientId}>{app}</GoogleOAuthProvider> : app}
      </ThemeProvider>
    </PublicRouteContext.Provider>
  )
}
