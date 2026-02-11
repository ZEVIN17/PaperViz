import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Document, Page, pdfjs } from 'react-pdf';
import { Icon } from '../Icon';
import 'react-pdf/dist/Page/AnnotationLayer.css';
import 'react-pdf/dist/Page/TextLayer.css';

// 配置 pdf.js worker
pdfjs.GlobalWorkerOptions.workerSrc = `//unpkg.com/pdfjs-dist@${pdfjs.version}/build/pdf.worker.min.mjs`;

interface PDFViewerProps {
    pdfUrl: string;       // PDF 文件 URL
    className?: string;
    onQuote?: (text: string, pageNumber: number) => void;
}

/**
 * PDF 阅读器组件
 * 支持缩放、滚动、页面导航、文本选中 → 多功能组合栏
 */
const PDFViewer: React.FC<PDFViewerProps> = ({
    pdfUrl,
    className = '',
    onQuote,
}) => {
    const [numPages, setNumPages] = useState<number>(0);
    const [currentPage, setCurrentPage] = useState<number>(1);
    const [scale, setScale] = useState<number>(1.0);
    const [loading, setLoading] = useState<boolean>(true);
    const [error, setError] = useState<string>('');
    const containerRef = useRef<HTMLDivElement>(null);

    // 组合栏状态
    const [toolbar, setToolbar] = useState<{
        visible: boolean;
        x: number;
        y: number;
        text: string;
        pageNumber: number;
    }>({ visible: false, x: 0, y: 0, text: '', pageNumber: 1 });

    // 复制成功提示
    const [copyToast, setCopyToast] = useState(false);

    // PDF 加载成功回调
    const onDocumentLoadSuccess = ({ numPages }: { numPages: number }) => {
        setNumPages(numPages);
        setLoading(false);
        setError('');
    };

    // PDF 加载失败回调
    const onDocumentLoadError = (error: Error) => {
        setLoading(false);
        setError('PDF 加载失败：' + error.message);
        console.error('PDF 加载错误：', error);
    };

    // 缩放控制
    const zoomIn = () => setScale(prev => Math.min(prev + 0.2, 3.0));
    const zoomOut = () => setScale(prev => Math.max(prev - 0.2, 0.5));
    const resetZoom = () => setScale(1.0);

    // 页面导航（带滚动）
    const goToPage = (page: number) => {
        if (page >= 1 && page <= numPages) {
            setCurrentPage(page);
            const pageElement = document.getElementById(`page_${page}`);
            if (pageElement) {
                pageElement.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }
        }
    };

    // 滚动监听：实时更新页码
    useEffect(() => {
        if (loading || numPages === 0) return;

        const observer = new IntersectionObserver(
            (entries) => {
                entries.forEach((entry) => {
                    if (entry.isIntersecting) {
                        const pageNum = parseInt(entry.target.getAttribute('data-page-number') || '1', 10);
                        setCurrentPage(pageNum);
                    }
                });
            },
            {
                root: containerRef.current,
                threshold: 0.5, // 页面显示超过 50% 时触发
            }
        );

        // 观察所有页面元素
        for (let i = 1; i <= numPages; i++) {
            const el = document.getElementById(`page_${i}`);
            if (el) observer.observe(el);
        }

        return () => {
            observer.disconnect();
        };
    }, [numPages, loading]);



    // ========== 从选区中提取页码 ==========
    const getPageNumberFromSelection = useCallback((selection: Selection): number => {
        // 尝试从 anchorNode 和 focusNode 两个节点查找页码
        const nodes = [selection.anchorNode, selection.focusNode];

        for (const node of nodes) {
            if (!node) continue;

            let element: HTMLElement | null = node.nodeType === Node.ELEMENT_NODE
                ? node as HTMLElement
                : node.parentElement;

            // 向上遍历 DOM 树，找到带 data-page-number 的 Page 容器
            while (element && element !== containerRef.current) {
                const pageNum = element.getAttribute('data-page-number');
                if (pageNum) {
                    const pn = parseInt(pageNum, 10);
                    if (!isNaN(pn)) return pn;
                }
                element = element.parentElement;
            }
        }

        return currentPage; // 兜底：使用当前页码
    }, [currentPage]);

    // ========== 计算组合栏位置（修复滚动偏移 Bug） ==========
    const computeToolbarPosition = useCallback((range: Range) => {
        const container = containerRef.current;
        if (!container) return null;

        const rect = range.getBoundingClientRect();
        const containerRect = container.getBoundingClientRect();

        // ✅ 关键修复：加上容器的 scrollTop / scrollLeft
        const x = rect.left - containerRect.left + container.scrollLeft + rect.width / 2;
        const y = rect.top - containerRect.top + container.scrollTop - 12;

        return { x, y };
    }, []);

    // ========== 监听文本选中（使用 mouseup 事件） ==========
    const handleMouseUp = useCallback((e: React.MouseEvent) => {
        // 如果点击的是组合栏本身的按钮，不处理
        const target = e.target as HTMLElement;
        if (target.closest('.pdf-selection-toolbar')) return;

        // 延迟一帧让浏览器完成选区更新
        requestAnimationFrame(() => {
            const selection = window.getSelection();
            if (!selection || selection.isCollapsed || !selection.toString().trim()) {
                // 如果没有选中文字，关闭组合栏
                setToolbar(prev => ({ ...prev, visible: false }));
                return;
            }

            const selectedText = selection.toString().trim();
            if (selectedText.length < 3) return;

            // 获取页码
            const pageNumber = getPageNumberFromSelection(selection);

            // 计算位置（已修复滚动偏移）
            const range = selection.getRangeAt(0);
            const pos = computeToolbarPosition(range);

            if (pos) {
                setToolbar({
                    visible: true,
                    x: pos.x,
                    y: pos.y,
                    text: selectedText,
                    pageNumber,
                });
            }
        });
    }, [getPageNumberFromSelection, computeToolbarPosition]);

    // 监听跳转事件
    useEffect(() => {
        const handleJump = (e: CustomEvent<{ page: number }>) => {
            const page = e.detail.page;
            if (page >= 1 && page <= numPages) {
                setCurrentPage(page);
                // 滚动到指定页面
                const pageElement = document.getElementById(`page_${page}`);
                if (pageElement) {
                    pageElement.scrollIntoView({ behavior: 'smooth', block: 'start' });
                }
            }
        };

        window.addEventListener('jumpToPdfPage', handleJump as EventListener);
        return () => {
            window.removeEventListener('jumpToPdfPage', handleJump as EventListener);
        };
    }, [numPages]);

    // ========== 点击其他区域关闭组合栏 ==========
    useEffect(() => {
        const handleMouseDown = (e: MouseEvent) => {
            const target = e.target as HTMLElement;
            // 如果点击的是组合栏自身或其子元素，不关闭
            if (target.closest('.pdf-selection-toolbar')) return;
            // 如果在 PDF 容器内按下鼠标（可能是开始新的选择），延迟关闭
            if (containerRef.current?.contains(target)) {
                // 延迟关闭，让 mouseup 有机会先处理选区
                setTimeout(() => {
                    const sel = window.getSelection();
                    if (!sel || sel.isCollapsed) {
                        setToolbar(prev => ({ ...prev, visible: false }));
                    }
                }, 200);
                return;
            }
            setToolbar(prev => ({ ...prev, visible: false }));
        };

        document.addEventListener('mousedown', handleMouseDown);
        return () => document.removeEventListener('mousedown', handleMouseDown);
    }, []);

    // ========== 组合栏操作 ==========

    // 复制到剪贴板
    const handleCopy = useCallback(async () => {
        if (toolbar.text) {
            try {
                await navigator.clipboard.writeText(toolbar.text);
                setCopyToast(true);
                setTimeout(() => setCopyToast(false), 1500);
            } catch {
                // 降级方案
                document.execCommand('copy');
            }
            setToolbar(prev => ({ ...prev, visible: false }));
            window.getSelection()?.removeAllRanges();
        }
    }, [toolbar.text]);

    // 引用文本
    const handleQuote = useCallback(() => {
        if (toolbar.text && onQuote) {
            onQuote(toolbar.text, toolbar.pageNumber);
            setToolbar(prev => ({ ...prev, visible: false }));
            window.getSelection()?.removeAllRanges();
        }
    }, [toolbar.text, toolbar.pageNumber, onQuote]);

    // 关闭组合栏
    const handleCloseToolbar = useCallback(() => {
        setToolbar(prev => ({ ...prev, visible: false }));
        window.getSelection()?.removeAllRanges();
    }, []);

    return (
        <div className={`flex flex-col h-full ${className}`}>
            {/* 工具栏 */}
            <div className="flex items-center justify-between px-4 py-2 bg-white border-b border-gray-100 shrink-0">
                {/* 页码导航 */}
                <div className="flex items-center gap-2">
                    <button
                        onClick={() => goToPage(currentPage - 1)}
                        disabled={currentPage <= 1}
                        className="p-1.5 rounded hover:bg-gray-100 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
                    >
                        <Icon name="chevron_left" className="text-lg text-gray-600" />
                    </button>
                    <span className="text-sm text-gray-600 font-sans min-w-[80px] text-center">
                        {loading ? '加载中...' : `${currentPage} / ${numPages}`}
                    </span>
                    <button
                        onClick={() => goToPage(currentPage + 1)}
                        disabled={currentPage >= numPages}
                        className="p-1.5 rounded hover:bg-gray-100 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
                    >
                        <Icon name="chevron_right" className="text-lg text-gray-600" />
                    </button>
                </div>

                {/* 缩放控制 */}
                <div className="flex items-center gap-1 bg-gray-50 rounded-full px-2 py-1">
                    <button
                        onClick={zoomOut}
                        disabled={scale <= 0.5}
                        className="p-1 rounded-full hover:bg-gray-200 disabled:opacity-30 transition-colors"
                    >
                        <Icon name="zoom_out" className="text-lg text-gray-600" />
                    </button>
                    <button
                        onClick={resetZoom}
                        className="text-xs font-medium text-gray-500 px-2 hover:text-primary transition-colors font-sans min-w-[50px]"
                    >
                        {Math.round(scale * 100)}%
                    </button>
                    <button
                        onClick={zoomIn}
                        disabled={scale >= 3.0}
                        className="p-1 rounded-full hover:bg-gray-200 disabled:opacity-30 transition-colors"
                    >
                        <Icon name="zoom_in" className="text-lg text-gray-600" />
                    </button>
                </div>
            </div>

            {/* PDF 内容区 */}
            <div
                ref={containerRef}
                className="flex-1 overflow-auto bg-gray-100 p-4 relative"
                onMouseUp={handleMouseUp}
            >
                {error ? (
                    <div className="flex flex-col items-center justify-center h-full text-gray-500">
                        <Icon name="error" className="text-4xl text-red-400 mb-2" />
                        <p className="text-sm font-sans">{error}</p>
                    </div>
                ) : (
                    <Document
                        file={pdfUrl}
                        onLoadSuccess={onDocumentLoadSuccess}
                        onLoadError={onDocumentLoadError}
                        loading={
                            <div className="flex items-center justify-center h-96">
                                <div className="animate-spin rounded-full h-8 w-8 border-2 border-primary border-t-transparent"></div>
                            </div>
                        }
                        className="flex flex-col items-center gap-4"
                    >
                        {Array.from(new Array(numPages), (_, index) => (
                            <div
                                key={`page_${index + 1}`}
                                id={`page_${index + 1}`}
                                data-page-number={index + 1}
                                className="shadow-lg"
                            >
                                <Page
                                    pageNumber={index + 1}
                                    scale={scale}
                                    className="bg-white transition-all duration-300"
                                    renderTextLayer={true}
                                    renderAnnotationLayer={true}
                                />
                            </div>
                        ))}
                    </Document>
                )}

                {/* ========== 文本选中多功能组合栏 ========== */}
                {toolbar.visible && (
                    <div
                        className="pdf-selection-toolbar absolute z-50 animate-fade-in-up"
                        style={{
                            left: `${toolbar.x}px`,
                            top: `${toolbar.y}px`,
                            transform: 'translate(-50%, -100%)',
                        }}
                    >
                        <div className="flex items-center bg-gray-900/95 backdrop-blur-sm rounded-lg shadow-2xl border border-white/10 overflow-hidden">


                            {/* 🖍 高亮（预留） */}
                            <button
                                disabled
                                className="flex items-center gap-1.5 px-3 py-2.5 text-white/30 cursor-not-allowed text-xs font-bold font-sans whitespace-nowrap border-r border-white/10"
                                title="高亮标记（即将推出）"
                            >
                                <span className="text-sm">🖍</span>
                                <span>高亮</span>
                            </button>

                            {/* 💬 批注（预留） */}
                            <button
                                disabled
                                className="flex items-center gap-1.5 px-3 py-2.5 text-white/30 cursor-not-allowed text-xs font-bold font-sans whitespace-nowrap border-r border-white/10"
                                title="行间批注（即将推出）"
                            >
                                <span className="text-sm">💬</span>
                                <span>批注</span>
                            </button>

                            {/* ❝ 引用 */}
                            <button
                                onClick={handleQuote}
                                className="flex items-center gap-1.5 px-3 py-2.5 text-white/90 hover:bg-white/15 hover:text-white transition-colors text-xs font-bold font-sans whitespace-nowrap border-r border-white/10 cursor-pointer"
                                title="引用到笔记"
                            >
                                <span className="text-sm">❝</span>
                                <span>引用</span>
                            </button>

                            {/* 📋 复制 */}
                            <button
                                onClick={handleCopy}
                                className="flex items-center gap-1.5 px-3 py-2.5 text-white/90 hover:bg-white/15 hover:text-white transition-colors text-xs font-bold font-sans whitespace-nowrap border-r border-white/10 cursor-pointer"
                                title="复制文字"
                            >
                                <span className="text-sm">📋</span>
                                <span>复制</span>
                            </button>

                            {/* ✕ 关闭 */}
                            <button
                                onClick={handleCloseToolbar}
                                className="flex items-center px-2.5 py-2.5 text-white/50 hover:bg-white/15 hover:text-white/80 transition-colors cursor-pointer"
                                title="关闭"
                            >
                                <Icon name="close" className="text-[16px]" />
                            </button>
                        </div>

                        {/* 底部三角箭头 */}
                        <div className="absolute left-1/2 -translate-x-1/2 top-full w-0 h-0 border-l-[6px] border-r-[6px] border-t-[6px] border-l-transparent border-r-transparent border-t-gray-900/95"></div>
                    </div>
                )}

                {/* 复制成功提示 */}
                {copyToast && (
                    <div className="fixed bottom-8 left-1/2 -translate-x-1/2 z-[100] flex items-center gap-2 px-4 py-2.5 bg-gray-900/90 text-white text-sm rounded-lg shadow-xl animate-fade-in-up font-sans">
                        <Icon name="check_circle" className="text-green-400 text-[18px]" />
                        <span>已复制到剪贴板</span>
                    </div>
                )}
            </div>
        </div>
    );
};

export default PDFViewer;
