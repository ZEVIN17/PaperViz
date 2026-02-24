import React from 'react';
import { Icon } from '../Icon';

export interface UsageGaugeProps {
    title: string;
    percentage: number;
    usedText: string;
    totalText: string;
    isUnlimited?: boolean;
    colorScheme?: 'primary' | 'blue' | 'green' | 'purple' | 'warm';
    icon?: string;
    subtext?: string;
}

const colorMap = {
    primary: {
        strokeStart: '#f59e0b',
        strokeEnd: '#d97706',
        gradientId: 'gauge-grad-primary',
        text: 'text-amber-600',
        bg: 'bg-amber-50/30',
        border: 'border-amber-100',
    },
    blue: {
        strokeStart: '#3b82f6',
        strokeEnd: '#2563eb',
        gradientId: 'gauge-grad-blue',
        text: 'text-blue-600',
        bg: 'bg-blue-50/30',
        border: 'border-blue-100',
    },
    green: {
        strokeStart: '#10b981',
        strokeEnd: '#059669',
        gradientId: 'gauge-grad-green',
        text: 'text-emerald-600',
        bg: 'bg-emerald-50/30',
        border: 'border-emerald-100',
    },
    purple: {
        strokeStart: '#8b5cf6',
        strokeEnd: '#7c3aed',
        gradientId: 'gauge-grad-purple',
        text: 'text-violet-600',
        bg: 'bg-violet-50/30',
        border: 'border-violet-100',
    },
    warm: {
        strokeStart: '#a0522d',
        strokeEnd: '#8b4513',
        gradientId: 'gauge-grad-warm',
        text: 'text-[#a0522d]',
        bg: 'bg-transparent',
        border: 'border-[#e6dcc8]',
    }
};

export const UsageGauge: React.FC<UsageGaugeProps> = ({
    title,
    percentage,
    usedText,
    totalText,
    isUnlimited = false,
    colorScheme = 'primary',
    icon,
    subtext
}) => {
    const [showTooltip, setShowTooltip] = React.useState(false);
    const safePercentage = isUnlimited ? 0 : Math.min(100, Math.max(0, percentage));
    const colors = colorMap[colorScheme];

    // Semi-circle SVG settings
    const radius = 80;
    const strokeWidth = 14;
    const circumference = Math.PI * radius;
    // For a semi-circle, the total dasharray is Math.PI * r.
    const strokeDashoffset = circumference - (safePercentage / 100) * circumference;

    return (
        <div
            className={`relative flex flex-col items-center p-6 rounded-2xl border ${colors.border} ${colors.bg} shadow-sm hover:shadow-md transition-shadow duration-300 w-full cursor-help`}
            onMouseEnter={() => setShowTooltip(true)}
            onMouseLeave={() => setShowTooltip(false)}
            onClick={() => setShowTooltip(!showTooltip)}
        >
            {/* Tooltip Popup */}
            {showTooltip && (
                <div className="absolute top-[-54px] z-10 w-48 text-center bg-white border border-gray-100 shadow-xl rounded-lg py-3 px-4 shadow-black/5 animate-in fade-in slide-in-from-bottom-2 duration-200">
                    <div className="text-[11px] font-bold uppercase tracking-widest text-gray-400 mb-1.5 font-sans">
                        {title}明细
                    </div>
                    {isUnlimited ? (
                        <div className={`text-sm font-sans font-medium ${colors.text}`}>已解锁无限制容量</div>
                    ) : (
                        <div className="flex flex-col gap-1 text-xs font-sans text-gray-600">
                            <div className="flex justify-between items-center text-left">
                                <span>可用总计：</span>
                                <span className="font-bold font-mono text-gray-800">{totalText}</span>
                            </div>
                            <div className="flex justify-between items-center text-left">
                                <span>当前已用：</span>
                                <span className={`font-bold font-mono ${colors.text}`}>{usedText}</span>
                            </div>
                        </div>
                    )}
                    {/* Tooltip arrow */}
                    <div className="absolute -bottom-1.5 left-1/2 -translate-x-1/2 w-3 h-3 bg-white border-b border-r border-gray-100 rotate-45" />
                </div>
            )}

            {/* Header / Title */}
            <div className="flex items-center gap-2 mb-4 w-full justify-center">
                {icon && <Icon name={icon} className={`${colors.text} text-xl`} />}
                <h3 className="font-display font-bold text-gray-700 text-sm md:text-base tracking-wide uppercase">
                    {title}
                </h3>
            </div>

            {/* Gauge Wrapper */}
            <div className="relative w-48 h-28 flex justify-center overflow-hidden">
                {/* SVG Gauge */}
                <svg
                    viewBox="0 0 200 120"
                    className="w-full h-full transform translate-y-2"
                >
                    <defs>
                        <linearGradient id={colors.gradientId} x1="0%" y1="0%" x2="100%" y2="0%">
                            <stop offset="0%" stopColor={colors.strokeStart} />
                            <stop offset="100%" stopColor={colors.strokeEnd} />
                        </linearGradient>
                    </defs>

                    {/* Background Arc */}
                    <path
                        d="M 20 100 A 80 80 0 0 1 180 100"
                        fill="none"
                        stroke="#e5e7eb" // gray-200
                        strokeWidth={strokeWidth}
                        strokeLinecap="round"
                    />

                    {/* Foreground Arc */}
                    <path
                        d="M 20 100 A 80 80 0 0 1 180 100"
                        fill="none"
                        stroke={isUnlimited ? colors.strokeStart : `url(#${colors.gradientId})`}
                        strokeWidth={strokeWidth}
                        strokeLinecap="round"
                        strokeDasharray={circumference}
                        strokeDashoffset={isUnlimited ? 0 : strokeDashoffset}
                        className="transition-all duration-1000 ease-out"
                    />
                </svg>

                {/* Percentage Text below the concave arc */}
                <div className="absolute bottom-1 left-0 right-0 flex flex-col items-center justify-end">
                    <div className="flex items-baseline gap-1">
                        {isUnlimited ? (
                            <span className={`text-3xl font-display font-bold ${colors.text}`}>∞</span>
                        ) : (
                            <>
                                <span className={`text-4xl font-display font-bold text-ink tracking-tight`}>
                                    {Math.round(safePercentage)}
                                </span>
                                <span className={`text-xl font-bold ${colors.text}`}>%</span>
                            </>
                        )}
                    </div>
                </div>
            </div>

        </div>
    );
};
