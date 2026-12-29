import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react'

import type { ReactNode } from 'react'

import { api } from '../api/client'
import type { components } from '../api/schema'

type Store = components['schemas']['Store']

type StoreContextType = {
  stores: Store[]
  activeStores: Store[]
  storeId: number
  selectedStore: Store | undefined
  setStoreId: (id: number) => void
  refreshStores: () => Promise<void>
  loading: boolean
  error: string
}

const STORAGE_KEY = 'restaurant-ai.selected-store-id'

const StoreContext =
  createContext<StoreContextType | undefined>(undefined)

function readSavedStoreId(): number {
  try {
    const value = localStorage.getItem(STORAGE_KEY)
    const id = Number(value)

    return Number.isSafeInteger(id) && id > 0
      ? id
      : 0
  } catch {
    return 0
  }
}

function saveStoreId(id: number) {
  try {
    if (id > 0) {
      localStorage.setItem(STORAGE_KEY, String(id))
    } else {
      localStorage.removeItem(STORAGE_KEY)
    }
  } catch {
    // localStorageが利用できない場合も動作を継続
  }
}

export function StoreProvider({
  children,
}: {
  children: ReactNode
}) {
  const [stores, setStores] = useState<Store[]>([])

  const [storeId, setStoreIdState] =
    useState<number>(readSavedStoreId)

  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const activeStores = useMemo(
    () => stores.filter(store => store.is_active),
    [stores],
  )

  const selectedStore = activeStores.find(
    store => store.id === storeId,
  )

  const refreshStores = useCallback(async () => {
    setLoading(true)
    setError('')

    try {
      const result = await api.GET('/api/stores')

      if (!result.response.ok || !result.data) {
        throw new Error(
          '店舗一覧の取得に失敗しました。',
        )
      }

      const newStores = result.data

      const availableStores = newStores.filter(
        store => store.is_active,
      )

      setStores(newStores)

      setStoreIdState(currentId => {
        const exists = availableStores.some(
          store => store.id === currentId,
        )

        if (exists) {
          return currentId
        }

        return availableStores[0]?.id ?? 0
      })
    } catch (e) {
      const message =
        e instanceof Error
          ? e.message
          : '店舗情報の取得に失敗しました。'

      setError(message)

      throw new Error(message)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void refreshStores().catch(() => {
      // エラーはContextで管理
    })
  }, [refreshStores])

  useEffect(() => {
    if (!loading && !error) {
      saveStoreId(storeId)
    }
  }, [storeId, loading, error])

  const setStoreId = useCallback(
    (id: number) => {
      const exists = activeStores.some(
        store => store.id === id,
      )

      if (exists) {
        setStoreIdState(id)
      }
    },
    [activeStores],
  )

  return (
    <StoreContext.Provider
      value={{
        stores,
        activeStores,
        storeId,
        selectedStore,
        setStoreId,
        refreshStores,
        loading,
        error,
      }}
    >
      {children}
    </StoreContext.Provider>
  )
}

export function useStore() {
  const context = useContext(StoreContext)

  if (!context) {
    throw new Error(
      'useStore must be used within StoreProvider',
    )
  }

  return context
}
