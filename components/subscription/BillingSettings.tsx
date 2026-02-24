import React, { useEffect, useState, useCallback } from 'react';
import { PricingCard } from './PricingCard';
import { UsageGauge } from './UsageGauge';
import { fetchQuotaUsage, QuotaUsageResponse } from '../../lib/api';
import { Icon } from '../Icon';

export const BillingSettings: React.FC = () => {
    const [quotaUsage, setQuotaUsage] = useState<QuotaUsageResponse | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');

    // 获取用量数据的函数
    const fetchUsage = useCallback(() => {
        fetchQuotaUsage()
            .then(res => {
                if (res.success) {
                    setQuotaUsage(res.data);
                }
            })
            .catch(err => {
                console.error('刷新用量失败:', err);
            })
            .finally(() => {
                setLoading(false);
            });
    }, []);

    // 手动刷新处理
    const handleRefresh = useCallback(() => {
        setLoading(true);
        fetchUsage();
    }, [fetchUsage]);

    useEffect(() => {
        let isMounted = true;
        setLoading(true);
        fetchUsage();
        
        // 每 30 秒自动刷新用量数据，确保及时反映 AI 对话等操作的消耗
        const intervalId = setInterval(() => {
            if (isMounted) {
                fetchUsage();
            }
        }, 30000);
        
        return () => {
            isMounted = false;
            clearInterval(intervalId);
        };
    }, [fetchUsage]);

    if (loading) {
        return (
            <div className="flex justify-center items-center py-20 text-gray-400">
                <Icon name="progress_activity" className="animate-spin text-3xl" />
            </div>
        );
    }

    if (error) {
        return (
            <div className="p-4 bg-red-50 text-red-600 rounded-xl my-4 text-center">
                加载失败: {error}
            </div>
        );
    }

    if (!quotaUsage) return null;

    return (
        <div className="space-y-8 animate-fade-in-up w-full">
            {/* 顶部：当前方案卡片展示 */}
            <div className="w-full mb-8">
                <label className="block text-sm font-bold text-gray-700 mb-4 font-sans uppercase tracking-widest px-1">当前方案</label>
                <PricingCard
                    horizontal={true}
                    compact={true}
                    highlight={true}
                    title={quotaUsage.tier.name === '内部使用版' ? 'Ultimate' : quotaUsage.tier.name}
                    description=""
                    buttonText="当前生效中"
                    buttonVariant="outline"
                    features={[
                        { text: '基础学术图谱及笔记管理' },
                        {
                            text: `${quotaUsage.storage.totalFormatted} 专属云空间`
                        },
                        {
                            text: `${quotaUsage.translate.isUnlimited ? '无限制' : quotaUsage.translate.papersTotal} 篇/月 全文精翻额度`
                        },
                        {
                            text: `每月 ${quotaUsage.chat.isUnlimited ? '无限制' : quotaUsage.chat.tokensTotalFormatted} Tokens AI 对话`
                        }
                    ]}
                />
            </div>

            {/* 中部：用量监控仪表盘 */}
            <div className="w-full mb-8">
                <div className="flex justify-between items-center mb-4">
                    <label className="block text-sm font-bold text-gray-700 font-sans uppercase tracking-widest px-1">各项权益使用量</label>
                    <button 
                        onClick={handleRefresh}
                        disabled={loading}
                        className="flex items-center gap-1 text-sm text-gray-500 hover:text-gray-700 transition-colors disabled:opacity-50"
                    >
                        <Icon name="refresh" className={`text-lg ${loading ? 'animate-spin' : ''}`} />
                        <span>刷新</span>
                    </button>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-6 relative w-full">
                    <UsageGauge
                        title="存储空间"
                        icon="cloud"
                        percentage={quotaUsage.storage.percentage}
                        usedText={quotaUsage.storage.usedFormatted}
                        totalText={quotaUsage.storage.totalFormatted}
                        isUnlimited={quotaUsage.storage.isUnlimited}
                        colorScheme="warm"
                    />
                    <UsageGauge
                        title="全文翻译"
                        icon="translate"
                        percentage={quotaUsage.translate.papersTotal === -1 ? 0 : Math.round((quotaUsage.translate.papersUsed / quotaUsage.translate.papersTotal) * 100)}
                        usedText={`${quotaUsage.translate.papersUsed} 篇`}
                        totalText={`${quotaUsage.translate.papersTotal === -1 ? '∞' : quotaUsage.translate.papersTotal} 篇`}
                        isUnlimited={quotaUsage.translate.isUnlimited}
                        colorScheme="warm"
                    />
                    <UsageGauge
                        title="AI TOKENS"
                        icon="psychology"
                        percentage={quotaUsage.chat.percentage}
                        usedText={quotaUsage.chat.tokensUsedFormatted}
                        totalText={quotaUsage.chat.tokensTotalFormatted}
                        isUnlimited={quotaUsage.chat.isUnlimited}
                        colorScheme="warm"
                    />
                </div>
            </div>

            {/* 底部：剩余升级方案展示（垂直布局） */}
            <div className="border-t border-gray-100 pt-8 w-full">
                <label className="block text-sm font-bold text-gray-700 mb-4 font-sans uppercase tracking-widest px-1">探索更多科研能力</label>
                <div className="flex flex-col gap-6 w-full">
                    <div className="w-full">
                        <PricingCard
                            horizontal={true}
                            compact={false}
                            highlight={false}
                            title="专业版 Pro"
                            description="适合高频科研主力用户"
                            buttonText="敬请期待"
                            buttonVariant="disabled"
                            features={[
                                { text: '项目数与论文数无限制' },
                                { text: '1GB 专属云空间', subtext: '单文档最高 50MB' },
                                { text: '25 篇/月 全文精翻额度', subtext: '单篇最高 30 页' },
                                { text: '每月 150 万 Tokens AI 对话' }
                            ]}
                        />
                    </div>
                    <div className="w-full">
                        <PricingCard
                            horizontal={true}
                            compact={false}
                            highlight={false}
                            title="科研版 Ultra"
                            description="为深度科研与重度需求打造"
                            buttonText="敬请期待"
                            buttonVariant="disabled"
                            features={[
                                { text: '项目数与论文数无限制' },
                                { text: '10GB 专属云空间', subtext: '单文档最高 100MB' },
                                { text: '50 篇/月 全文精翻额度', subtext: '单篇最高 50 页' },
                                { text: '每月 200 万 Tokens AI 对话' }
                            ]}
                        />
                    </div>
                </div>
            </div>
        </div>
    );
};
