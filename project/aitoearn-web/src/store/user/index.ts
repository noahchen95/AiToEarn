import i18next from 'i18next'
import lodash from 'lodash'
import { getUserInfoApi } from '@/api/auth/auth.api'
import { createPersistStore } from '@/utils/storage/createPersistStore'
import { useAccountStore } from '../account'

export interface UserInfo {
  createdAt: string
  id: string
  name: string
  password: string
  phone?: string
  mail: string
  salt: string
  status: number
  updateTime: string
  _id: string
  avatar?: string
  score?: number
  income?: number
  popularizeCode?: string
  placeId?: string
}

export interface IUserStore {
  token?: string
  ownerSessionMode: boolean
  ownerSessionVerified: boolean
  userInfo?: Partial<UserInfo>
  isAddAccountPorxy: boolean
  lang: string
  creditsBalance: number
  creditsLoading: boolean
  creditsInitialized: boolean
  seedanceCreditsBalance: number
  seedanceCreditsAvailableBalance: number
  seedanceCreditsLoading: boolean
  seedanceCreditsInitialized: boolean
  sidebarCollapsed: boolean
  defaultPlanId?: string
  hasEverLoggedIn: boolean
}

const state: IUserStore = {
  token: undefined,
  ownerSessionMode: false,
  ownerSessionVerified: false,
  userInfo: {},
  isAddAccountPorxy: false,
  lang: i18next.language || 'en',
  creditsBalance: 0,
  creditsLoading: false,
  creditsInitialized: false,
  seedanceCreditsBalance: 0,
  seedanceCreditsAvailableBalance: 0,
  seedanceCreditsLoading: false,
  seedanceCreditsInitialized: false,
  sidebarCollapsed: false,
  defaultPlanId: undefined,
  hasEverLoggedIn: false,
}

function getState(): IUserStore {
  return lodash.cloneDeep(state)
}

export function selectIsSignedIn(state: IUserStore): boolean {
  return state.ownerSessionMode ? state.ownerSessionVerified : Boolean(state.token)
}

// Choose the session source before hydration so cached browser state cannot establish owner identity.
export async function hydrateUserStore(ownerSessionMode: boolean, ownerSessionVerified: boolean) {
  useUserStore.persist.setOptions({
    merge(persisted, current) {
      const saved = (persisted ?? {}) as Partial<IUserStore>
      if (ownerSessionMode) {
        return {
          ...current,
          ...getState(),
          sidebarCollapsed: saved.sidebarCollapsed === true,
          ownerSessionMode: true,
          ownerSessionVerified,
          hasEverLoggedIn: ownerSessionVerified,
        }
      }
      return { ...current, ...saved, ownerSessionMode: false, ownerSessionVerified: false }
    },
  })
  await useUserStore.persist.rehydrate()
  // Storage access can fail (e.g. disabled browser storage), but verification does not depend on it.
  const current = useUserStore.getState()
  if (ownerSessionMode && (!current.ownerSessionMode || current.ownerSessionVerified !== ownerSessionVerified)) {
    useUserStore.setState({
      ...getState(),
      sidebarCollapsed: current.sidebarCollapsed,
      ownerSessionMode: true,
      ownerSessionVerified,
      hasEverLoggedIn: ownerSessionVerified,
    })
  }
}

export const useUserStore = createPersistStore(
  {
    ...getState(),
  },
  (set, _get) => {
    const methods = {
      setLang(lang: string) {
        set({ lang })
      },
      setIsAddAccountPorxy(isAddAccountPorxy: boolean) {
        set({ isAddAccountPorxy })
      },
      setToken(token: string) {
        if (_get().ownerSessionMode)
          return
        set({
          token,
          hasEverLoggedIn: true,
          creditsInitialized: false,
          seedanceCreditsInitialized: false,
        })
      },
      setUserInfo(userInfo: UserInfo) {
        set({ userInfo })
      },
      appInit(autoLoginToken?: string) {
        if (_get().ownerSessionMode && !_get().ownerSessionVerified)
          return
        if (!_get().token && autoLoginToken) {
          methods.setToken(autoLoginToken)
        }
        methods.getUserInfo()
        useAccountStore.getState().accountInit()
      },
      async getUserInfo() {
        const res = await getUserInfoApi()
        if (res?.code === 0 && res.data) {
          set({ userInfo: res.data })
          return res.data
        }
      },
      async fetchCreditsBalance() {
        set({ creditsInitialized: true })
      },
      setCreditsBalance(balance: number) {
        set({ creditsBalance: balance, creditsInitialized: true })
      },
      fetchSeedanceCreditsBalance() {
        const balance = _get().creditsBalance
        set({
          seedanceCreditsBalance: balance,
          seedanceCreditsAvailableBalance: balance,
          seedanceCreditsInitialized: true,
        })
      },
      setSeedanceCreditsBalance(balance: number) {
        set({
          seedanceCreditsBalance: balance,
          seedanceCreditsAvailableBalance: balance,
          seedanceCreditsInitialized: true,
        })
      },
      setSidebarCollapsed(collapsed: boolean) {
        set({ sidebarCollapsed: collapsed })
      },
      setDefaultPlanId(planId: string | undefined) {
        set({ defaultPlanId: planId })
      },
    }

    return methods
  },
  {
    name: 'User',
    skipHydration: true,
    partialize: (storeState) => {
      if (storeState.ownerSessionMode)
        return { sidebarCollapsed: storeState.sidebarCollapsed } as typeof storeState
      const {
        ownerSessionMode,
        ownerSessionVerified,
        creditsInitialized,
        creditsLoading,
        seedanceCreditsInitialized,
        seedanceCreditsLoading,
        ...rest
      } = storeState
      return rest as typeof storeState
    },
  },
  'localStorage',
)
