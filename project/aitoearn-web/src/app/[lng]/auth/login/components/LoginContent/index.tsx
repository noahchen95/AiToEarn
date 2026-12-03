/**
 * LoginContent - 登录页面内容组件
 * 邮箱验证码登录
 */

'use client'

import { motion } from 'framer-motion'
import Image from 'next/image'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect } from 'react'

import { useTransClient } from '@/app/i18n/client'
import { useLoginMethods } from '@/app/layout/shared/loginMethods'
import logo from '@/assets/images/logo.png'
import { useGetClientLng } from '@/hooks/useSystem'
import { selectIsSignedIn, useUserStore } from '@/store/user'

import { EmailLoginForm } from './EmailLoginForm'

const fadeInUp = {
  initial: { opacity: 0, y: 10 },
  animate: { opacity: 1, y: 0 },
  exit: { opacity: 0, y: -10 },
}

export default function LoginContent() {
  const router = useRouter()
  const isSignedIn = useUserStore(selectIsSignedIn)
  const hasHydrated = useUserStore(state => state._hasHydrated)
  const { t } = useTransClient('login')
  const lng = useGetClientLng()
  const home = `/${lng}`
  const methods = useLoginMethods()
  const canSignIn = methods.email || methods.google

  // 已登录用户重定向
  useEffect(() => {
    if (hasHydrated && isSignedIn) {
      router.replace(home)
    }
  }, [hasHydrated, isSignedIn, router, home])

  // 在 hydration 完成前或已登录时显示空白（避免闪烁）
  if (!hasHydrated || isSignedIn) {
    return null
  }

  return (
    <div className="relative min-h-screen w-full overflow-hidden bg-muted">
      {/* 点状网格背景 */}
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          backgroundImage: `radial-gradient(circle, var(--border) 1px, transparent 1px)`,
          backgroundSize: '24px 24px',
        }}
      />

      {/* 左上角 Logo */}
      <div className="absolute left-6 top-6 z-20">
        <Link
          href={home}
          className="flex items-center gap-2 text-foreground no-underline hover:opacity-80 transition-opacity"
        >
          <Image src={logo} alt="AiToEarn" width={28} height={28} />
          <span className="text-lg font-semibold tracking-tight">AiToEarn</span>
        </Link>
      </div>

      {/* 主内容区域 */}
      <div className="relative z-10 flex min-h-screen flex-col items-center justify-center px-4 py-20">
        <motion.div
          variants={fadeInUp}
          initial="initial"
          animate="animate"
          transition={{ duration: 0.2 }}
          className="w-full max-w-[400px]"
        >
          {/* 中心 Logo */}
          <div className="mb-8 flex flex-col items-center">
            <Link
              href={home}
              className="mb-6 flex h-20 w-20 items-center justify-center hover:opacity-80 transition-opacity"
            >
              <Image
                src={logo}
                alt="AiToEarn"
                width={72}
                height={72}
                className="drop-shadow-md"
              />
            </Link>
            <h1 className="text-2xl font-semibold text-foreground">{t('welcomeBack')}</h1>

          </div>

          {/* 登录表单 */}
          {canSignIn
            ? <EmailLoginForm showEmailLogin={methods.email} showGoogleLogin={methods.google} />
            : (
                <div className="space-y-4 text-center">
                  <p className="text-sm text-muted-foreground">{t('webLoginDisabled')}</p>
                  <Link href={home} className="text-sm text-primary underline">{t('backToHome')}</Link>
                </div>
              )}
        </motion.div>

        {/* 底部条款 */}
        {canSignIn && (
          <p className="mt-10 text-center text-xs text-muted-foreground/70">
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
      </div>
    </div>
  )
}
