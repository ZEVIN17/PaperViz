import React, { useState, useCallback, useEffect, useRef } from 'react';
import { Icon } from '../Icon';

interface ResizableSplitterProps {
    leftPanel: React.ReactNode;
    rightPanel: React.ReactNode;
    rightSidebar: React.ReactNode;
    isRightPanelMinimized: boolean;
    isRightPanelFullscreen?: boolean;
    onMinimizedChange: (minimized: boolean) => void;
    defaultLeftWidth?: number;  // 左侧面板默认宽度百分比
    minLeftWidth?: number;      // 左侧面板最小宽度百分比
    maxLeftWidth?: number;      // 左侧面板最大宽度百分比
    sidebarWidth?: number;      // 右侧按钮栏固定宽度（像素）
}

/**
 * 可拖拽分割布局组件
 * 支持左右面板宽度调整和右侧面板最小化
 */
const ResizableSplitter: React.FC<ResizableSplitterProps> = ({
    leftPanel,
    rightPanel,
    rightSidebar,
    isRightPanelMinimized,
    isRightPanelFullscreen = false,
    onMinimizedChange,
    defaultLeftWidth = 50,
    minLeftWidth = 30,
    maxLeftWidth = 70,
    sidebarWidth = 70,
}) => {
    const [leftWidth, setLeftWidth] = useState<number>(defaultLeftWidth);
    const [isDragging, setIsDragging] = useState<boolean>(false);
    const containerRef = useRef<HTMLDivElement>(null);
    const rafIdRef = useRef<number | null>(null);
    const pendingWidthRef = useRef<number | null>(null);

    // 处理拖拽开始
    const handleMouseDown = useCallback((e: React.MouseEvent) => {
        e.preventDefault();
        setIsDragging(true);
    }, []);

    // 每帧最多更新一次宽度，保证拖动平滑
    const applyPendingWidth = useCallback(() => {
        rafIdRef.current = null;
        if (pendingWidthRef.current !== null) {
            setLeftWidth(pendingWidthRef.current);
            pendingWidthRef.current = null;
        }
    }, []);

    // 处理拖拽移动：用 requestAnimationFrame 节流，避免卡顿
    const handleMouseMove = useCallback((e: MouseEvent) => {
        if (!containerRef.current) return;

        const containerRect = containerRef.current.getBoundingClientRect();
        const availableWidth = containerRect.width - sidebarWidth;
        const mouseX = e.clientX - containerRect.left;
        let newLeftWidth = (mouseX / availableWidth) * 100;
        newLeftWidth = Math.max(minLeftWidth, Math.min(maxLeftWidth, newLeftWidth));

        pendingWidthRef.current = newLeftWidth;
        if (rafIdRef.current === null) {
            rafIdRef.current = requestAnimationFrame(applyPendingWidth);
        }
    }, [minLeftWidth, maxLeftWidth, sidebarWidth, applyPendingWidth]);

    // 处理拖拽结束
    const handleMouseUp = useCallback(() => {
        if (rafIdRef.current !== null) {
            cancelAnimationFrame(rafIdRef.current);
            rafIdRef.current = null;
        }
        if (pendingWidthRef.current !== null) {
            setLeftWidth(pendingWidthRef.current);
            pendingWidthRef.current = null;
        }
        setIsDragging(false);
    }, []);

    // 添加/移除全局事件监听
    useEffect(() => {
        if (isDragging) {
            document.addEventListener('mousemove', handleMouseMove);
            document.addEventListener('mouseup', handleMouseUp);
            document.body.style.cursor = 'col-resize';
            document.body.style.userSelect = 'none';
        }

        return () => {
            document.removeEventListener('mousemove', handleMouseMove);
            document.removeEventListener('mouseup', handleMouseUp);
            document.body.style.cursor = '';
            document.body.style.userSelect = '';
            if (rafIdRef.current !== null) {
                cancelAnimationFrame(rafIdRef.current);
                rafIdRef.current = null;
            }
        };
    }, [isDragging, handleMouseMove, handleMouseUp]);

    return (
        <div ref={containerRef} className={`flex flex-1 min-w-0 overflow-hidden relative ${isDragging ? 'select-none' : ''}`}>
            {/* 左侧面板 - PDF 阅读区；拖动时关闭 transition 使跟手 */}
            <section
                style={{
                    width: isRightPanelFullscreen
                        ? '0px'
                        : isRightPanelMinimized
                            ? `calc(100% - ${sidebarWidth}px)`
                            : `calc((100% - ${sidebarWidth}px) * ${leftWidth / 100})`
                }}
                className={`h-full border-r border-gray-200 bg-background-light relative overflow-hidden shrink-0 ${!isDragging ? 'transition-all duration-300 ease-out' : ''} ${isRightPanelFullscreen ? 'opacity-0 pointer-events-none' : ''}`}
            >
                {leftPanel}
            </section>

            {/* 分割条 - 仅在正常分屏模式时显示 */}
            {!isRightPanelMinimized && !isRightPanelFullscreen && (
                <div
                    onMouseDown={handleMouseDown}
                    className={`
                        w-1.5 h-full bg-gray-200 hover:bg-primary cursor-col-resize 
                        transition-colors duration-150 relative z-10 shrink-0
                        ${isDragging ? 'bg-primary' : ''}
                    `}
                >
                    {/* 拖拽手柄指示器 */}
                    <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-1 h-12 rounded-full bg-gray-400 opacity-50" />
                </div>
            )}

            {/* 右侧功能面板：min-w-0 + maxWidth 防止挤压右侧按钮栏，保证按钮栏始终可见 */}
            <section
                style={{
                    width: isRightPanelFullscreen
                        ? `calc(100% - ${sidebarWidth}px)`
                        : isRightPanelMinimized
                            ? '0px'
                            : `calc((100% - ${sidebarWidth}px) * ${(100 - leftWidth) / 100})`,
                    maxWidth: `calc(100% - ${sidebarWidth}px)`,
                }}
                className={`
                    h-full min-w-0 bg-background-light relative overflow-hidden shrink-0
                    ${!isDragging ? 'transition-all duration-300 ease-out' : ''}
                    ${isRightPanelMinimized ? 'opacity-0 pointer-events-none' : 'opacity-100'}
                `}
            >
                <div className="h-full w-full min-w-0 overflow-hidden">
                    {rightPanel}
                </div>
            </section>

            {/* 右侧按钮栏 - 固定宽度，始终可见 */}
            <aside
                style={{ width: `${sidebarWidth}px`, minWidth: `${sidebarWidth}px` }}
                className="h-full bg-background-light border-l border-gray-200 shrink-0 flex-shrink-0"
            >
                {rightSidebar}
            </aside>
        </div>
    );
};

export default ResizableSplitter;
