'use client'

import { createContext, useContext } from 'react'

export const LoginMethodsContext = createContext({ email: false, google: false })

export function useLoginMethods() {
  return useContext(LoginMethodsContext)
}
