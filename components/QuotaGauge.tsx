/**
 * 用量仪表盘组件 (QuotaGauge)
 * 用于展示用户的存储空间、翻译页数、AI Tokens使用量
 */

import React from 'react';

export interface QuotaGaugeProps {
    /** 标签名称 */
    label: string;
    /** 当前使用值 */
    used: number | string;
    /** 总配额 */
    total: number | string;
    /** 百分比 (0-100) */
    percentage: number;
    /** 单位 */
    unit?: string;
    /** 是否是无限制 */
    isUnlimited?: boolean;
    /** 颜色主题 */
    color?: 'primary' | 'blue' | 'green' | 'purple';
    /** 图标 */
    icon?: string;
    /** 额外信息 */
    subtext?: string;
}

const colorMap = {
    primary: {
        gradient: 'from-amber-500 to-amber-600',
        bgLight: 'bg-amber-50',
        text: 'text-amber-600',
        ring: 'ring-amber-100',
    },
    blue: {
        gradient: 'from-blue-500 to-blue-600',
        bgLight: 'bg-blue-50',
        text: 'text-blue-600',
        ring: 'ring-blue-100',
    },
    green: {
        gradient: 'from-emerald-500 to-emerald-600',
        bgLight: 'bg-emerald-50',
        text: 'text-emerald-600',
        ring: 'ring-emerald-100',
    },
    purple: {
        gradient: 'from-violet-500 to-violet-600',
        bgLight: 'bg-violet-50',
        text: 'text-violet-600',
        ring: 'ring-violet-100',
    },
};

export const QuotaGauge: React.FC<QuotaGaugeProps> = ({
    label,
    used,
    total,
    percentage,
    unit = '',
    isUnlimited = false,
    color = 'primary',
    icon,
    subtext,
}) => {
    const colors = colorMap[color];
    const displayPercentage = isUnlimited ? 0 : Math.min(100, Math.max(0, percentage));
    
    // 计算仪表盘圆弧
    const radius = 45;
    const circumference = 2 * Math.PI * radius;
    const strokeDashoffset = circumference - (displayPercentage / 100) * circumference;
    
    return (
        <div className={`relative flex flex-col items-center p-6 ${colors.bgLight} rounded-2xl border ${colors.ring} transition-all duration-300 hover:shadow-md`}>
            {/* 标题 */}
            <div className="flex items-center gap-2 mb-4">
                {icon && (
                    <span className={`material-symbols-outlined ${colors.text} text-xl`}>
                        {icon}
                    </span>
                )}
                <h4 className="font-display font-bold text-gray-700 text-sm uppercase tracking-wide">
                    {label}
                </h4>
            </div>
            
            {/* 仪表盘圆环 */}
            <div className="relative w-32 h-32 mb-4">
                <svg className="w-full h-full transform -rotate-90" viewBox="0 0 100 100">
                    {/* 背景圆环 */}
                    <circle
                        cx="50"
                        cy="50"
                        r={radius}
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="8"
                        className="text-gray-200"
                    />
                    {/* 进度圆环 */}
                    {isUnlimited ? (
                        <circle
                            cx="50"
                            cy="50"
                            r={radius}
                            fill="none"
                            stroke="url(#gradient-unlimited)"
                            strokeWidth="8"
                            strokeLinecap="round"
                            strokeDasharray={circumference}
                            strokeDashoffset={0}
                            className="transition-all duration-1000 ease-out"
                        />
                    ) : (
                        <circle
                            cx="50"
                            cy="50"
                            r={radius}
                            fill="none"
                            stroke={`url(#gradient-${color})`}
                            strokeWidth="8"
                            strokeLinecap="round"
                            strokeDasharray={circumference}
                            strokeDashoffset={strokeDashoffset}
                            className="transition-all duration-1000 ease-out"
                        />
                    )}
                    {/* 渐变定义 */}
                    <defs>
                        <linearGradient id="gradient-primary" x1="0%" y1="0%" x2="100%" y2="0%">
                            <stop offset="0%" stopColor="#f59e0b" />
                            <stop offset="100%" stopColor="#d97706" />
                        </linearGradient>
                        <linearGradient id="gradient-blue" x1="0%" y1="0%" x2="100%" y2="0%">
                            <stop offset="0%" stopColor="#3b82f6" />
                            <stop offset="100%" stopColor="#2563eb" />
                        </linearGradient>
                        <linearGradient id="gradient-green" x1="0%" y1="0%" x2="100%" y2="0%">
                            <stop offset="0%" stopColor="#10b981" />
                            <stop offset="100%" stopColor="#059669" />
                        </linearGradient>
                        <linearGradient id="gradient-purple" x1="0%" y1="0%" x2="100%" y2="0%">
                            <stop offset="0%" stopColor="#8b5cf6" />
                            <stop offset="100%" stopColor="#7c3aed" />
                        </linearGradient>
                        <linearGradient id="gradient-unlimited" x1="0%" y1="0%" x2="100%" y2="0%">
                            <stop offset="0%" stopColor="#10b981" />
                            <stop offset="100%" stopColor="#34d399" />
                        </linearGradient>
                    </defs>
                </svg>
                
                {/* 中心百分比显示 */}
                <div className="absolute inset-0 flex flex-col items-center justify-center">
                    {isUnlimited ? (
                        <span className="text-2xl font-display font-bold text-emerald-500">
                            ∞
                        </span>
                    ) : (
                        <span className={`text-2xl font-display font-bold ${colors.text}`}>
                            {percentage}%
                        </span>
                    )}
                </div>
            </div>
            
            {/* 用量信息 */}
            <div className="text-center">
                <div className="flex items-center justify-center gap-1 mb-1">
                    <span className="text-lg font-display font-bold text-gray-800">
                        {typeof used === 'number' ? used.toLocaleString() : used}
                    </span>
                    {unit && <span className="text-xs text-gray-500">{unit}</span>}
                    <span className="text-gray-400 text-sm">/</span>
                    <span className="text-sm font-medium text-gray-500">
                        {typeof total === 'number' ? total.toLocaleString() : total}
                        {unit && !isUnlimited && <span className="text-xs ml-0.5">{unit}</span>}
                    </span>
                </div>
                {subtext && (
                    <p className="text-xs text-gray-400 font-sans">{subtext}</p>
                )}
            </div>
        </div>
    );
};

export default QuotaGauge;
