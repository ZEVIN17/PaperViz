import React from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuotaModal } from '../contexts/QuotaModalContext';
import { QuotaExhaustedModal } from './QuotaExhaustedModal';

/**
 * 全局额度用尽弹窗
 * 可以在任何地方通过 useQuotaModal hook 调用显示
 */
export const GlobalQuotaModal: React.FC = () => {
    const navigate = useNavigate();
    const { state, hideQuotaModal } = useQuotaModal();

    const handleGoToSubscription = () => {
        hideQuotaModal();
        navigate('/dashboard?tab=subscription');
    };

    return (
        <QuotaExhaustedModal
            isOpen={state.isOpen}
            onClose={hideQuotaModal}
            onGoToSubscription={handleGoToSubscription}
            quotaType={state.quotaType || 'translate'}
            message={state.message}
        />
    );
};

export default GlobalQuotaModal;
