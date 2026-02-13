import React from 'react';

/**
 * 骨架屏 - 脉冲动画基础样式
 */
const pulseKeyframes = `
@keyframes skeleton-pulse {
    0% { opacity: 0.6; }
    50% { opacity: 0.3; }
    100% { opacity: 0.6; }
}
`;

const SkeletonBase: React.FC<{
    width?: string | number;
    height?: string | number;
    borderRadius?: string | number;
    style?: React.CSSProperties;
    className?: string;
}> = ({ width = '100%', height = 16, borderRadius = 6, style, className }) => (
    <div
        className={className}
        style={{
            width,
            height,
            borderRadius,
            backgroundColor: 'rgba(255,255,255,0.06)',
            animation: 'skeleton-pulse 1.5s ease-in-out infinite',
            ...style,
        }}
    />
);

/**
 * Dashboard 骨架屏 - 文件夹卡片
 */
export const FolderCardSkeleton: React.FC = () => (
    <div style={{
        width: 200,
        height: 130,
        borderRadius: 16,
        backgroundColor: 'rgba(255,255,255,0.03)',
        border: '1px solid rgba(255,255,255,0.06)',
        padding: 16,
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        flexShrink: 0,
    }}>
        <div>
            <SkeletonBase width={120} height={14} style={{ marginBottom: 8 }} />
            <SkeletonBase width={80} height={10} />
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <SkeletonBase width={50} height={10} />
            <SkeletonBase width={30} height={10} />
        </div>
    </div>
);

/**
 * Dashboard 骨架屏 - 论文行
 */
export const PaperRowSkeleton: React.FC = () => (
    <div style={{
        display: 'flex',
        alignItems: 'center',
        gap: 16,
        padding: '14px 20px',
        borderBottom: '1px solid rgba(255,255,255,0.04)',
    }}>
        {/* 封面缩略图 */}
        <SkeletonBase width={36} height={48} borderRadius={4} />
        {/* 标题和作者 */}
        <div style={{ flex: 1 }}>
            <SkeletonBase width="60%" height={14} style={{ marginBottom: 8 }} />
            <SkeletonBase width="35%" height={10} />
        </div>
        {/* 右侧信息 */}
        <SkeletonBase width={60} height={10} />
    </div>
);

/**
 * Dashboard 骨架屏 - 整体加载状态
 */
export const DashboardSkeleton: React.FC = () => (
    <>
        <style>{pulseKeyframes}</style>
        <div style={{ padding: '0' }}>
            {/* 文件夹区域 */}
            <div style={{
                display: 'flex',
                gap: 12,
                padding: '0 0 20px 0',
                overflowX: 'hidden',
            }}>
                {Array.from({ length: 4 }).map((_, i) => (
                    <FolderCardSkeleton key={i} />
                ))}
            </div>

            {/* 论文列表 */}
            <div>
                {Array.from({ length: 6 }).map((_, i) => (
                    <PaperRowSkeleton key={i} />
                ))}
            </div>
        </div>
    </>
);

/**
 * Reader 骨架屏 - PDF 阅读器加载状态
 */
export const ReaderSkeleton: React.FC = () => (
    <>
        <style>{pulseKeyframes}</style>
        <div style={{
            display: 'flex',
            width: '100%',
            height: '100%',
            gap: 0,
        }}>
            {/* 左侧 PDF 区域 */}
            <div style={{
                flex: 1,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                padding: '32px 40px',
                backgroundColor: 'rgba(0,0,0,0.1)',
            }}>
                {/* 工具栏 */}
                <div style={{
                    display: 'flex',
                    gap: 12,
                    marginBottom: 24,
                    width: '100%',
                    maxWidth: 600,
                    justifyContent: 'center',
                }}>
                    <SkeletonBase width={80} height={32} borderRadius={8} />
                    <SkeletonBase width={120} height={32} borderRadius={8} />
                    <SkeletonBase width={80} height={32} borderRadius={8} />
                </div>
                {/* PDF 页面模拟 */}
                <SkeletonBase
                    width="100%"
                    height="100%"
                    borderRadius={8}
                    style={{ maxWidth: 600, flex: 1 }}
                />
            </div>

            {/* 右侧面板 */}
            <div style={{
                width: 380,
                borderLeft: '1px solid rgba(255,255,255,0.06)',
                padding: '24px 20px',
                display: 'flex',
                flexDirection: 'column',
                gap: 16,
            }}>
                {/* 面板标签 */}
                <div style={{ display: 'flex', gap: 8 }}>
                    {Array.from({ length: 4 }).map((_, i) => (
                        <SkeletonBase key={i} width={60} height={28} borderRadius={6} />
                    ))}
                </div>
                {/* 内容区域 */}
                <SkeletonBase width="100%" height={20} />
                <SkeletonBase width="80%" height={14} />
                <SkeletonBase width="90%" height={14} />
                <SkeletonBase width="60%" height={14} />
                <div style={{ marginTop: 16 }}>
                    <SkeletonBase width="100%" height={100} borderRadius={8} />
                </div>
                <SkeletonBase width="70%" height={14} />
                <SkeletonBase width="85%" height={14} />
            </div>
        </div>
    </>
);

export default SkeletonBase;
