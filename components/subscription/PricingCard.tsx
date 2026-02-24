import React from 'react';

export interface PricingFeature {
    text: string;
    subtext?: string;
}

export interface PricingCardProps {
    title: string;
    description: string;
    features: PricingFeature[];
    isPopular?: boolean;
    highlight?: boolean;
    highlightLabel?: string;
    compact?: boolean;
    horizontal?: boolean;
    buttonText: string;
    buttonAction?: () => void;
    buttonVariant?: 'primary' | 'outline' | 'disabled';
}

export const PricingCard: React.FC<PricingCardProps> = ({
    title,
    description,
    features,
    isPopular,
    highlight,
    highlightLabel,
    compact,
    horizontal = false,
    buttonText,
    buttonAction,
    buttonVariant = 'primary'
}) => {
    const isHighlighted = isPopular || highlight;
    const label = highlightLabel || (isPopular ? 'Most Popular' : null);

    // 对于横向排版（应用在“探索更多能力”中），采用 Flex-Row 的布局
    if (horizontal) {
        return (
            <div className={`relative w-full bg-white rounded-2xl border ${isHighlighted ? 'border-primary shadow-md z-10' : 'border-gray-200 shadow-sm'} ${compact ? 'p-3 md:p-4' : 'p-5'} transition-transform duration-300 hover:shadow-md flex flex-col md:flex-row items-center ${compact ? 'gap-4 md:gap-6' : 'gap-6 md:gap-8'}`}>
                {/* Background Decors */}
                {isHighlighted && (
                    <div className="absolute top-0 left-0 w-2 h-full bg-primary rounded-l-2xl"></div>
                )}

                {/* Left: Title & Description */}
                <div className="flex flex-col flex-1 w-full md:w-1/3 shrink-0 text-left">
                    <div className={`flex items-center gap-3 ${compact ? 'mb-1' : 'mb-2'}`}>
                        <h4 className={`font-display text-text-main ${compact ? 'text-xl' : 'text-2xl'} font-bold`}>{title}</h4>
                        {label && (
                            <span className="bg-primary/10 text-primary px-2 py-0.5 rounded text-xs font-bold tracking-widest uppercase">{label}</span>
                        )}
                    </div>
                    {description && (
                        <p className={`font-sans text-gray-500 leading-relaxed mb-1 ${compact ? 'text-xs' : 'text-sm'}`}>
                            {description}
                        </p>
                    )}
                    {title === 'Ultimate' || title === '内部使用版' ? (
                        <div className={`flex items-center gap-2 ${compact ? 'mt-1' : 'mt-2'}`}>
                            <span className={`text-[#a0522d] opacity-90 ${compact ? 'text-xl' : 'text-2xl'}`} style={{ fontFamily: "'Snell Roundhand', 'Apple Chancery', 'Brush Script MT', 'Lucida Handwriting', cursive", fontStyle: 'italic' }}>Specially designed by Zevin</span>
                        </div>
                    ) : (
                        <div className={`flex items-center gap-2 ${compact ? 'mt-1' : 'mt-2'}`}>
                            <span className={`font-display font-bold text-[#a0522d] tracking-tight ${compact ? 'text-lg' : 'text-xl'}`}>Beta</span>
                            <span className="text-[#a0522d]/80 font-sans text-xs">内测期</span>
                        </div>
                    )}
                </div>

                {/* Middle: Features */}
                <div className={`flex flex-col flex-1 w-full md:w-1/3 ${compact ? 'gap-2' : 'gap-3'} border-t md:border-t-0 md:border-l ${isHighlighted ? 'border-primary/20' : 'border-gray-100'} ${compact ? 'pt-3 md:pt-0 md:pl-6' : 'pt-4 md:pt-0 md:pl-8'}`}>
                    {features.map((feature, idx) => (
                        <div key={idx} className="flex items-start gap-3 w-full">
                            <span className="material-symbols-outlined text-primary mt-0.5 opacity-80 shrink-0 text-lg">check_circle</span>
                            <div className="flex flex-col flex-1">
                                <span className="font-sans text-gray-700 font-medium text-sm">{feature.text}</span>
                                {feature.subtext && (
                                    <span className="font-sans text-gray-400 text-xs mt-0.5">{feature.subtext}</span>
                                )}
                            </div>
                        </div>
                    ))}
                </div>

                {/* Right: Action Button */}
                <div className={`w-full md:w-1/4 shrink-0 flex items-center justify-end border-t md:border-t-0 border-gray-100 ${compact ? 'pt-3 md:pt-0' : 'pt-4 md:pt-0'}`}>
                    <div className="w-full md:w-3/4">
                        {buttonVariant === 'primary' && (
                            <button
                                onClick={buttonAction}
                                className={`w-full bg-primary text-white font-bold tracking-wide rounded-xl flex items-center justify-center transition-all cursor-pointer hover:shadow-lg hover:-translate-y-0.5 ${compact ? 'py-2 text-xs' : 'py-3 text-sm'}`}
                            >
                                {buttonText}
                            </button>
                        )}
                        {buttonVariant === 'outline' && (
                            <button
                                onClick={buttonAction}
                                className={`w-full bg-white border border-primary text-primary hover:bg-primary/5 font-bold tracking-wide rounded-xl flex items-center justify-center transition-all cursor-pointer hover:shadow-sm ${compact ? 'py-2 text-xs' : 'py-3 text-sm'}`}
                            >
                                {buttonText}
                            </button>
                        )}
                        {buttonVariant === 'disabled' && (
                            <button
                                disabled
                                className={`w-full bg-gray-100 text-gray-400 font-bold tracking-wide rounded-xl flex items-center justify-center cursor-not-allowed ${compact ? 'py-2 text-xs' : 'py-3 text-sm'}`}
                            >
                                {buttonText}
                            </button>
                        )}
                    </div>
                </div>
            </div>
        );
    }

    // 默认竖向排版
    return (
        <div className={`relative w-full h-full bg-white rounded-3xl border ${isHighlighted ? 'border-primary shadow-[0_20px_50px_-12px_rgba(160,82,45,0.2)] md:scale-105 z-10' : 'border-primary/20 shadow-sm mt-0 md:mt-4'} p-2 flex flex-col transition-transform duration-300`}>
            {label && (
                <div className={`absolute ${compact ? '-top-3' : '-top-4'} left-1/2 -translate-x-1/2 bg-primary text-white ${compact ? 'px-3 py-0.5 text-[10px]' : 'px-4 py-1 flex items-center justify-center text-xs'} rounded-full font-bold tracking-widest uppercase shadow-md z-20 whitespace-nowrap`}>
                    {label}
                </div>
            )}

            <div className={`w-full h-full rounded-2xl border-2 border-dashed ${isHighlighted ? 'border-primary/20 bg-primary/[0.02]' : 'border-primary/10'} ${compact ? 'p-4 md:p-5' : 'p-6 md:p-8'} relative flex flex-col flex-1`}>
                {/* Background Decors */}
                {isHighlighted && (
                    <>
                        <div className="absolute top-0 left-0 w-full h-2 bg-gradient-to-r from-transparent via-primary/40 to-transparent"></div>
                        <div className="absolute -right-10 -top-10 w-32 h-32 bg-primary/5 rounded-full blur-2xl pointer-events-none"></div>
                    </>
                )}

                {/* Content */}
                <div className="relative z-10 flex flex-col items-center flex-1 w-full">
                    <h4 className={`font-display text-text-main ${compact ? 'mb-2 text-xl' : 'mb-3 text-2xl'} font-bold`}>{title}</h4>

                    {title === 'Ultimate' || title === '内部使用版' ? (
                        <div className={`flex items-end justify-center gap-1 ${compact ? 'mb-4' : 'mb-6'}`}>
                            <span className={`text-[#a0522d] opacity-90 ${compact ? 'text-2xl' : 'text-3xl'}`} style={{ fontFamily: "'Snell Roundhand', 'Apple Chancery', 'Brush Script MT', 'Lucida Handwriting', cursive", fontStyle: 'italic' }}>Specially designed by Zevin</span>
                        </div>
                    ) : (
                        <div className={`flex items-end justify-center gap-1 ${compact ? 'mb-4' : 'mb-6'}`}>
                            <span className={`font-display font-bold text-[#a0522d] tracking-tight ${compact ? 'text-2xl' : 'text-4xl'}`}>Beta</span>
                            <span className={`text-[#a0522d]/80 font-display mb-1 ${compact ? 'text-xs' : 'text-sm'}`}>内测中</span>
                        </div>
                    )}

                    <p className={`font-display text-text-main/70 text-center leading-relaxed ${compact ? 'mb-4 h-8 text-xs' : 'mb-8 h-10 text-sm'} flex items-center justify-center`}>
                        {description}
                    </p>

                    <div className={`w-full h-px bg-primary/10 ${compact ? 'mb-4' : 'mb-8'}`}></div>

                    {/* Features */}
                    <div className={`flex flex-col text-left w-full flex-1 ${compact ? 'gap-3 mb-4' : 'gap-5 mb-8'}`}>
                        {features.map((feature, idx) => (
                            <div key={idx} className="flex items-start gap-3 w-full">
                                <span className={`material-symbols-outlined text-primary mt-0.5 opacity-80 shrink-0 ${compact ? 'text-base' : 'text-xl'}`}>check_circle</span>
                                <div className="flex flex-col flex-1">
                                    <span className={`font-display text-text-main/80 font-medium ${compact ? 'text-xs' : 'text-sm'}`}>{feature.text}</span>
                                    {feature.subtext && (
                                        <span className={`font-display text-text-main/50 ${compact ? 'text-[10px]' : 'text-xs'} mt-0.5`}>{feature.subtext}</span>
                                    )}
                                </div>
                            </div>
                        ))}
                    </div>

                    {/* Action Button */}
                    <div className={`w-full mt-auto relative z-20 ${compact ? 'pt-2' : 'pt-4'}`}>
                        {buttonVariant === 'primary' && (
                            <button
                                onClick={buttonAction}
                                className={`w-full amber-resin-btn text-white font-bold tracking-wide rounded-xl flex items-center justify-center transition-all cursor-pointer ${compact ? 'py-2.5 text-xs' : 'py-3 text-sm'}`}
                            >
                                {buttonText}
                            </button>
                        )}
                        {buttonVariant === 'outline' && (
                            <button
                                onClick={buttonAction}
                                className={`w-full bg-white border border-primary/50 text-primary hover:bg-primary/5 hover:border-primary font-bold tracking-wide rounded-xl flex items-center justify-center transition-all cursor-pointer ${compact ? 'py-2.5 text-xs' : 'py-3 text-sm'}`}
                            >
                                {buttonText}
                            </button>
                        )}
                        {buttonVariant === 'disabled' && (
                            <button
                                disabled
                                className={`w-full bg-gray-100 text-gray-400 font-bold tracking-wide rounded-xl flex items-center justify-center cursor-not-allowed ${compact ? 'py-2.5 text-xs' : 'py-3 text-sm'}`}
                            >
                                {buttonText}
                            </button>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
};
