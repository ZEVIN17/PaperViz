import React, { useEffect, useState } from 'react';
import { PricingCard } from './PricingCard';
import { UsageGauge } from './UsageGauge';
import { fetchQuotaUsage, QuotaUsageResponse } from '../../lib/api';
import { Icon } from '../Icon';

export const BillingSettings: React.FC = () => {
    const [quotaUsage, setQuotaUsage] = useState<QuotaUsageResponse | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');

    useEffect(() => {
        let isMounted = true;
        setLoading(true);
        fetchQuotaUsage()
            .then(res => {
                if (isMounted && res.success) {
                    setQuotaUsage(res.data);
                }
            })
            .catch(err => {
                if (isMounted) setError(err.message || '加载用量失败');
            })
            .finally(() => {
                if (isMounted) setLoading(false);
            });
        return () => {
            isMounted = false;
        };
    }, []);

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
            {/* 顶部：当前选择方案 */}
            <div className="flex items-center gap-3 bg-primary/5 px-6 py-4 rounded-xl border border-primary/10 w-full mb-6">
                <Icon name="workspace_premium" className="text-primary text-2xl" />
                <span className="text-gray-500 font-medium font-sans">当前方案：</span>
                <span className="text-xl font-bold text-primary font-display tracking-wide uppercase">
                    {quotaUsage.tier.name}
                </span>
            </div>

            {/* 中部：用量监控仪表盘 */}
            <div className="w-full mb-8">
                <label className="block text-sm font-bold text-gray-700 mb-4 font-sans uppercase tracking-widest px-1">各项权益使用量</label>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-6 relative w-full">
                    <UsageGauge
                        title="存储专属云空间"
                        icon="cloud"
                        percentage={quotaUsage.storage.percentage}
                        usedText={quotaUsage.storage.usedFormatted}
                        totalText={quotaUsage.storage.totalFormatted}
                        isUnlimited={quotaUsage.storage.isUnlimited}
                        colorScheme="blue"
                        subtext={`剩余 ${quotaUsage.storage.remaining}`}
                    />
                    <UsageGauge
                        title="全文翻译篇数"
                        icon="translate"
                        percentage={quotaUsage.translate.papersTotal === -1 ? 0 : Math.round((quotaUsage.translate.papersUsed / quotaUsage.translate.papersTotal) * 100)}
                        usedText={`${quotaUsage.translate.papersUsed} 篇`}
                        totalText={`${quotaUsage.translate.papersTotal === -1 ? '∞' : quotaUsage.translate.papersTotal} 篇`}
                        isUnlimited={quotaUsage.translate.isUnlimited}
                        colorScheme="green"
                        subtext={quotaUsage.translate.isUnlimited ? undefined : `剩余 ${quotaUsage.translate.papersRemaining} 篇`}
                    />
                    <UsageGauge
                        title="对话 AI Tokens"
                        icon="psychology"
                        percentage={quotaUsage.chat.percentage}
                        usedText={quotaUsage.chat.tokensUsedFormatted}
                        totalText={quotaUsage.chat.tokensTotalFormatted}
                        isUnlimited={quotaUsage.chat.isUnlimited}
                        colorScheme="primary"
                        subtext={quotaUsage.chat.isUnlimited ? "约可对话 ∞ 轮" : `剩余 ${quotaUsage.chat.tokensRemaining} / 约可对话 ${quotaUsage.chat.estimatedChatsRemaining} 轮`}
                    />
                </div>
            </div>

            {/* 底部：剩余升级方案展示（垂直布局） */}
            <div className="border-t border-gray-100 pt-8 w-full">
                <label className="block text-sm font-bold text-gray-700 mb-4 font-sans uppercase tracking-widest px-1">探索更多科研能力</label>
                <div className="flex flex-col gap-6 w-full">
                    <div className="w-full">
                        <PricingCard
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
