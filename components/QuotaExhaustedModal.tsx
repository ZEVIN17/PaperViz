import React from 'react';
import { Icon } from './Icon';

interface QuotaExhaustedModalProps {
    isOpen: boolean;
    onClose: () => void;
    onGoToSubscription: () => void;
    quotaType: 'translate' | 'chat' | 'storage' | 'papers' | 'projects' | 'ocr';
    message?: string; // 后端返回的具体错误信息
}

/**
 * 额度用尽弹窗组件
 * 当用户的某项额度消耗完毕时显示
 */
export const QuotaExhaustedModal: React.FC<QuotaExhaustedModalProps> = ({
    isOpen,
    onClose,
    onGoToSubscription,
    quotaType,
    message
}) => {
    if (!isOpen) return null;

    const quotaLabels: Record<string, string> = {
        translate: '翻译',
        chat: 'AI 对话',
        storage: '存储空间',
        papers: '论文数量',
        projects: '项目数量',
        ocr: 'OCR 识别',
    };

    const quotaName = quotaLabels[quotaType] || '功能';

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center">
            {/* 背景遮罩 */}
            <div 
                className="absolute inset-0 bg-ink/40 backdrop-blur-sm transition-opacity"
                onClick={onClose}
            />
            
            {/* 弹窗内容 */}
            <div className="relative bg-white rounded-2xl shadow-2xl max-w-md w-full mx-4 p-8 animate-fade-in-up">
                {/* 关闭按钮 */}
                <button 
                    onClick={onClose}
                    className="absolute top-4 right-4 text-gray-400 hover:text-ink transition-colors"
                >
                    <Icon name="close" className="text-xl" />
                </button>

                {/* 图标 */}
                <div className="w-16 h-16 rounded-full bg-amber-50 flex items-center justify-center mx-auto mb-5 border border-amber-100">
                    <Icon name="warning" className="text-3xl text-amber-500" />
                </div>

                {/* 标题 */}
                <h3 className="text-xl font-bold text-ink font-display text-center mb-4">
                    您的{quotaName}额度已使用完毕
                </h3>

                {/* 说明文字 */}
                <p className="text-gray-500 font-sans text-sm leading-relaxed text-center mb-6">
                    详情请前往 <span className="font-semibold text-primary">用户设置 → 订阅管理</span> 页面查询。
                </p>

                {/* 感谢语 */}
                <p className="text-gray-400 font-sans text-xs leading-relaxed text-center mb-6 italic">
                    感谢您对 PaperViz 的每一次订阅，让我们共创 PaperViz！
                </p>

                {/* 按钮组 */}
                <div className="flex gap-3">
                    <button
                        onClick={onClose}
                        className="flex-1 px-6 py-2.5 rounded-full border border-gray-300 text-gray-600 text-sm font-bold hover:bg-gray-50 transition-all font-sans"
                    >
                        稍后再说
                    </button>
                    <button
                        onClick={onGoToSubscription}
                        className="flex-1 px-6 py-2.5 rounded-full bg-primary text-white text-sm font-bold shadow-sm hover:bg-primary-dark transition-all font-sans"
                    >
                        立即升级
                    </button>
                </div>
            </div>
        </div>
    );
};

// 导出组件名称
export default QuotaExhaustedModal;
