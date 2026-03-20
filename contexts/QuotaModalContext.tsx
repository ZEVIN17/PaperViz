import React, { createContext, useContext, useState, useCallback } from 'react';

type QuotaType = 'translate' | 'chat' | 'storage' | 'papers' | 'projects' | 'ocr';

interface QuotaModalState {
    isOpen: boolean;
    quotaType: QuotaType | null;
    message?: string;
}

interface QuotaModalContextType {
    state: QuotaModalState;
    showQuotaExhausted: (quotaType: QuotaType, message?: string) => void;
    hideQuotaModal: () => void;
}

const QuotaModalContext = createContext<QuotaModalContextType | undefined>(undefined);

export const QuotaModalProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const [state, setState] = useState<QuotaModalState>({
        isOpen: false,
        quotaType: null,
    });

    const showQuotaExhausted = useCallback((quotaType: QuotaType, message?: string) => {
        setState({
            isOpen: true,
            quotaType,
            message,
        });
    }, []);

    const hideQuotaModal = useCallback(() => {
        setState({
            isOpen: false,
            quotaType: null,
        });
    }, []);

    return (
        <QuotaModalContext.Provider value={{ state, showQuotaExhausted, hideQuotaModal }}>
            {children}
        </QuotaModalContext.Provider>
    );
};

/**
 * Hook to use the quota modal from anywhere in the app
 */
export const useQuotaModal = () => {
    const context = useContext(QuotaModalContext);
    if (!context) {
        throw new Error('useQuotaModal must be used within a QuotaModalProvider');
    }
    return context;
};

// 导出类型供其他地方使用
export type { QuotaType };
