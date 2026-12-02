/**
 * LoginDialog - 全局登录弹框组件
 * 在当前页面弹出登录表单，避免跳转到独立登录页
 */

'use client'

import Image from 'next/image'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { memo, useCallback } from 'react'
import { useShallow } from 'zustand/shallow'

import { EmailLoginForm } from '@/app/[lng]/auth/login/components/LoginContent/EmailLoginForm'
import { useTransClient } from '@/app/i18n/client'
import { useLoginMethods } from '@/app/layout/shared/loginMethods'
import logo from '@/assets/images/logo.png'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'

import { useIsMobile } from '@/hooks/useIsMobile'
import { useGetClientLng } from '@/hooks/useSystem'
import { useLoginDialogStore } from '@/store/login-dialog'
import { cn } from '@/utils/className'

export default function LoginDialog() {
  const { visible } = useLoginDialogStore(
    useShallow(state => ({ visible: state.visible })),
  )

  if (!visible)
    return null

  return <LoginDialogContent />
}

const LoginDialogContent = memo(() => {
  const router = useRouter()
  const { t } = useTransClient('login')
  const lng = useGetClientLng()
  const methods = useLoginMethods()
  const canSignIn = methods.email || methods.google
  const isMobile = useIsMobile()
  const { redirectUrl, inviteCode, fromGuard, closeLoginDialog } = useLoginDialogStore(
    useShallow(state => ({
      redirectUrl: state.redirectUrl,
      inviteCode: state.inviteCode,
      fromGuard: state.fromGuard,
      closeLoginDialog: state.closeLoginDialog,
    })),
  )

  const handleOpenChange = useCallback((open: boolean) => {
    if (!open) {
      closeLoginDialog()
      if (fromGuard) {
        router.push(`/${lng}`)
      }
    }
  }, [closeLoginDialog, fromGuard, lng, router])

  const handleLoginSuccess = useCallback(() => {
    closeLoginDialog()
    if (fromGuard) {
      window.location.reload()
    }
    else if (redirectUrl) {
      router.push(redirectUrl)
    }
  }, [closeLoginDialog, fromGuard, redirectUrl, router])

  return (
    <Dialog open onOpenChange={handleOpenChange}>
      <DialogContent
        className={cn(
          isMobile
            ? 'fixed bottom-0 left-0 right-0 top-auto translate-x-0 translate-y-0 rounded-t-2xl rounded-b-none w-full max-w-none data-[state=open]:slide-in-from-bottom data-[state=closed]:slide-out-to-bottom data-[state=open]:zoom-in-100 data-[state=closed]:zoom-out-100'
            : 'sm:w-[min(460px,95vw)]',
        )}
      >
        <DialogTitle className="sr-only">{t('welcomeBack')}</DialogTitle>

        {/* Logo + 标题 */}
        <div className="flex flex-col items-center pb-2 pt-2">
          <Image
            src={logo}
            alt="AiToEarn"
            width={56}
            height={56}
            className="mb-4 drop-shadow-md"
          />
          <h2 className="text-xl font-semibold text-foreground">{t('welcomeBack')}</h2>
          {fromGuard && canSignIn && (
            <p className="mt-1.5 text-center text-sm text-muted-foreground">{t('signInToContinue')}</p>
          )}
        </div>

        {/* 登录表单 */}
        {canSignIn ? (
          <div className="px-2">
            <EmailLoginForm
              onLoginSuccess={handleLoginSuccess}
              redirectUrl={redirectUrl}
              inviteCode={inviteCode}
              showEmailLogin={methods.email}
              showGoogleLogin={methods.google}
            />
          </div>
        ) : (
          <p className="pb-2 text-center text-sm text-muted-foreground">{t('webLoginDisabled')}</p>
        )}

        {/* 底部条款 */}
        {canSignIn && (
          <p className="pb-2 text-center text-xs text-muted-foreground/70">
            {t('termsText')}
            {' '}
            <Link
              href={`/${lng}/websit/terms-of-service`}
              className="text-muted-foreground underline hover:text-foreground"
            >
              {t('termsOfService')}
            </Link>
            {' '}
            {t('and')}
            {' '}
            <Link
              href={`/${lng}/websit/privacy-policy`}
              className="text-muted-foreground underline hover:text-foreground"
            >
              {t('privacyPolicy')}
            </Link>
          </p>
        )}
      </DialogContent>
    </Dialog>
  )
})

LoginDialogContent.displayName = 'LoginDialogContent'
