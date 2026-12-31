import { createContext, useContext } from 'react'

// Panels consume a reading session without importing the component that
// owns it. This module has no PDF, model, renderer or storage side effects.
export const Reading = createContext(null)
export const useReading = () => useContext(Reading)
